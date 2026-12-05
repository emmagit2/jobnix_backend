 import { supabase } from "../config/supabase.js"; // service-role client
import crypto from "crypto";
import jwt from "jsonwebtoken"; // npm install jsonwebtoken
import { sendEmail } from "../lib/email.js";
import {
  recruiterLinkEmail,
  recruiterAccessCodeEmail,
  applicationConfirmationEmail,
} from "../lib/emailTemplates.js";
import * as notificationService from "../services/notificationService.js";
import { getMissingForApplicant } from "../lib/applicantProfile.js";

// in-app messaging (DB2) for informal-job applications
import { findOrCreateConversation } from "../lib/conversations.js";
import messagingAdminDB from "../lib/messagingAdminDB.js";

// Stops the application if the profile isn't ready. Returns true when it has
// already sent a response. 422 on purpose: the frontend treats 401 as sign-out.
const rejectIfProfileIncomplete = async (res, applicantId, workType) => {
  let missing;
  try {
    missing = await getMissingForApplicant(applicantId, workType);
  } catch (e) {
    console.error("Profile check failed:", e.message);
    res.status(500).json({ message: "Couldn't check your profile. Please try again." });
    return true;
  }
  if (!missing.length) return false;
  res.status(422).json({
    code: "PROFILE_INCOMPLETE",
    message: `Finish your profile to apply: ${missing.join("; ")}`,
    missing,
  });
  return true;
};

// How a job accepts applications. Keep in step with JobDetail.jsx.
const getEffectiveMethod = (job) => {
  if (job.work_type === "informal") return "platform";
  if (["platform", "email", "link"].includes(job.apply_method)) return job.apply_method;
  if (job.apply_email) return "email";
  if (job.apply_link) return "link";
  return "platform";
};

