 // ═══════════════════════════════════════════════════════════════════════════
// controllers/informalJobs.controller.js  (ONE file: posting + applying)
//
// Everything about informal jobs that changed: areas, informal pay, duration
// plans (3 weeks / 1 month / 2 months), workers needed (+₦500 per extra worker),
// who to hire (male / female / both, with how many of each), one edit in the
// first 3 days, review days given back, and decline reasons.
//
// jobs.controller.js re-exports these five functions, so your routes do not
// need to change:  submitInformalJob, updateInformalJob, approveJob,
// rejectJob, getMyJobs
//
// Run jobnix-informal-migration.sql AND jobnix-gender-migration.sql in Supabase
// BEFORE deploying this.
// Also holds: applyToInformalJob, getMyInformalApplications, setInformalJobTakenDown
// ═══════════════════════════════════════════════════════════════════════════

import { supabase } from "../config/supabase.js";
import * as notificationService from "../services/notificationService.js";
import messagingAdminDB from "../lib/messagingAdminDB.js";
import { findOrCreateConversation } from "../lib/conversations.js";
import { getMissingForApplicant } from "../lib/applicantProfile.js";
import { sendApplicationEmails } from "../lib/applicationEmails.js";
import { polishDescription } from "../services/polishDescription.js";
// Same slug generator as jobs.controller.js (kept here so this file doesn't
// import from that one, which would be a circular import).
function generateSlug(title, company, location, shortId) {
  const parts = [title, company ? `at-${company}` : null, location]
    .filter(Boolean)
    .join(" ");

  const base = parts
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 74);

  return `${base}-${shortId}`;
}

// ───────────────────────────────────────────────────────────────────────────
// SECTION 1 — settings and helpers (paste under your imports)
// ───────────────────────────────────────────────────────────────────────────

// How long a job runs and what it costs (NGN). The server decides the price,
// the form only sends the plan id.
const INFORMAL_PLANS = {
  "3w": { days: 21, fee: 2000 }, // Short hire
  "1m": { days: 42, fee: 3500 }, // Standard: 1 month 2 weeks
  "2m": { days: 60, fee: 4000 }, // Extended
};

// Each business gets its first informal job free: 3 weeks, 1 worker.
// Keep these the same as in webAIChat.controller.js.
const FREE_PLAN_ID = "3w";
const FREE_JOB_REFERENCE = "FREE-FIRST-JOB";

const isFirstJob = async (businessId) => {
  // Remembered even if the job is later deleted (see free-job-tracking.sql)
  const { data: used, error: usedErr } = await supabase
    .from("free_job_claims").select("business_id").eq("business_id", String(businessId)).maybeSingle();
  if (usedErr) throw usedErr;
  if (used) return false;

  const { count, error } = await supabase
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("submitted_by_business_id", businessId)
    .eq("work_type", "informal")
    .eq("payment_status", "paid")
    .neq("status", "draft");
  if (error) throw error;
  return !count;
};

// Extra charge by number of workers needed. 1 worker = no extra.
// Every extra worker adds ₦500 on top. Change the numbers here any time.
const MAX_WORKERS = 10;
const WORKER_EXTRA_FEE = 500;
const workerTopup = (n) => Math.max(0, n - 1) * WORKER_EXTRA_FEE;

// A live job gets ONE edit, and only in the first 3 days after it went live.
// After that (or once the edit is used) the business must extend the job or post a new one.
const EDIT_LIMIT = 1;
const EDIT_WINDOW_DAYS = 3;
const DAY_MS = 86400000;

const INFORMAL_STATES = [
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta",
  "Ebonyi", "Edo", "Ekiti", "Enugu", "FCT (Abuja)", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina",
  "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau",
  "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara",
];
const PAY_TYPES = ["Daily", "Weekly", "Monthly", "Per job"];

const cleanLocations = (list) => {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list
    .map((s) => String(s).trim().replace(/\s+/g, " ").slice(0, 60))
    .filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()))
    .slice(0, 30);
};

