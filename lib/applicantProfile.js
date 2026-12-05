// lib/applicantProfile.js (SERVER)
import { supabase } from "../config/supabase.js"; // service-role client
import { getMissingForJob } from "./profileStatus.js";

// Returns what's missing for this user. An empty list means they can apply.
export const getMissingForApplicant = async (userId, workType) => {
  const [profileResult, skillsResult] = await Promise.all([
    supabase
      .from("user_profiles")
      .select("first_name, last_name, phone, cv_url")
      .eq("id", userId)
      .maybeSingle(),
    supabase.from("user_skills").select("trade").eq("user_id", userId).maybeSingle(),
  ]);

  // A database error must not count as "ready" or as "incomplete"
  const error = profileResult.error || skillsResult.error;
  if (error) throw new Error(error.message);

  return getMissingForJob(workType, {
    ...(profileResult.data || {}),
    informalSkills: skillsResult.data?.trade || [],
  });
};