// =============================
// POST /applications
// One-click ("platform") apply, or starting to track an ("external") apply.
//
// "platform" — informal jobs: requires the applicant's current location, saves
// it, opens an in-app conversation with the poster and drops an "applied"
// message into it. Formal jobs: unchanged.
//
// "external" — the user clicked through to the employer's own website.
// We save a row with confirmed = false so they get a tracking email
// (<tracking_code>@track.jobnix.com). Nothing is sent to the employer.
// Email applications go through the apply-by-email route, not this one.
// =============================
export const createApplication = async (req, res) => {
  const applicantId = req.user.id;
  const {
    job_id, method, email_sent_to, email_body,
    applicant_location, applicant_lat, applicant_lng,
  } = req.body;

  if (!job_id || !method) {
    return res.status(400).json({ message: "job_id and method are required" });
  }

  if (method === "email") {
    return res.status(400).json({ message: "Email applications must be sent through the apply-by-email route." });
  }
  if (method !== "platform" && method !== "external") {
    return res.status(400).json({ message: "method must be 'platform' or 'external'" });
  }

  const { data: job } = await supabase
    .from("jobs")
    .select("id, title, work_type, status, submitted_by_business_id, apply_method, apply_email, apply_link, expires_at, taken_down_at")
    .eq("id", job_id)
    .maybeSingle();

  if (!job) return res.status(404).json({ message: "Job not found" });

  const applyMethod = getEffectiveMethod(job);

  // ─────────────── EXTERNAL WEBSITE (tracking only) ───────────────
  if (method === "external") {
    if (applyMethod !== "link") {
      return res.status(400).json({ message: "External tracking is only for company-website jobs." });
    }

    const { data: existing } = await supabase
      .from("applications").select("*")
      .eq("job_id", job_id).eq("applicant_id", applicantId).maybeSingle();

    if (existing) {
      // Only re-arm an unanswered external row. Never touch platform/email
      // applications or ones the user already confirmed.
      if (existing.method === "external" && existing.confirmed === false) {
        const { data: refreshed, error: refErr } = await supabase
          .from("applications")
          .update({ applied_at: new Date().toISOString() })
          .eq("id", existing.id)
          .select().single();
        if (refErr) return res.status(500).json({ message: refErr.message });
        return res.status(200).json({ data: refreshed });
      }
      return res.status(200).json({ data: existing });
    }

    const { data: row, error: extErr } = await supabase
      .from("applications")
      .insert({
        job_id,
        applicant_id: applicantId,
        method: "external",
        status: "applied",
        confirmed: false, // set by the server, never trusted from the client
        applied_at: new Date().toISOString(),
      })
      .select().single();
    if (extErr) return res.status(500).json({ message: extErr.message });

    return res.status(201).json({ data: row });
  }

  // ─────────────── INFORMAL JOBS (always one-click) ───────────────
  if (job.work_type === "informal") {
    if (job.status !== "approved") {
      return res.status(400).json({ message: "This job isn't open for applications." });
    }
    if (job.submitted_by_business_id === applicantId) {
      return res.status(400).json({ message: "You can't apply to your own job." });
    }

    // Already applied? Return it as is (don't reset accepted/rejected)
    const { data: existing } = await supabase
      .from("applications").select("*")
      .eq("job_id", job_id).eq("applicant_id", applicantId).maybeSingle();
    if (existing) return res.status(200).json({ data: existing });

    // Applications stop when the business takes the job down or its time ends
    if (job.taken_down_at) {
      return res.status(410).json({ message: "The business has stopped taking applications for this job." });
    }
    if (job.expires_at && new Date(job.expires_at) <= new Date()) {
      return res.status(410).json({ message: "This job is no longer open." });
    }

    if (await rejectIfProfileIncomplete(res, applicantId, "informal")) return;

    // ── Current location (captured in the Jobnix Direct popup) ──
    const locationLabel =
      typeof applicant_location === "string" ? applicant_location.trim().slice(0, 200) : "";

    // typeof check on purpose: Number(null) === 0 would save a fake location
    const hasCoords =
      typeof applicant_lat === "number" && typeof applicant_lng === "number" &&
      Number.isFinite(applicant_lat) && Number.isFinite(applicant_lng) &&
      Math.abs(applicant_lat) <= 90 && Math.abs(applicant_lng) <= 180;

    if (!locationLabel && !hasCoords) {
      return res.status(400).json({ message: "Please share your current location to apply." });
    }

    const { data: row, error: insErr } = await supabase
      .from("applications")
      .insert({
        job_id,
        applicant_id: applicantId,
        method: "platform",
        status: "applied",
        applicant_location: locationLabel || null,
        applicant_lat: hasCoords ? applicant_lat : null,
        applicant_lng: hasCoords ? applicant_lng : null,
      })
      .select().single();
    if (insErr) return res.status(500).json({ message: insErr.message });

    // Non-fatal: the application is already saved above, so a failure here
    // must not turn a successful apply into an error for the applicant.
    // counter + conversation + first message + notify the poster
    try {
      await supabase.rpc("increment_job_application", { p_job_id: job.id });

      const { conversationId, applicantName } = await findOrCreateConversation({
        businessId: job.submitted_by_business_id,
        applicantId,
        jobId: job.id,
      });

      const { error: msgErr } = await messagingAdminDB.from("messages").insert({
        conversation_id: conversationId,
        sender_id: applicantId,
        content:
          `${applicantName} applied for "${job.title}"` +
          (locationLabel ? ` — currently in ${locationLabel}.` : "."),
      });
      if (msgErr) throw msgErr;
      // last_message_at is bumped by the trg_bump_conversation_last_message
      // trigger in DB2 — make sure that trigger exists, otherwise update
      // conversations.last_message_at here yourself.

      await notificationService.notifyNewApplicant(
        job.submitted_by_business_id,
        job.title,
        applicantName
      );
    } catch (e) {
      console.error("Post-apply counter/chat/notify failed:", e.message);
    }

    return res.status(201).json({ data: row });
  }

  // ─────────────── FORMAL JOBS ───────────────
  if (applyMethod !== "platform") {
    return res.status(400).json({ message: "This job doesn't accept one-click applications." });
  }
  if (job.submitted_by_business_id === applicantId) {
    return res.status(400).json({ message: "You can't apply to your own job." });
  }

  // Already applied? Return it as is (don't reset accepted/rejected).
  // An unconfirmed external row isn't a real application, so it can be replaced.
  const { data: previous, error: prevErr } = await supabase
    .from("applications").select("*")
    .eq("job_id", job_id).eq("applicant_id", applicantId).maybeSingle();
  if (prevErr) return res.status(500).json({ message: prevErr.message });
  if (previous && !(previous.method === "external" && previous.confirmed === false)) {
    return res.status(200).json({ data: previous });
  }

  if (await rejectIfProfileIncomplete(res, applicantId, "formal")) return;

  const { data, error } = await supabase
    .from("applications")
    .upsert(
      {
        job_id,
        applicant_id: applicantId,
        method,
        status: "applied",
        email_sent_to: method === "email" ? email_sent_to : null,
        email_body: method === "email" ? email_body : null,
        applied_at: new Date().toISOString(),
      },
      { onConflict: "job_id,applicant_id" }
    )
    .select()
    .single();

  if (error) return res.status(500).json({ message: error.message });

  (async () => {
    try {
      const { data: job } = await supabase
        .from("jobs")
        .select("title, slug, companies(name)")
        .eq("id", job_id)
        .single();

      const { subject, html } = applicationConfirmationEmail({
        jobTitle: job?.title || "the job",
        companyName: job?.companies?.name || "",
        applicantName: req.user.user_metadata?.full_name || req.user.email?.split("@")[0],
        jobUrl: job?.slug ? `${process.env.PUBLIC_SITE_URL || "https://jobnix.ng"}/jobs/${job.slug}` : null,
      });

      await sendEmail({ to: req.user.email, subject, html });
    } catch (emailErr) {
      console.error("Application confirmation email failed:", emailErr.message);
    }
  })();

  return res.status(201).json({ data });
};

