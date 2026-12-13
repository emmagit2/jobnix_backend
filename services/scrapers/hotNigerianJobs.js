 import axios from "axios";
import * as cheerio from "cheerio";
import crypto from "crypto";
import { externalJobsDB } from "../../lib/supabaseExternalJobs.js";
import { parseJobSections, toLines } from "./jobSectionParser.js";

const BASE_URL = "https://www.hotnigerianjobs.com";

const LISTING_PAGES = [
  `${BASE_URL}/jobs/today/`,
  `${BASE_URL}/jobs/1day/`,
  `${BASE_URL}/jobs/2days/`,
  `${BASE_URL}/jobs/3days/`,
  `${BASE_URL}/jobs/lastweek/`,
  `${BASE_URL}/alljobs/0/`,
];

const CONCURRENCY = 3;
const REQUEST_DELAY = 700;
const DB_BATCH_SIZE = 100;

const delay = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

// ==========================================
// FETCH PAGE
// ==========================================

async function fetchPage(url) {
  const response = await axios.get(url, {
    timeout: 20000,
    headers: {
      "User-Agent": "JobNixJobIndexer/1.0 (contact: support@jobnix.ng)",
      Accept: "text/html",
    },
  });

  return cheerio.load(response.data);
}

// ==========================================
// NORMALIZE URL
// ==========================================

function normalizeUrl(url) {
  try {
    const parsed = new URL(url, BASE_URL);

    if (!["https:", "http:"].includes(parsed.protocol)) {
      return null;
    }

    parsed.hash = "";

    return parsed.href;
  } catch {
    return null;
  }
}

// ==========================================
// EXTRACT JOB LINKS
// ==========================================

function extractJobLinks($) {
  const links = new Set();

  $("a[href*='/hotjobs/']").each((_, element) => {
    const url = normalizeUrl($(element).attr("href"));

    if (
      url &&
      /^https:\/\/www\.hotnigerianjobs\.com\/hotjobs\/\d+\//.test(url)
    ) {
      links.add(url);
    }
  });

  return [...links];
}

// ==========================================
// EXTRACT COMPANY
// ==========================================

function extractCompany($) {
  let company = null;

  $('script[type="application/ld+json"]').each((_, element) => {
    if (company) return;

    try {
      const json = JSON.parse($(element).html() || "{}");

      const items = Array.isArray(json) ? json : [json];

      for (const item of items) {
        const graph = Array.isArray(item?.["@graph"])
          ? item["@graph"]
          : [];

        const candidates = [
          item?.hiringOrganization,
          ...graph.map((entry) => entry?.hiringOrganization),
        ];

        const organization = candidates.find(
          (entry) => entry?.name
        );

        if (organization?.name) {
          company = organization.name.trim();
          break;
        }
      }
    } catch {
      // Ignore invalid JSON-LD.
    }
  });

  if (company) return company;

  const selectors = [
    ".company-name",
    ".job-company",
    ".company",
    '[class*="company-name"]',
    '[class*="employer"]',
  ];

  for (const selector of selectors) {
    const value = $(selector).first().text().trim();

    if (
      value &&
      value.length < 150 &&
      !/hotnigerianjobs|job vacancies|career opportunities/i.test(value)
    ) {
      return value;
    }
  }

  $("tr, li, p").each((_, element) => {
    if (company) return;

    const match = $(element).text().trim().match(
      /^(?:company|employer|organization)\s*:\s*(.+)$/i
    );

    if (match && match[1].length < 150) {
      company = match[1].trim();
    }
  });

  return company;
}

// ==========================================
// EXTRACT JOB DETAILS
// ==========================================

