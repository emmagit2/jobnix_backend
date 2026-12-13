 import { supabase } from "../config/supabase.js";
import { externalJobsDB } from "../lib/supabaseExternalJobs.js";
import { extractExternalJob } from "../services/externalJobExtractor.service.js";

const EXTERNAL_TABLE = "external_jobs";
const MAIN_JOBS_TABLE = "jobs";
const COMPANIES_TABLE = "companies";

function sendError(res, error, status = 500) {
  console.error("[External Jobs]", error);

  return res.status(status).json({
    success: false,
    message: error.message || "An unexpected error occurred",
  });
}

function cleanText(value) {
  if (typeof value !== "string") return null;

  const cleaned = value.trim();
  return cleaned || null;
}

function toTextArray(value) {
  if (Array.isArray(value)) {
    return value
      .map(item => String(item).trim())
      .filter(Boolean);
  }

  if (typeof value !== "string" || !value.trim()) {
    return [];
  }

  try {
    const parsed = JSON.parse(value);

    if (Array.isArray(parsed)) {
      return parsed.map(String).map(item => item.trim()).filter(Boolean);
    }
  } catch {
    // Continue with normal text splitting.
  }

  return value
    .split(/\r?\n|•/)
    .map(item => item.replace(/^[-*]\s*/, "").trim())
    .filter(Boolean);
}

// Use the AI list only when it found something; otherwise keep the scraped list
function pickList(aiList, scraped) {
  const items = toTextArray(aiList);
  return items.length ? items.join("\n") : scraped || null;
}

// Keep the full scraped description; the AI version is often a short summary
function pickDescription(aiText, scraped) {
  const full = cleanText(scraped);
  const ai = cleanText(aiText);

  if (!full) return ai;
  if (!ai) return full;

  return ai.length >= full.length * 0.8 ? ai : full;
}

function makeSlug(title, company) {
  const base = `${title}-${company || "jobnix"}`
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 75);

  return `${base}-${Date.now().toString(36)}`;
}

function parseSalary(salaryText) {
  if (!salaryText) {
    return {
      salary_min: null,
      salary_max: null,
      salary_currency: "NGN",
    };
  }

  const text = String(salaryText).toUpperCase();

  let currency = "NGN";

  if (text.includes("USD") || text.includes("$")) currency = "USD";
  else if (text.includes("GBP") || text.includes("£")) currency = "GBP";
  else if (text.includes("EUR") || text.includes("€")) currency = "EUR";
  else if (text.includes("NGN") || text.includes("₦") || text.includes("NAIRA")) {
    currency = "NGN";
  }

  // The suffix must be a whole word, so "150,000 MONTHLY" is not read as millions
  const matches = [
    ...text.matchAll(/(\d[\d,]*(?:\.\d+)?)(?:\s*(K|MILLION|MN|M)(?![A-Z]))?/g),
  ];

  // In "200 - 300K" the suffix applies to both numbers
  const sharedSuffix = matches.find(match => match[2])?.[2];

  const amounts = matches
    .map(match => {
      let number = Number(match[1].replace(/,/g, ""));
      const suffix = match[2] || (number < 1000 ? sharedSuffix : null);

      if (suffix === "K") number *= 1000;
      else if (suffix) number *= 1000000;

      return number;
    })
    .filter(number => Number.isFinite(number) && number > 0);

  if (!amounts.length) {
    return {
      salary_min: null,
      salary_max: null,
      salary_currency: currency,
    };
  }

  return {
    salary_min: Math.min(...amounts),
    salary_max: amounts.length > 1 ? Math.max(...amounts) : null,
    salary_currency: currency,
  };
}

async function findOrCreateCompany(companyName) {
  const name = cleanText(companyName);

  if (!name) return null;

  // First, look for an exact existing company name.
  const { data: exactMatch, error: exactError } = await supabase
    .from(COMPANIES_TABLE)
    .select("id, name")
    .eq("name", name)
    .limit(1)
    .maybeSingle();

  if (exactError) throw exactError;
  if (exactMatch) return exactMatch.id;

  // Case-insensitive fallback.
  const { data: similarMatch, error: similarError } = await supabase
    .from(COMPANIES_TABLE)
    .select("id, name")
    .ilike("name", name)
    .limit(1)
    .maybeSingle();

  if (similarError) throw similarError;
  if (similarMatch) return similarMatch.id;

  // Create only after an admin has approved publication.
  const { data: createdCompany, error: createError } = await supabase
    .from(COMPANIES_TABLE)
    .insert({ name })
    .select("id")
    .single();

  if (createError) throw createError;

  return createdCompany.id;
}

async function findExternalJobById(id) {
  const { data, error } = await externalJobsDB
    .from(EXTERNAL_TABLE)
    .select("*")
    .eq("id", id)
    .single();

  if (error) throw error;

  return data;
}