// =============================
// PATCH /applications/:id/confirm
// The user says "Yes, I applied" for an external application.
// Scoped to the signed-in user's own external applications only, and it
// changes nothing but the `confirmed` flag.
// =============================
export const confirmApplication = async (req, res) => {
  const applicantId = req.user.id;
  const { id } = req.params;
  const { confirmed } = req.body;

  if (typeof confirmed !== "boolean") {
    return res.status(400).json({ message: "confirmed must be true or false" });
  }

  const { data, error } = await supabase
    .from("applications")
    .update({ confirmed })
    .eq("id", id)
    .eq("applicant_id", applicantId)
    .eq("method", "external")
    .select()
    .maybeSingle();

  if (error) return res.status(500).json({ message: error.message });
  if (!data) return res.status(404).json({ message: "Application not found" });
  return res.json({ data });
};

// =============================
// GET /applications/job/:jobId
// The signed-in user's own application for one job — powers the
// "Applied" vs "Apply Now" state, and the tracking card.
// select("*") already includes tracking_code and confirmed.
// =============================
export const getApplicationForJob = async (req, res) => {
  const applicantId = req.user.id;
  const { jobId } = req.params;

  const { data, error } = await supabase
    .from("applications")
    .select("*")
    .eq("job_id", jobId)
    .eq("applicant_id", applicantId)
    .maybeSingle();

  if (error) return res.status(500).json({ message: error.message });
  if (!data) return res.status(404).json({ message: "Not applied yet" });
  return res.json({ data });
};

