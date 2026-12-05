 // lib/recruiterHubQueries.js
//
// Shared between recruiterHub.controller.js (listHubJobs) and
// applications.controller.js (verifyRecruiterCode, which now needs to
// hand back this recruiter's FULL job list — not just the one job their
// token was for — so redirecting into the hub lands them somewhere
// already populated).

import { supabase } from "../config/supabase.js";

const normalizeEmail = (v) => String(v || "").trim().toLowerCase();

// Every 'platform' job whose recruiter_email matches, with applicant_count
// computed alongside. posted_at:created_date aliases the jobs table's
// timestamp column to the name the frontend expects.
export async function fetchJobsWithCounts(email) {
  const wanted = normalizeEmail(email);
  if (!wanted) return [];

  // "%" "_" "\" are escaped so ilike treats them as ordinary characters.
  // The surrounding % also finds saved emails with stray spaces.
  const pattern = `%${wanted.replace(/[\\%_]/g, "\\$&")}%`;

  const { data: rows, error } = await supabase
    .from("jobs")
    .select("id, title, location, job_type, recruiter_email, posted_at:created_date")
    .ilike("recruiter_email", pattern)
    .eq("apply_method", "platform")
    .order("created_date", { ascending: false });
  if (error) throw error;

  // The database search is only a first pass: keep exact email matches
  const jobs = (rows || [])
    .filter((j) => normalizeEmail(j.recruiter_email) === wanted)
    .map(({ recruiter_email, ...job }) => job);
  if (!jobs.length) return [];

  const { data: apps, error: countErr } = await supabase
    .from("applications")
    .select("job_id")
    .in("job_id", jobs.map((j) => j.id));
  if (countErr) throw countErr;

  const countByJob = apps.reduce((acc, a) => {
    acc[a.job_id] = (acc[a.job_id] || 0) + 1;
    return acc;
  }, {});

  return jobs.map((j) => ({ ...j, applicant_count: countByJob[j.id] || 0 }));
}