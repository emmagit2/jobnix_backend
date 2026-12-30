import crypto from "crypto";
import { supabase } from "../config/supabase.js";
import { sendEmail } from "./email.js";
import { applicationConfirmationEmail, candidateApplicationEmail } from "./emailTemplates.js";

const SITE = process.env.PUBLIC_SITE_URL || "https://jobnix.ng";
// Optional: full link to the business's Applicants page
const APPLICANTS_URL = process.env.EMPLOYER_APPLICANTS_URL || null;

const getPerson = async (id) => {
  if (!id) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("email, user_profiles ( full_name, cv_url )")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const up = Array.isArray(data.user_profiles) ? data.user_profiles[0] : data.user_profiles;
  return { email: data.email, name: up?.full_name, cvUrl: up?.cv_url };
};

const getRecruiterViewUrl = async (job, jobId) => {
  if (!job.recruiter_email || job.apply_method !== "platform") return null;
  let token = job.recruiter_view_token;
  if (!token) {
    token = crypto.randomBytes(16).toString("hex");
    const { error } = await supabase.from("jobs").update({ recruiter_view_token: token }).eq("id", jobId);
    if (error) return null;
  }
  return `${SITE}/recruiter-view/${token}`;
};

export async function sendApplicationEmails({ jobId, applicantId, businessId, coverLetterText }) {
  try {
    const { data: job, error } = await supabase
      .from("jobs")
      .select("title, slug, recruiter_email, recruiter_view_token, apply_method, submitted_by_business_id, companies(name)")
      .eq("id", jobId)
      .single();
    if (error) throw error;

    const ownerId = businessId || job.submitted_by_business_id;
    const [applicant, owner] = await Promise.all([getPerson(applicantId), getPerson(ownerId)]);
    if (!applicant?.email) throw new Error("Applicant has no email");

    let companyName = job.companies?.name || "";
    if (!companyName && ownerId) {
      const { data: biz } = await supabase
        .from("business_profiles").select("business_name").eq("id", ownerId).maybeSingle();
      companyName = biz?.business_name || "";
    }

    const applicantName = applicant.name || applicant.email.split("@")[0];
    const jobUrl = job.slug ? `${SITE}/jobs/${job.slug}` : null;

    // To the candidate
    const sends = [
      sendEmail({
        to: applicant.email,
        ...applicationConfirmationEmail({ jobTitle: job.title, companyName, applicantName, jobUrl }),
      }),
    ];

    // To the recruiter or business
    const employerEmail = job.recruiter_email || owner?.email;
    if (employerEmail) {
      const profileUrl = job.recruiter_email ? await getRecruiterViewUrl(job, jobId) : APPLICANTS_URL;
      sends.push(sendEmail({
        to: employerEmail,
        replyTo: applicant.email,
        ...candidateApplicationEmail({
          jobTitle: job.title,
          companyName,
          applicantName,
          applicantEmail: applicant.email,
          cvUrl: applicant.cvUrl?.startsWith("http") ? applicant.cvUrl : null,
          profileUrl,
          jobUrl,
          coverLetterText,
        }),
      }));
    } else {
      console.error("No employer email for job", jobId);
    }

    const results = await Promise.allSettled(sends);
    results
      .filter((r) => r.status === "rejected")
      .forEach((r) => console.error("Application email failed:", r.reason?.message));
  } catch (e) {
    console.error("Application emails failed:", e.message);
  }
}