// =============================
// GET /applications/me
// All of the signed-in user's applications, with job details joined in —
// powers the "My Applications" page.
// Also pulls work_type (for the Corporate/Informal split), the job's company
// name + logo_url, and tracking_code, confirmed, the job's apply_link,
// and the employer emails detected on each application.
// =============================
export const getMyApplications = async (req, res) => {
  const applicantId = req.user.id;

  const JOB = `jobs (
        id, title, company_id, role_category, location, work_type, apply_link,
        companies ( name, logo_url )
      )`;
  const BASE = `id, method, status, applied_at, tracking_code, confirmed, ${JOB}`;

  // First try with the detected employer emails. If that relationship isn't
  // available yet (schema cache not reloaded, table missing...), fall back to
  // the plain list so the user's applications ALWAYS show up.
  let { data, error } = await supabase
    .from("applications")
    .select(`${BASE}, application_emails ( type, received_at )`)
    .eq("applicant_id", applicantId)
    .order("applied_at", { ascending: false });

  if (error) {
    console.error("getMyApplications (with emails) failed, retrying without:", error.message);
    ({ data, error } = await supabase
      .from("applications")
      .select(BASE)
      .eq("applicant_id", applicantId)
      .order("applied_at", { ascending: false }));
  }

  if (error) return res.status(500).json({ message: error.message });
  return res.json({ data });
};

// =============================
// ADMIN — GET /admin/applications
// Every application across every job. This is the dashboard list.
// Protected by adminCheck — no role check needed here.
// =============================
export const getAllApplicationsAdmin = async (req, res) => {
  const { data, error } = await supabase
    .from("applications")
    .select(`
      id, method, status, applied_at, email_sent_to,
      jobs ( id, title, company_id, recruiter_email, companies ( name ) ),
      profiles:applicant_id (
        id, email,
        user_profiles ( full_name, avatar_url, cv_url )
      )
    `)
    .order("applied_at", { ascending: false });

  if (error) return res.status(500).json({ message: error.message });
  return res.json({ data });
};

// =============================
// ADMIN — GET /admin/jobs/:jobId/applications
// Just the applicants for one job — same data the recruiter link shows,
// but from the admin's authenticated dashboard instead of a public token.
// Protected by adminCheck — no role check needed here.
// =============================
export const getApplicationsForJobAdmin = async (req, res) => {
  const { jobId } = req.params;

  const { data, error } = await supabase
    .from("applications")
    .select(`
      id, method, status, applied_at,
      profiles:applicant_id (
        id, email,
        user_profiles ( full_name, avatar_url, cv_url )
      )
    `)
    .eq("job_id", jobId)
    .order("applied_at", { ascending: false });

  if (error) return res.status(500).json({ message: error.message });
  return res.json({ data });
};

// =============================
// ADMIN — POST /admin/jobs/:jobId/recruiter-link
// Generates (or returns the existing) shareable token for a job, and hands
// back the full URL to copy/send to the employer.
// Protected by adminCheck — no role check needed here.
// =============================
// The admin dashboard can be hit from localhost during development or
// from the real jobnix.ng domain in production — the recruiter link should
// match whichever one the admin is actually using, not always the same
// hardcoded env var. Only known origins are allowed here (not just anything
// sent in the Origin header) so this can't be abused to point recruiters at
// an attacker-controlled domain.
const ALLOWED_LINK_ORIGINS = [
  "http://localhost:5173",
  "https://jobnix.ng",
  "https://www.jobnix.ng",
];

const resolveLinkOrigin = (req) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_LINK_ORIGINS.includes(origin)) return origin;
  return process.env.PUBLIC_SITE_URL || null;
};