async function extractJob(url) {
  const $ = await fetchPage(url);

  const title =
    $("h1").first().text().trim() ||
    $("meta[property='og:title']").attr("content") ||
    $("title").text().trim();

  // Read the job post once, as clean lines, and use it for everything
  const lines = toLines($);
  const sections = parseJobSections($, lines);
  const company = extractCompany($) || sections.company;

  // The full post with its line breaks, not the short meta summary
  const fullText = lines.join("\n").slice(0, 30000);

  // One-line version of the same text for Gemini
  const rawContent = fullText.replace(/\s+/g, " ").trim();

  const description =
    fullText ||
    $("meta[name='description']").attr("content") ||
    $("meta[property='og:description']").attr("content") ||
    null;

  // ========================================
  // EXTRACT APPLICATION LINKS
  // ========================================

  const applicationLinks = [];

  $("a[href]").each((_, element) => {
    const href = normalizeUrl($(element).attr("href"));
    const text = $(element).text().trim();

    if (
      href &&
      !href.includes("hotnigerianjobs.com") &&
      /apply|application|career|recruit|submit|email/i.test(text)
    ) {
      applicationLinks.push({
        text,
        url: href,
      });
    }
  });

  // ========================================
  // GENERATE CONTENT HASH
  // ========================================

  const contentHash = crypto
    .createHash("sha256")
    .update(`${title}|${description}|${rawContent}`)
    .digest("hex");

  return {
    title: title || "Untitled vacancy",

    company: company || null,
    location: sections.location,
    employment_type: sections.employment_type,
    salary: sections.salary,
    requirements: sections.requirements,
    responsibilities: sections.responsibilities,
    qualifications: sections.qualifications,

    description,

    source_name: "HotNigerianJobs",
    source_url: url,

    application_url: applicationLinks[0]?.url || null,

    raw_content: rawContent,

    ai_processed: false,

    ai_extracted_data: {
      extracted_application_links: applicationLinks,
    },

    content_hash: contentHash,

    verification_status: "pending",
    is_published: false,
    is_active: true,

    last_seen_at: new Date().toISOString(),
  };
}

// ==========================================
// GET EXISTING DATABASE RECORDS
// ==========================================

async function getExistingJobs(urls) {
  const existingMap = new Map();

  for (let i = 0; i < urls.length; i += DB_BATCH_SIZE) {
    const batch = urls.slice(i, i + DB_BATCH_SIZE);

    const { data, error } = await externalJobsDB
      .from("external_jobs")
      .select(
        "id, source_url, content_hash, is_published, verification_status, is_active, requirements, responsibilities, qualifications, location, employment_type, salary"
      )
      .in("source_url", batch);

    if (error) throw error;

    for (const job of data || []) {
      existingMap.set(job.source_url, job);
    }
  }

  return existingMap;
}

// ==========================================
// CONTROLLED CONCURRENCY
// ==========================================

async function processWithConcurrency(items, worker, concurrency) {
  let nextIndex = 0;

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (true) {
        const index = nextIndex++;

        if (index >= items.length) return;

        await worker(items[index], index);
      }
    }
  );

  await Promise.all(workers);
}

// ==========================================
// MAIN SCRAPER
// ==========================================