// GET /api/external-jobs
export const listExternalJobs = async (req, res) => {
  try {
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    let query = externalJobsDB
      .from(EXTERNAL_TABLE)
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, to);

    if (req.query.status) {
      query = query.eq("verification_status", req.query.status);
    }

    if (req.query.ai_processed !== undefined) {
      query = query.eq("ai_processed", req.query.ai_processed === "true");
    }

    if (req.query.is_published !== undefined) {
      query = query.eq("is_published", req.query.is_published === "true");
    }

    if (req.query.is_active !== undefined) {
      query = query.eq("is_active", req.query.is_active === "true");
    }

    if (req.query.search) {
      const search = String(req.query.search)
        .replace(/[,%()]/g, " ")
        .trim();

      if (search) {
        query = query.or(
          `title.ilike.%${search}%,company.ilike.%${search}%,location.ilike.%${search}%`
        );
      }
    }

    const { data, error, count } = await query;

    if (error) throw error;

    return res.json({
      success: true,
      data,
      pagination: {
        page,
        limit,
        total: count || 0,
        totalPages: Math.ceil((count || 0) / limit),
      },
    });
  } catch (error) {
    return sendError(res, error);
  }
};

// GET /api/external-jobs/stats
export const getExternalJobStats = async (req, res) => {
  try {
    const count = async (filters = {}) => {
      let query = externalJobsDB
        .from(EXTERNAL_TABLE)
        .select("id", { count: "exact", head: true });

      for (const [column, value] of Object.entries(filters)) {
        query = query.eq(column, value);
      }

      const { count, error } = await query;
      if (error) throw error;

      return count || 0;
    };

    const [
      total,
      pending,
      approved,
      rejected,
      processed,
      unprocessed,
      published,
      active,
    ] = await Promise.all([
      count(),
      count({ verification_status: "pending" }),
      count({ verification_status: "verified" }),
      count({ verification_status: "rejected" }),
      count({ ai_processed: true }),
      count({ ai_processed: false }),
      count({ is_published: true }),
      count({ is_active: true }),
    ]);

    return res.json({
      success: true,
      data: {
        total,
        pending,
        approved,
        rejected,
        processed,
        unprocessed,
        published,
        active,
      },
    });
  } catch (error) {
    return sendError(res, error);
  }
};

// GET /api/external-jobs/:id
export const getExternalJob = async (req, res) => {
  try {
    const job = await findExternalJobById(req.params.id);

    return res.json({
      success: true,
      data: job,
    });
  } catch (error) {
    return sendError(res, error, 404);
  }
};

// POST /api/external-jobs/:id/process-ai
export const processExternalJob = async (req, res) => {
  try {
    const job = await findExternalJobById(req.params.id);

    if (job.is_published) {
      return res.status(409).json({
        success: false,
        message: "This job has already been published",
      });
    }

    const extracted = await extractExternalJob(job);

    const aiData = {
      ...(job.ai_extracted_data || {}),
      ...extracted,
      processed_at: new Date().toISOString(),
      model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    };

    const { data, error } = await externalJobsDB
      .from(EXTERNAL_TABLE)
      .update({
        title: extracted.title || job.title,
        company: extracted.company || job.company,
        location: extracted.location || job.location,
        employment_type: extracted.employment_type || job.employment_type,
        salary: extracted.salary || job.salary,
        description: pickDescription(extracted.description, job.description),
        requirements: pickList(extracted.requirements, job.requirements),
        responsibilities: pickList(extracted.responsibilities, job.responsibilities),
        qualifications: pickList(extracted.qualifications, job.qualifications),
        application_url: extracted.application_url || job.application_url,
        ai_summary: extracted.summary || job.ai_summary,
        ai_extracted_data: aiData,
        ai_processed: true,
        updated_at: new Date().toISOString(),
      })
      .eq("id", job.id)
      .select("*")
      .single();

    if (error) throw error;

    return res.json({
      success: true,
      message: "Job processed successfully with AI",
      data,
    });
  } catch (error) {
    return sendError(res, error);
  }
};

// PUT /api/external-jobs/:id
export const updateExternalJob = async (req, res) => {
  try {
    const job = await findExternalJobById(req.params.id);

    if (job.is_published) {
      return res.status(409).json({
        success: false,
        message: "Published jobs cannot be edited here",
      });
    }

    const allowedFields = [
      "title",
      "company",
      "location",
      "employment_type",
      "salary",
      "description",
      "requirements",
      "responsibilities",
      "qualifications",
      "application_url",
      "review_notes",
    ];

    const updates = {};

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        if (["requirements", "responsibilities", "qualifications"].includes(field)) {
          updates[field] = Array.isArray(req.body[field])
            ? req.body[field].join("\n")
            : String(req.body[field] || "");
        } else {
          updates[field] = req.body[field];
        }
      }
    }

    if (updates.title !== undefined && !cleanText(updates.title)) {
      return res.status(400).json({
        success: false,
        message: "Job title cannot be empty",
      });
    }

    updates.updated_at = new Date().toISOString();

    const { data, error } = await externalJobsDB
      .from(EXTERNAL_TABLE)
      .update(updates)
      .eq("id", job.id)
      .select("*")
      .single();

    if (error) throw error;

    return res.json({
      success: true,
      message: "External job updated",
      data,
    });
  } catch (error) {
    return sendError(res, error);
  }
};