export const getOrCreateRecruiterLink = async (req, res) => {
  const { jobId } = req.params;

  const linkOrigin = resolveLinkOrigin(req);
  if (!linkOrigin) {
    return res.status(500).json({ message: "Server misconfigured: no known site origin for building this link." });
  }

  const { data: job, error: fetchErr } = await supabase
    .from("jobs")
    .select("id, title, recruiter_view_token, recruiter_email, apply_method")
    .eq("id", jobId)
    .single();

  if (fetchErr) return res.status(404).json({ message: "Job not found" });

  // A recruiter link only makes sense for one-click jobs — that's the only
  // apply_method where applications live in our system for a recruiter to
  // view. Check apply_method explicitly rather than relying on recruiter_email
  // happening to be blank for other methods.
  if (job.apply_method !== "platform") {
    return res.status(400).json({ message: "Recruiter links are only available for one-click apply jobs." });
  }
  if (!job.recruiter_email) {
    return res.status(400).json({ message: "This job has no recruiter email on file — add one before generating a link." });
  }

  let token = job.recruiter_view_token;
  if (!token) {
    token = crypto.randomBytes(16).toString("hex"); // 32-char unguessable token
    const { error: updateErr } = await supabase
      .from("jobs")
      .update({ recruiter_view_token: token })
      .eq("id", jobId);
    if (updateErr) return res.status(500).json({ message: updateErr.message });
  }

  const url = `${linkOrigin}/recruiter-view/${token}`;

  // Auto-email the link to the recruiter every time the admin clicks
  // "Get recruiter link" — whether it's brand new or already existed, this
  // doubles as a "resend" so the admin doesn't have to copy/paste manually.
  try {
    const { subject, html } = recruiterLinkEmail({ jobTitle: job.title, url });
    await sendEmail({ to: job.recruiter_email, subject, html });
  } catch (emailErr) {
    // Token is already saved at this point — don't lose that — but tell the
    // admin the email itself failed so they can send the link manually.
    return res.status(502).json({
      message: `Link created, but the email to the recruiter failed to send: ${emailErr.message}`,
      data: { token, url },
    });
  }

  return res.json({ data: { token, url } });
};

// =============================
// PUBLIC — GET /recruiter-view/:token
// No auth, but only returns enough to confirm the link is valid — NOT the
// applicant list. That's unlocked separately via request-code/verify-code.
// =============================
export const getRecruiterView = async (req, res) => {
  const { token } = req.params;

  const { data: job, error } = await supabase
    .from("jobs")
    .select("id, title, location, job_type, apply_method, recruiter_email")
    .eq("recruiter_view_token", token)
    .maybeSingle();

  if (error) return res.status(500).json({ message: error.message });
  if (!job) return res.status(404).json({ message: "This link is invalid or has expired." });
  if (job.apply_method !== "platform") {
    return res.status(400).json({ message: "This link is no longer valid for this job." });
  }

  // Mask the email so the page can say "code sent to j***@company.com"
  // without fully exposing the address to anyone who just has the link.
  const masked = job.recruiter_email
    ? job.recruiter_email.replace(/^(.).*(@.*)$/, (_, first, domain) => `${first}***${domain}`)
    : null;

  return res.json({ data: { id: job.id, title: job.title, location: job.location, job_type: job.job_type, masked_email: masked } });
};

// =============================
// PUBLIC — POST /recruiter-view/:token/request-code
// Emails a 6-digit code to the job's recruiter_email. Rate-limit this route
// at the infra/middleware level — it's an easy target for spamming an inbox.
// =============================
export const requestRecruiterCode = async (req, res) => {
  const { token } = req.params;

  const { data: job, error } = await supabase
    .from("jobs")
    .select("id, title, apply_method, recruiter_email")
    .eq("recruiter_view_token", token)
    .maybeSingle();

  if (error) return res.status(500).json({ message: error.message });
  if (!job) return res.status(404).json({ message: "This link is invalid or has expired." });
  if (job.apply_method !== "platform") {
    return res.status(400).json({ message: "This link is no longer valid for this job." });
  }
  if (!job.recruiter_email) return res.status(400).json({ message: "No contact email on file for this job." });

  const code = String(crypto.randomInt(100000, 999999));
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString(); // 10 min

  const { error: insertErr } = await supabase
    .from("recruiter_access_codes")
    .insert({ job_id: job.id, code, expires_at: expiresAt });

  if (insertErr) return res.status(500).json({ message: insertErr.message });

  const { subject, html } = recruiterAccessCodeEmail({ jobTitle: job.title, code });
  await sendEmail({ to: job.recruiter_email, subject, html });

  return res.json({ message: "Code sent." });
};