// Keep what the user typed ("₦15,000", "15k - 20k"), just tidied and length-limited.
const cleanPay = (text) => {
  const s = String(text ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
  return s || null;
};

// Returns { error } or { state, locations, payType, payAmount }
const readInformalExtras = (body) => {
  const { candidate_state, candidate_locations, pay_type, pay_amount } = body;
  if (!INFORMAL_STATES.includes(candidate_state)) return { error: "Choose a valid state to hire from." };

  const locations = cleanLocations(candidate_locations);
  if (locations.length === 0) return { error: "Choose where to hire from." };

  const allEntry = `All ${candidate_state}`;
  const hasAll = locations.some((l) => l.toLowerCase() === allEntry.toLowerCase());
  if (hasAll && locations.length > 1) return { error: "Choose either the whole state or specific areas, not both." };

  return {
    state: candidate_state,
    locations: hasAll ? [allEntry] : locations,
    payType: PAY_TYPES.includes(pay_type) ? pay_type : null,
    payAmount: cleanPay(pay_amount),
  };
};

// Returns { workers } or { error }
const readWorkers = (value) => {
  const n = Number(value ?? 1);
  if (!Number.isInteger(n) || n < 1 || n > MAX_WORKERS) {
    return { error: `Choose how many workers you need (1 to ${MAX_WORKERS}).` };
  }
  return { workers: n };
};

// ── Who the employer wants to hire ─────────────────────────────────────────
// "male"   -> all workers are men.
// "female" -> all workers are women.
// "both"   -> with 1 worker: either gender (no counts).
//             with 2+ workers: how many men and how many women, at least 1 of
//             each, and together they must equal the number of workers.
// `workers` is the final number of workers for the job.
// Returns { gender, male, female } or { error }.
const GENDER_CHOICES = ["male", "female", "both"];

const readGender = (body, workers) => {
  const g = body.gender_preference;
  if (!GENDER_CHOICES.includes(g)) {
    return { error: "Choose who you want to hire: male, female or both." };
  }
  if (g === "male") return { gender: g, male: workers, female: 0 };
  if (g === "female") return { gender: g, male: 0, female: workers };

  // both
  if (workers === 1) return { gender: g, male: null, female: null };
  const m = Number(body.male_needed);
  const f = Number(body.female_needed);
  if (!Number.isInteger(m) || !Number.isInteger(f) || m < 1 || f < 1 || m + f !== workers) {
    return { error: `Tell us how many men and how many women. They must add up to ${workers}.` };
  }
  return { gender: g, male: m, female: f };
};

// What the business pays: plan price + worker top-up.
const priceFor = (planId, workers) =>
  (INFORMAL_PLANS[planId]?.fee ?? 0) + workerTopup(workers);

const formatDate = (d) =>
  new Date(d).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" });

// ── Editing rules ──────────────────────────────────────────────────────────
// A job that has never been live (unpaid, waiting for first review, or rejected
// before going live) can be changed freely. Once a job has been live:
//   - it gets ONE edit (edit_count), and only within 3 days of first going live
//   - after that, or once the edit is used, it is locked: the business must
//     extend the same job, or post a new one
//   - fixing a rejection never counts as the edit
// Returns null when there is nothing to enforce, { locked: false, ... } when an
// edit is still allowed, or { locked: true, code, message } when it is not.
const getEditInfo = (job) => {
  if (job.work_type !== "informal" || !job.starts_at) return null; // never been live

  const now = Date.now();
  const ended = job.expires_at && new Date(job.expires_at).getTime() <= now;

  if (ended) {
    return {
      locked: true,
      code: "JOB_ENDED",
      message:
        "This job has ended, so it can't be edited. To hire again, post it again: your details are copied, " +
        "and you can change the location or the number of workers.",
    };
  }

  // A rejection must always be fixable, so it is never locked or counted.
  if (job.status === "rejected") return null;

  const used = job.edit_count || 0;

  // The one edit was used and the job is waiting for the admin to review it.
  if (job.status === "pending") {
    return {
      locked: true,
      code: "IN_REVIEW",
      message: "Your edited job is waiting for review, so it can't be changed again until the review is done.",
    };
  }

  if (job.status !== "approved") return null;

  const editableUntil = new Date(new Date(job.starts_at).getTime() + EDIT_WINDOW_DAYS * DAY_MS);

  if (Date.now() > editableUntil.getTime()) {
    return {
      locked: true,
      code: "EDIT_LOCKED",
      message:
        `A job can only be edited in the first ${EDIT_WINDOW_DAYS} days after it goes live. ` +
        `This job went live on ${formatDate(job.starts_at)}, so editing closed on ${formatDate(editableUntil)}. ` +
        `To keep this same job running, extend it. To change the location or hire more workers, ` +
        `post it again as a new job (your details are copied).`,
    };
  }

  if (used >= EDIT_LIMIT) {
    return {
      locked: true,
      code: "EDIT_USED",
      message:
        "You have already used the one edit allowed for this job. " +
        "To keep this same job running, extend it. To change the location or hire more workers, " +
        "post it again as a new job (your details are copied).",
    };
  }

  return { locked: false, editable_until: editableUntil.toISOString(), edits_left: EDIT_LIMIT - used };
};

// ── Review time is given back ──────────────────────────────────────────────
// When a live job is edited it goes back to review and is offline. The time it
// waits for the admin is added back to its end date so the business loses no days.
// Returns the new end date, or null if the job has no running clock yet.
const creditedExpiry = (job, now = new Date()) => {
  if (!job.expires_at || !job.review_started_at) return null;
  const waited = Math.max(0, now.getTime() - new Date(job.review_started_at).getTime());
  return new Date(new Date(job.expires_at).getTime() + waited).toISOString();
};

// Time fields to set when an informal job is approved.
const approvalTimeFields = (job, now = new Date()) => {
  if (job.work_type !== "informal") return {};

  // Re-approval after an edit: give back the days it waited.
  const credited = creditedExpiry(job, now);
  if (credited) return { expires_at: credited, review_started_at: null };

  // First approval: the clock starts now.
  if (job.duration_days) {
    return {
      starts_at: now.toISOString(),
      expires_at: new Date(now.getTime() + job.duration_days * DAY_MS).toISOString(),
      review_started_at: null,
    };
  }
  return {};
};


// ───────────────────────────────────────────────────────────────────────────
// SECTION 2 — functions to REPLACE in the controller
// ───────────────────────────────────────────────────────────────────────────

// ─── CREATE INFORMAL JOB (business or agent submits — goes to "pending") ─────
export const submitInformalJob = async (req, res) => {
  try {
    const {
      title, location, role_category, description, responsibilities, benefits,
      postAs, // 'owner' | 'agent'
      agent_name, agent_phone, // only meaningful when postAs === 'agent'
    } = req.body;

    if (!req.businessId) {
      return res.status(401).json({ success: false, message: "Must be logged in as a business to submit a job" });
    }

    const cleanTitle = String(title ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
    const cleanDescription = String(description ?? "").trim();
    if (!cleanTitle || !cleanDescription) {
      return res.status(400).json({ success: false, message: "Title and description are required" });
    }

    // Candidate state/areas and pay (informal jobs use pay_type + pay_amount, not salary_min/max)
    const extras = readInformalExtras(req.body);
    if (extras.error) return res.status(400).json({ success: false, message: extras.error });

    // How long the job runs, and how many workers are needed
    const isFree = await isFirstJob(req.businessId);
    const planId = isFree ? FREE_PLAN_ID : req.body.plan;
    const plan = INFORMAL_PLANS[planId];
    if (!plan) return res.status(400).json({ success: false, message: "Choose how long your job should run." });

    const w = readWorkers(isFree ? 1 : req.body.workers_needed);
    if (w.error) return res.status(400).json({ success: false, message: w.error });

    // Who the employer wants to hire: male, female or both (and how many of each)
    const gen = readGender(req.body, w.workers);
    if (gen.error) return res.status(400).json({ success: false, message: gen.error });

    const isAgent = postAs === "agent";
    const cleanAgentName = String(agent_name ?? "").trim();
    const cleanAgentPhone = String(agent_phone ?? "").trim();
    if (isAgent && (!cleanAgentName || !cleanAgentPhone)) {
      return res.status(400).json({ success: false, message: "Agent name and phone are required when posting as an agent" });
    }

    // Tidy the description with AI, after all checks have passed
    // Skipped when the business already checked the text in the preview
    const finalDescription = req.body.description_reviewed === true
      ? cleanDescription
      : await polishDescription({ title: cleanTitle, location, text: cleanDescription });

    const shortId = Math.random().toString(36).slice(2, 8);
    const slug = generateSlug(cleanTitle, "", location, shortId);

    const { data, error } = await supabase
      .from("jobs")
      .insert([{
        title: cleanTitle,
        location,
        role_category,
        work_type: "informal",
        job_type: "Full-time",
        description: finalDescription,
        requirements: [],
        responsibilities: responsibilities || [],
        benefits: benefits || [],

        // Informal pay (formal jobs use salary_min / salary_max instead)
        pay_type: extras.payType,
        pay_amount: extras.payAmount,

        // Where candidates should come from
        candidate_state: extras.state,
        candidate_locations: extras.locations,

        // How long it runs and how many workers. The clock starts when the admin approves.
        plan: planId,
        duration_days: plan.days,
        workers_needed: w.workers,

        // Who the employer wants to hire
        gender_preference: gen.gender,
        male_needed: gen.male,
        female_needed: gen.female,

        // Informal jobs are always one-click. Set here so the client can't send anything else.
        apply_method: "platform",
        apply_link: null,
        apply_email: null,
        how_to_apply: null,
        recruiter_email: null,
        slug,

        // Approval — pending until admin reviews
        status: "pending",
        submitted_by_business_id: req.businessId,

        // Agent
        posted_by_type: isAgent ? "agent" : "owner",
        agent_name: isAgent ? cleanAgentName : null,
        agent_phone: isAgent ? cleanAgentPhone : null,
        agent_liability_accepted: isAgent,
        agent_liability_accepted_at: isAgent ? new Date().toISOString() : null,

        // Payment — required before the job can go live. Plan price + worker top-up.
        // The first job is free, so it is saved as already paid at 0.
        payment_status: isFree ? "paid" : "pending",
        payment_amount: isFree ? 0 : priceFor(planId, w.workers),
        payment_currency: "NGN",
        ...(isFree ? { payment_reference: FREE_JOB_REFERENCE, paid_at: new Date().toISOString() } : {}),
      }])
      .select()
      .single();

    // The database allows only one free job per business (stops two requests at once)
    if (error?.code === "23505" && isFree) {
      return res.status(409).json({ success: false, message: "You've already used your free job. Please try again." });
    }
    if (error) throw error;
    res.status(201).json({
      success: true,
      data,
      message: isFree ? "Your free job is submitted for approval." : "Job submitted — pending approval and payment.",
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── BUSINESS: PREVIEW THE TIDIED DESCRIPTION (nothing is saved) ─────────────
const PREVIEWS_PER_HOUR = 10;
const previewUses = new Map(); // resets when the server restarts

export const previewDescription = async (req, res) => {
  if (!req.businessId) {
    return res.status(401).json({ success: false, message: "Must be logged in as a business" });
  }
  const title = String(req.body?.title ?? "").trim().slice(0, 120);
  const location = String(req.body?.location ?? "").trim().slice(0, 120);
  const text = String(req.body?.description ?? "").trim();
  if (!title || !text) {
    return res.status(400).json({ success: false, message: "Title and description are required" });
  }

  const now = Date.now();
  const recent = (previewUses.get(req.businessId) || []).filter((t) => now - t < 3600000);
  // Over the limit: show their own words instead of calling the AI again
  if (recent.length >= PREVIEWS_PER_HOUR) return res.json({ success: true, data: { description: text } });
  previewUses.set(req.businessId, [...recent, now]);

  const description = await polishDescription({ title, location, text });
  return res.json({ success: true, data: { description } });
};

// ─── BUSINESS: EDIT MY INFORMAL JOB ───────────────────────────────────────────
export const updateInformalJob = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      title, location, role_category, description, responsibilities, benefits,
      postAs, agent_name, agent_phone,
    } = req.body;

    if (!req.businessId) {
      return res.status(401).json({ success: false, message: "Must be logged in as a business" });
    }

    const { data: existing, error: fetchErr } = await supabase
      .from("jobs")
      .select(
        "id, work_type, submitted_by_business_id, status, slug, plan, workers_needed, payment_status, " +
        "starts_at, expires_at, edit_count, agent_liability_accepted, agent_liability_accepted_at, description"
      )
      .eq("id", id)
      .maybeSingle();
    if (fetchErr) throw fetchErr;

    // 404 rather than 403 so we don't reveal that the job exists
    if (!existing || existing.work_type !== "informal" || existing.submitted_by_business_id !== req.businessId) {
      return res.status(404).json({ success: false, message: "Job not found" });
    }

    // A live job gets one edit, in its first 3 days. (Never-live jobs and rejected jobs are free to fix.)
    const editInfo = getEditInfo(existing);
    if (editInfo?.locked) {
      return res.status(403).json({ success: false, code: editInfo.code, message: editInfo.message });
    }

    // A rejected job whose time already ran out can't come back.
    if (existing.status === "rejected" && existing.expires_at && new Date(existing.expires_at) < new Date()) {
      return res.status(403).json({
        success: false,
        code: "JOB_ENDED",
        message: "This job's time has ended, so it can't be resubmitted. Post it again as a new job: your details are copied.",
      });
    }

    const cleanTitle = String(title ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
    const cleanDescription = String(description ?? "").trim();
    if (!cleanTitle || !cleanDescription) {
      return res.status(400).json({ success: false, message: "Title and description are required" });
    }

    const extras = readInformalExtras(req.body);
    if (extras.error) return res.status(400).json({ success: false, message: extras.error });

    const isAgent = postAs === "agent";
    const cleanAgentName = String(agent_name ?? "").trim();
    const cleanAgentPhone = String(agent_phone ?? "").trim();
    if (isAgent && (!cleanAgentName || !cleanAgentPhone)) {
      return res.status(400).json({ success: false, message: "Agent name and phone are required when posting as an agent" });
    }

    // Plan and number of workers can change only while the job is still unpaid
    // (the cancel-the-payment-popup-and-edit case). Once paid, the price is fixed.
    let planFields = {};
    if (existing.payment_status === "pending") {
      const planId = INFORMAL_PLANS[req.body.plan] ? req.body.plan : existing.plan;
      if (!INFORMAL_PLANS[planId]) {
        return res.status(400).json({ success: false, message: "Choose how long your job should run." });
      }
      const w = readWorkers(req.body.workers_needed ?? existing.workers_needed);
      if (w.error) return res.status(400).json({ success: false, message: w.error });

      planFields = {
        plan: planId,
        duration_days: INFORMAL_PLANS[planId].days,
        workers_needed: w.workers,
        payment_amount: priceFor(planId, w.workers),
      };
    }

    // Who the employer wants to hire. The number of workers is the new one while the
    // job is unpaid, otherwise the one that was already paid for.
    const finalWorkers = planFields.workers_needed ?? existing.workers_needed;
    const gen = readGender(req.body, finalWorkers);
    if (gen.error) return res.status(400).json({ success: false, message: gen.error });

    // Keep the same slug suffix, regenerate the readable part in case title/location changed.
    const existingShortId = existing.slug?.split("-").pop() || Math.random().toString(36).slice(2, 8);
    const slug = generateSlug(cleanTitle, "", location, existingShortId);

    // Only call the AI if the description was actually changed
    const sameText = (a) => String(a ?? "").replace(/\r/g, "").trim();
    const finalDescription =
      sameText(cleanDescription) === sameText(existing.description)
        ? existing.description
        : req.body.description_reviewed === true
        ? cleanDescription
        : await polishDescription({ title: cleanTitle, location, text: cleanDescription });

    const wasApproved = existing.status === "approved";
    const wasRejected = existing.status === "rejected";
    const nowIso = new Date().toISOString();

    const { data, error } = await supabase
      .from("jobs")
      .update({
        title: cleanTitle,
        location,
        role_category,
        description: finalDescription,
        responsibilities: responsibilities || [],
        benefits: benefits || [],

        pay_type: extras.payType,
        pay_amount: extras.payAmount,
        candidate_state: extras.state,
        candidate_locations: extras.locations,
        ...planFields,

        gender_preference: gen.gender,
        male_needed: gen.male,
        female_needed: gen.female,

        slug,

        posted_by_type: isAgent ? "agent" : "owner",
        agent_name: isAgent ? cleanAgentName : null,
        agent_phone: isAgent ? cleanAgentPhone : null,
        agent_liability_accepted: isAgent ? true : existing.agent_liability_accepted,
        agent_liability_accepted_at: isAgent
          ? (existing.agent_liability_accepted_at || nowIso)
          : existing.agent_liability_accepted_at,

        // A live job goes back to review, and a rejected one goes back too.
        // review_started_at notes when the wait began so the time can be given back on approval.
        ...(wasApproved
          ? {
              status: "pending", approved_by: null, approved_at: null, review_started_at: nowIso,
              edit_count: (existing.edit_count || 0) + 1, // this was the business's one edit
            }
          : {}),
        ...(wasRejected
          ? { status: "pending", rejection_reason: null, review_started_at: nowIso }
          : {}),
      })
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;

    res.json({
      success: true,
      data,
      message: wasApproved
        ? "Job updated and sent for review. That was your one edit for this job, so it can't be edited again. While it waits for approval the days are paused: they are added back to your running time, so you won't lose any."
        : wasRejected
        ? "Job updated and sent back for review."
        : "Job updated.",
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── ADMIN: APPROVE ───────────────────────────────────────────────────────────
export const approveJob = async (req, res) => {
  try {
    const { id } = req.params;

    const { data: job, error: fetchErr } = await supabase
      .from("jobs")
      .select("title, status, payment_status, work_type, duration_days, expires_at, review_started_at, submitted_by_business_id")
      .eq("id", id)
      .single();
    if (fetchErr) throw fetchErr;

    if (job.payment_status !== "paid") {
      return res.status(400).json({ success: false, message: "Cannot approve a job that hasn't been paid for" });
    }

    // Approving a live job again would restart its clock
    if (job.status !== "pending") {
      return res.status(400).json({ success: false, message: "Only jobs waiting for review can be approved" });
    }

    const now = new Date();

    const { data, error } = await supabase
      .from("jobs")
      .update({
        status: "approved",
        approved_by: req.userId,
        approved_at: now.toISOString(),
        // First approval starts the clock; re-approval after an edit gives back the review days.
        ...approvalTimeFields(job, now),
      })
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;

    // Mark any pending referral commission tied to this job as paid, now that the
    // job it was earned from has actually been approved, then tell the referrer.
    try {
      const { data: paidRows, error: refErr } = await supabase
        .from("referral_earnings")
        .update({ status: "paid", paid_at: new Date().toISOString() })
        .eq("job_id", id)
        .eq("status", "pending")
        .select("referrer_business_id, commission_amount, currency, referred_business_id");
      if (refErr) throw refErr;

      for (const row of paidRows || []) {
        const { data: referredBiz } = await supabase
          .from("business_profiles")
          .select("business_name")
          .eq("id", row.referred_business_id)
          .maybeSingle();

        if (typeof notificationService.notifyReferralCommissionEarned === "function") {
          await notificationService.notifyReferralCommissionEarned(
            row.referrer_business_id,
            referredBiz?.business_name || "a referred business",
            row.commission_amount,
            row.currency
          );
        }
      }
    } catch (refErr) {
      console.error("referral_earnings update/notify failed (non-fatal):", refErr.message);
    }

    if (job.submitted_by_business_id && typeof notificationService.notifyJobApproved === "function") {
      try {
        await notificationService.notifyJobApproved(job.submitted_by_business_id, job.title);
      } catch (notifyErr) {
        console.error("notifyJobApproved failed (non-fatal):", notifyErr.message);
      }
    }

    res.json({ success: true, data, message: "Job approved and now live" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── ADMIN: REJECT (a reason is required so the business knows what to fix) ──
export const rejectJob = async (req, res) => {
  try {
    const { id } = req.params;

    const reason = String(req.body.reason ?? "").trim().replace(/\s+/g, " ").slice(0, 500);
    if (reason.length < 10) {
      return res.status(400).json({
        success: false,
        message: "Give a reason (at least 10 characters) so the business knows what to fix.",
      });
    }

    const { data: job, error: fetchErr } = await supabase
      .from("jobs")
      .select("title, status, expires_at, review_started_at, submitted_by_business_id")
      .eq("id", id)
      .single();
    if (fetchErr) throw fetchErr;

    if (job.status !== "pending") {
      return res.status(400).json({ success: false, message: "Only jobs waiting for review can be rejected" });
    }

    // If this was a live job that was edited, the days it waited for the admin are still given back.
    const credited = creditedExpiry(job);

    const { data, error } = await supabase
      .from("jobs")
      .update({
        status: "rejected",
        rejection_reason: reason,
        review_started_at: null,
        ...(credited ? { expires_at: credited } : {}),
      })
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;

    if (job.submitted_by_business_id && typeof notificationService.notifyJobRejected === "function") {
      try {
        await notificationService.notifyJobRejected(job.submitted_by_business_id, job.title, reason);
      } catch (notifyErr) {
        console.error("notifyJobRejected failed (non-fatal):", notifyErr.message);
      }
    }

    res.json({ success: true, data, message: "Job rejected" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── BUSINESS: MY JOBS (each job says whether it can still be edited) ────────
export const getMyJobs = async (req, res) => {
  try {
    const { data: me, error: meErr } = await supabase.from("profiles").select("email").eq("id", req.businessId).single();
    if (meErr) throw meErr;

    // Two simple queries instead of one .or() string, so an email with special
    // characters can't break the filter. "%" "_" "\" are escaped for ilike.
    const safeEmail = String(me.email || "").replace(/[\\%_]/g, "\\$&");
    const select = "*, companies(id, name, logo_url)";

    const [byEmail, byBusiness] = await Promise.all([
      safeEmail
        ? supabase.from("jobs").select(select).ilike("recruiter_email", safeEmail)
        : Promise.resolve({ data: [], error: null }),
      supabase.from("jobs").select(select).eq("submitted_by_business_id", req.businessId),
    ]);
    if (byEmail.error) throw byEmail.error;
    if (byBusiness.error) throw byBusiness.error;

    const seen = new Set();
    const jobs = [...(byEmail.data || []), ...(byBusiness.data || [])]
      .filter((j) => !seen.has(j.id) && seen.add(j.id))
      .sort((a, b) => new Date(b.created_date) - new Date(a.created_date));

    const data = jobs.map((j) => {
      const info = getEditInfo(j);
      return {
        ...j,
        // null = nothing special; { code, message } = locked; editable_until = last day to edit
        edit_lock: info?.locked ? { code: info.code, message: info.message } : null,
        editable_until: info && !info.locked ? info.editable_until : null,
        edits_left: info && !info.locked ? info.edits_left : 0,
      };
    });

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// APPLYING TO INFORMAL JOBS (job seekers) + TAKE DOWN (business)
// Informal jobs ALWAYS apply on Jobnix; the application goes into the
// applications table, where the business that posted the job sees it.
// Needs informal-apply.sql run in Supabase.
// ═══════════════════════════════════════════════════════════════════════════

// CHANGE THIS if your requireAuth middleware names the user differently.
const currentUserId = (req) => req.user?.id || req.userId || null;

const MESSAGE_MAX = 500;

const KNOWN_ERRORS = {
  JOB_NOT_FOUND: [404, "This job couldn't be found."],
  NOT_INFORMAL: [400, "This job can't be applied for here."],
  JOB_CLOSED: [410, "This job is no longer open."],
  JOB_TAKEN_DOWN: [410, "The business has stopped taking applications for this job."],
  NO_PROFILE: [400, "Please finish setting up your profile before applying."],
  ALREADY_APPLIED: [409, "You've already applied for this job."],
};

 export const applyToInformalJob = async (req, res) => {
  try {
    const userId = currentUserId(req);
    if (!userId) {
      return res.status(401).json({ success: false, message: "Please sign in to apply." });
    }

    const jobId = req.params.id;
    const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    if (message.length > MESSAGE_MAX) {
      return res
        .status(400)
        .json({ success: false, message: `Your message is too long (max ${MESSAGE_MAX} characters).` });
    }

    // Where the applicant is right now
    const locationLabel =
      typeof req.body?.applicant_location === "string" ? req.body.applicant_location.trim().slice(0, 200) : "";
    const lat = req.body?.applicant_lat;
    const lng = req.body?.applicant_lng;
    const hasCoords =
      typeof lat === "number" && typeof lng === "number" &&
      Number.isFinite(lat) && Number.isFinite(lng) &&
      Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    if (!locationLabel && !hasCoords) {
      return res.status(400).json({ success: false, message: "Please tell us where you are right now to apply." });
    }

    // Can't apply to your own job
    const { data: target } = await supabase
      .from("jobs").select("title, submitted_by_business_id").eq("id", jobId).maybeSingle();
    if (target?.submitted_by_business_id === userId) {
      return res.status(400).json({ success: false, message: "You can't apply to your own job." });
    }

    // The profile must be ready
    const missing = await getMissingForApplicant(userId, "informal");
    if (missing.length) {
      const { data: previous } = await supabase
        .from("applications").select("id")
        .eq("job_id", jobId).eq("applicant_id", userId).maybeSingle();
      if (previous) {
        return res.status(409).json({ success: false, message: KNOWN_ERRORS.ALREADY_APPLIED[1] });
      }
      return res.status(422).json({
        success: false,
        code: "PROFILE_INCOMPLETE",
        message: `Finish your profile to apply: ${missing.join("; ")}`,
        missing,
      });
    }

    const { data, error } = await supabase.rpc("apply_to_informal_job", {
      p_job_id: jobId,
      p_applicant_id: userId,
      p_message: message || null,
    });

    if (error) {
      const code = Object.keys(KNOWN_ERRORS).find((c) => String(error.message || "").includes(c));
      if (code) {
        const [status, text] = KNOWN_ERRORS[code];
        return res.status(status).json({ success: false, message: text });
      }
      if (error.code === "22P02") {
        return res.status(404).json({ success: false, message: KNOWN_ERRORS.JOB_NOT_FOUND[1] });
      }
      console.error("[informalApplications] apply failed:", error);
      return res
        .status(500)
        .json({ success: false, message: "Couldn't send your application. Please try again." });
    }

    // Save the location (non-fatal if it fails)
    const { error: locErr } = await supabase
      .from("applications")
      .update({
        applicant_location: locationLabel || null,
        applicant_lat: hasCoords ? lat : null,
        applicant_lng: hasCoords ? lng : null,
      })
      .eq("job_id", jobId)
      .eq("applicant_id", userId);
    if (locErr) console.error("[informalApplications] saving location failed (non-fatal):", locErr.message);

    // In-app notice to the job seeker (non-fatal)
    try {
      await notificationService.notifyApplicationReceived(userId, target?.title || "this job");
    } catch (e) {
      console.error("[informalApplications] applicant notify failed:", e.message);
    }

    // Emails to the candidate AND the business that posted the job
        try {
      await sendApplicationEmails({
        jobId,
        applicantId: userId,
        businessId: target?.submitted_by_business_id,
        coverLetterText: message,
      });
    } catch (e) {
      console.error("email failed:", e.message);
    }

    // Message and notify the business (non-fatal)
    try {
      if (target?.submitted_by_business_id) {
        const { conversationId, applicantName } = await findOrCreateConversation({
          businessId: target.submitted_by_business_id,
          applicantId: userId,
          jobId,
        });

        const { error: msgErr } = await messagingAdminDB.from("messages").insert({
          conversation_id: conversationId,
          sender_id: userId,
          content:
            `${applicantName} applied for "${target.title}"` +
            (locationLabel ? ` \u2014 currently in ${locationLabel}.` : ".") +
            (message ? `\n\n${message}` : ""),
        });
        if (msgErr) console.error("[informalApplications] message failed:", msgErr.message);

        await notificationService.notifyNewApplicant(
          target.submitted_by_business_id,
          target.title,
          applicantName
        );
      }
    } catch (chatErr) {
      console.error("[informalApplications] message/notify failed (non-fatal):", chatErr.message);
    }

    return res.status(201).json({ success: true, data });
  } catch (err) {
    console.error("[informalApplications] apply failed:", err);
    return res
      .status(500)
      .json({ success: false, message: "Couldn't send your application. Please try again." });
  }
};

 
// GET /jobs/my-informal-applications
// Returns { id, job_id, status, applied_at, message, job: {...} } rows,
// the shape MyCvPage.jsx expects.
export const getMyInformalApplications = async (req, res) => {
  try {
    const userId = currentUserId(req);
    if (!userId) {
      return res.status(401).json({ success: false, message: "Please sign in." });
    }

    const { data, error } = await supabase
      .from("applications")
      .select(
        "id, job_id, status, applied_at, message, " +
          "jobs!inner(id, title, location, pay_amount, pay_type, work_type, " +
          "companies(name, logo_url), " +
          "business_profiles!jobs_submitted_by_business_id_fkey(business_name))"
      )
      .eq("applicant_id", userId)
      .eq("jobs.work_type", "informal")
      .order("applied_at", { ascending: false });

    if (error) throw error;

    const rows = (data || []).map(({ jobs, ...rest }) => ({
      ...rest,
      job: jobs
        ? {
            id: jobs.id,
            title: jobs.title,
            location: jobs.location,
            pay_amount: jobs.pay_amount,
            pay_type: jobs.pay_type,
            // Informal jobs have no company_id: the name is the posting business's name
            company: jobs.business_profiles?.business_name || jobs.companies?.name || "",
          }
        : null,
    }));

    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error("[informalApplications] list failed:", err);
    return res.status(500).json({ success: false, message: "Couldn't load your applications." });
  }
};

// PATCH /jobs/informal/:id/takedown   body: { down: true | false }
// The business that posted the job takes it down (stops applications) or puts it back up.
// Nothing else changes: the job keeps its status, end date and payment.
export const setInformalJobTakenDown = async (req, res) => {
  try {
    if (!req.businessId) {
      return res.status(401).json({ success: false, message: "Must be logged in as a business" });
    }
    if (typeof req.body?.down !== "boolean") {
      return res.status(400).json({ success: false, message: "Say whether to take the job down or put it back up." });
    }

    const { data: job, error: fetchErr } = await supabase
      .from("jobs")
      .select("id, work_type, submitted_by_business_id, expires_at")
      .eq("id", req.params.id)
      .maybeSingle();
    if (fetchErr) throw fetchErr;

    // 404 (not 403) so we don't reveal that someone else's job exists
    if (!job || job.work_type !== "informal" || job.submitted_by_business_id !== req.businessId) {
      return res.status(404).json({ success: false, message: "Job not found" });
    }

    // A job whose time has ended can't be put back up (post it again instead)
    if (!req.body.down && job.expires_at && new Date(job.expires_at) < new Date()) {
      return res.status(400).json({
        success: false,
        message: "This job's time has ended, so it can't be put back up. Post it again as a new job.",
      });
    }

    const { data, error } = await supabase
      .from("jobs")
      .update({ taken_down_at: req.body.down ? new Date().toISOString() : null })
      .eq("id", job.id)
      .select("id, taken_down_at")
      .single();
    if (error) throw error;

    return res.json({
      success: true,
      data,
      message: req.body.down
        ? "Job taken down. People can no longer apply. Applications you already have stay in your Applicants tab."
        : "Job is back up. People can apply again.",
    });
  } catch (err) {
    console.error("[informalApplications] take down failed:", err);
    return res.status(500).json({ success: false, message: "Couldn't update the job. Please try again." });
  }
};