// POST /api/external-jobs/:id/approve
export const approveAndPublishExternalJob = async (req, res) => {
  try {
    const job = await findExternalJobById(req.params.id);

    if (job.is_published || job.published_job_id) {
      return res.status(409).json({
        success: false,
        message: "This external job has already been published",
        published_job_id: job.published_job_id,
      });
    }

    if (!job.is_active) {
      return res.status(400).json({
        success: false,
        message: "This source listing is inactive",
      });
    }

    const title = cleanText(job.title);
    const companyName = cleanText(job.company);

    if (!title) {
      return res.status(400).json({
        success: false,
        message: "A job title is required before publication",
      });
    }

    if (req.body.confirmed !== true) {
      return res.status(400).json({
        success: false,
        message: "Explicit publication confirmation is required",
      });
    }

    const applicationUrl = cleanText(job.application_url);
    let safeApplicationUrl = null;

    // Check the link before creating a company, so a bad link leaves nothing behind
    if (applicationUrl) {
      try {
        const parsed = new URL(applicationUrl);

        if (["http:", "https:"].includes(parsed.protocol)) {
          safeApplicationUrl = parsed.toString();
        }
      } catch {
        return res.status(400).json({
          success: false,
          message: "The application URL is invalid",
        });
      }
    }

    const companyId = await findOrCreateCompany(companyName);

    const salary = parseSalary(job.salary);

    const now = new Date().toISOString();

    const jobPayload = {
      title,
      company_id: companyId,
      location: cleanText(job.location),
      job_type: cleanText(job.employment_type),
      role_category: cleanText(req.body.role_category),
      work_type: "formal",
      salary_min: salary.salary_min,
      salary_max: salary.salary_max,
      salary_currency: salary.salary_currency,
      // Full post text, with its line breaks
      description: cleanText(job.description),
      // The jobs table gets qualifications as part of requirements.
      requirements: [
        ...new Set([
          ...toTextArray(job.requirements),
          ...toTextArray(job.qualifications),
        ]),
      ],
      responsibilities: toTextArray(job.responsibilities),
      benefits: [],
      apply_link: safeApplicationUrl,
      apply_method: safeApplicationUrl ? "link" : null,
      status: "approved",
      approved_by: req.user.id,
      approved_at: now,
      posted_by_type: "owner",
      slug: makeSlug(title, companyName),
      created_at: now,
      created_date: now,
    };

    const { data: publishedJob, error: publishError } = await supabase
      .from(MAIN_JOBS_TABLE)
      .insert(jobPayload)
      .select("id, title, slug, company_id, status")
      .single();

    if (publishError) throw publishError;

    // Save publication reference in Messaging Supabase.
    const { data: updatedExternalJob, error: updateError } =
      await externalJobsDB
        .from(EXTERNAL_TABLE)
        .update({
          verification_status: "verified",
          reviewed_by: req.user.id,
          reviewed_at: now,
          review_notes: cleanText(req.body.review_notes) || job.review_notes,
          is_published: true,
          published_at: now,
          published_job_id: publishedJob.id,
          updated_at: now,
        })
        .eq("id", job.id)
        .not("is_published", "is", true)
        .select("*")
        .maybeSingle();

    if (updateError || !updatedExternalJob) {
      console.error(
        "[External Jobs] Published main job but failed to update external record",
        {
          publishedJobId: publishedJob.id,
          externalJobId: job.id,
          updateError,
        }
      );

      return res.status(500).json({
        success: false,
        message:
          "Job was inserted into JobNix, but its external record could not be updated. Contact an administrator before retrying.",
        published_job_id: publishedJob.id,
      });
    }

    return res.json({
      success: true,
      message: "External job approved and published to JobNix",
      data: {
        external_job: updatedExternalJob,
        published_job: publishedJob,
      },
    });
  } catch (error) {
    return sendError(res, error);
  }
};

// POST /api/external-jobs/:id/reject
export const rejectExternalJob = async (req, res) => {
  try {
    const job = await findExternalJobById(req.params.id);

    if (job.is_published) {
      return res.status(409).json({
        success: false,
        message: "A published job cannot be rejected here",
      });
    }

    const reason = cleanText(req.body.reason);

    if (!reason) {
      return res.status(400).json({
        success: false,
        message: "Please provide a rejection reason",
      });
    }

    const now = new Date().toISOString();

    const { data, error } = await externalJobsDB
      .from(EXTERNAL_TABLE)
      .update({
        verification_status: "rejected",
        reviewed_by: req.user.id,
        reviewed_at: now,
        review_notes: reason,
        is_published: false,
        updated_at: now,
      })
      .eq("id", job.id)
      .select("*")
      .single();

    if (error) throw error;

    return res.json({
      success: true,
      message: "External job rejected",
      data,
    });
  } catch (error) {
    return sendError(res, error);
  }
};