// =============================
// PUBLIC — POST /recruiter-view/:token/verify-code
// Checks the code, marks it used (single-use), and — if valid — returns
// the applicant list plus a short-lived access token so the page can
// refresh the list later without asking for a new code every time.
// =============================
export const verifyRecruiterCode = async (req, res) => {
  const { token } = req.params;
  const { code } = req.body;
  if (!code) return res.status(400).json({ message: "Code is required" });

  const { data: job, error: jobErr } = await supabase
    .from("jobs")
    .select("id, title, location, job_type, apply_method")
    .eq("recruiter_view_token", token)
    .maybeSingle();

  if (jobErr) return res.status(500).json({ message: jobErr.message });
  if (!job) return res.status(404).json({ message: "This link is invalid or has expired." });
  if (job.apply_method !== "platform") {
    return res.status(400).json({ message: "This link is no longer valid for this job." });
  }

  const { data: codeRow, error: codeErr } = await supabase
    .from("recruiter_access_codes")
    .select("*")
    .eq("job_id", job.id)
    .eq("code", code)
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (codeErr) return res.status(500).json({ message: codeErr.message });
  if (!codeRow) return res.status(400).json({ message: "Invalid or expired code." });

  await supabase.from("recruiter_access_codes").update({ used_at: new Date().toISOString() }).eq("id", codeRow.id);

  const { data: applications, error: appsErr } = await supabase
    .from("applications")
    .select(`
      id, applied_at,
      profiles:applicant_id (
        user_profiles ( full_name, avatar_url, cv_url )
      )
    `)
    .eq("job_id", job.id)
    .order("applied_at", { ascending: false });

  if (appsErr) return res.status(500).json({ message: appsErr.message });

  // Short-lived (1hr) token scoped to this one job — lets the page reload
  // the list later via getRecruiterApplications without emailing a new code.
  const accessToken = jwt.sign({ job_id: job.id, token }, process.env.RECRUITER_JWT_SECRET, { expiresIn: "1h" });

  return res.json({ data: { job, applications, access_token: accessToken } });
};

// =============================
// PUBLIC — GET /recruiter-view/:token/applications
// Refresh the applicant list using the access_token from verify-code,
// instead of re-emailing a code every page load.
// =============================
export const getRecruiterApplications = async (req, res) => {
  const { token } = req.params;
  const authHeader = req.headers.authorization || "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!bearer) return res.status(401).json({ message: "Access token required" });

  let payload;
  try {
    payload = jwt.verify(bearer, process.env.RECRUITER_JWT_SECRET);
  } catch {
    return res.status(401).json({ message: "Access token expired — request a new code." });
  }
  if (payload.token !== token) return res.status(401).json({ message: "Token mismatch." });

  const { data: applications, error } = await supabase
    .from("applications")
    .select(`
      id, applied_at,
      profiles:applicant_id (
        user_profiles ( full_name, avatar_url, cv_url )
      )
    `)
    .eq("job_id", payload.job_id)
    .order("applied_at", { ascending: false });

  if (error) return res.status(500).json({ message: error.message });
  return res.json({ data: applications });
};

// =============================
// DELETE /applications/:id  — "No, I didn't apply"
// Only deletes the signed-in user's own unconfirmed external rows.
// =============================
export const discardExternalApplication = async (req, res) => {
  const { error, count } = await supabase
    .from("applications")
    .delete({ count: "exact" })
    .eq("id", req.params.id)
    .eq("applicant_id", req.user.id)
    .eq("method", "external")
    .eq("confirmed", false);

  if (error) return res.status(500).json({ message: error.message });
  if (!count) return res.status(404).json({ message: "Nothing to discard" });
  return res.json({ ok: true });
};