export async function scrapeHotNigerianJobs() {
  console.log("\n==================================");
  console.log("JOBNIX HOTNIGERIANJOBS SCRAPER");
  console.log("==================================\n");

  // Create scraper run record.
  const { data: run, error: runError } = await externalJobsDB
    .from("external_job_scraper_runs")
    .insert({
      source_name: "HotNigerianJobs",
      status: "running",
    })
    .select("id")
    .single();

  if (runError) throw runError;

  const runId = run.id;

  let jobsFound = 0;
  let jobsInserted = 0;
  let jobsUpdated = 0;
  let jobsSkipped = 0;

  try {
    // ========================================
    // STEP 1: COLLECT JOB LISTINGS
    // ========================================

    console.log("STEP 1: Collecting job listings...\n");

    const uniqueLinks = new Set();

    for (const listingUrl of LISTING_PAGES) {
      try {
        console.log(`Checking: ${listingUrl}`);

        const $ = await fetchPage(listingUrl);

        const links = extractJobLinks($);

        links.forEach((link) => uniqueLinks.add(link));

        console.log(
          `Found ${links.length} links. Total unique: ${uniqueLinks.size}`
        );
      } catch (error) {
        console.error(
          `Listing page failed: ${listingUrl}`,
          error.message
        );

        jobsSkipped++;
      }

      await delay(REQUEST_DELAY);
    }

    const urls = [...uniqueLinks];

    jobsFound = urls.length;

    console.log(`\nTotal unique jobs found: ${jobsFound}\n`);

    if (!urls.length) {
      console.log("No job links found. Check listing URLs and selectors.");
    }

    // ========================================
    // STEP 2: CHECK EXISTING RECORDS
    // ========================================

    console.log("STEP 2: Checking existing database records...\n");

    const existingJobs = await getExistingJobs(urls);

    console.log(`Existing records found: ${existingJobs.size}`);

    console.log(
      `New records to process: ${urls.length - existingJobs.size}\n`
    );

    // ========================================
    // STEP 3: EXTRACT AND SAVE JOBS
    // ========================================

    console.log("STEP 3: Extracting and saving jobs...\n");

    let completed = 0;

    await processWithConcurrency(
      urls,
      async (url) => {
        try {
          const scrapedJob = await extractJob(url);

          // Build database record.
          const externalJobRecord = {
            title: scrapedJob.title,

            company: scrapedJob.company || null,
            location: scrapedJob.location || null,
            employment_type: scrapedJob.employment_type || null,
            salary: scrapedJob.salary || null,

            description: scrapedJob.description || null,
            requirements: scrapedJob.requirements || null,
            responsibilities: scrapedJob.responsibilities || null,
            qualifications: scrapedJob.qualifications || null,

            source_name: "HotNigerianJobs",
            source_url: scrapedJob.source_url,

            application_url:
              scrapedJob.application_url || null,

            // Preserve original page content for Gemini.
            raw_content:
              scrapedJob.raw_content ||
              scrapedJob.description ||
              null,

            ai_processed: false,

            // Preserve extracted application links.
            ai_extracted_data:
              scrapedJob.ai_extracted_data || {},

            verification_status: "pending",
            is_published: false,
            is_active: true,
          };

          const existing = existingJobs.get(url);

          if (existing) {
            const updateData = {
              last_seen_at: new Date().toISOString(),
            };

            // Only update content awaiting admin review.
            const canUpdateContent =
              !existing.is_published &&
              existing.verification_status === "pending";

            if (canUpdateContent) {
              // Preserve an admin-disabled job.
              if (existing.is_active) {
                updateData.is_active = true;
              }

              // Update content only when it has changed.
              if (existing.content_hash !== scrapedJob.content_hash) {
                Object.assign(updateData, {
                  title: externalJobRecord.title,
                  company: externalJobRecord.company,
                  description: externalJobRecord.description,
                  raw_content: externalJobRecord.raw_content,
                  application_url: externalJobRecord.application_url,

                  content_hash: scrapedJob.content_hash,

                  ai_processed: false,

                  ai_extracted_data:
                    scrapedJob.ai_extracted_data || {},
                });
              }

              // Fill blank fields (including rows saved earlier) without
              // overwriting anything from the AI step or an admin edit.
              for (const field of [
                "requirements",
                "responsibilities",
                "qualifications",
                "location",
                "employment_type",
                "salary",
              ]) {
                if (!existing[field] && externalJobRecord[field]) {
                  updateData[field] = externalJobRecord[field];
                }
              }
            }

            const { error } = await externalJobsDB
              .from("external_jobs")
              .update(updateData)
              .eq("id", existing.id);

            if (error) throw error;

            jobsUpdated++;
          } else {
            // Insert new jobs as pending.
            const { error } = await externalJobsDB
              .from("external_jobs")
              .insert({
                ...externalJobRecord,

                content_hash: scrapedJob.content_hash,

                last_seen_at: new Date().toISOString(),
              });

            if (error) throw error;

            jobsInserted++;
          }
        } catch (error) {
          jobsSkipped++;

          console.error(`Failed: ${url} - ${error.message}`);
        } finally {
          completed++;

          console.log(
            `[${completed}/${jobsFound}] ` +
              `Saved: ${jobsInserted} | ` +
              `Updated: ${jobsUpdated} | ` +
              `Failed: ${jobsSkipped}`
          );

          await delay(REQUEST_DELAY);
        }
      },
      CONCURRENCY
    );

    // ========================================
    // STEP 4: UPDATE SCRAPER RUN SUMMARY
    // ========================================

    const { error: summaryError } = await externalJobsDB
      .from("external_job_scraper_runs")
      .update({
        status: "completed",
        completed_at: new Date().toISOString(),

        jobs_found: jobsFound,
        jobs_inserted: jobsInserted,
        jobs_updated: jobsUpdated,
        jobs_skipped: jobsSkipped,
      })
      .eq("id", runId);

    if (summaryError) throw summaryError;

    const result = {
      success: true,
      jobsFound,
      jobsInserted,
      jobsUpdated,
      jobsSkipped,
    };

    console.log("\n==================================");
    console.log("SCRAPING COMPLETED");
    console.log("==================================");

    console.table(result);

    return result;
  } catch (error) {
    await externalJobsDB
      .from("external_job_scraper_runs")
      .update({
        status: "failed",
        completed_at: new Date().toISOString(),
        error_message: error.message,
      })
      .eq("id", runId);

    console.error("\nSCRAPER FAILED:", error.message);

    throw error;
  }
}