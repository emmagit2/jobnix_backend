// lib/profileStatus.js (SERVER)
// Same rules as the frontend's src/lib/profileStatus.js. Change both together.

/* ── Trades (informal) ─────────────────────────────────────────── */

// A trade is finished when these 4 fields are filled
// Saved trades come from the client, so don't assume every value is text
const isFilledText = (v) => typeof v === "string" && v.trim() !== "";

export const isTradeComplete = (t) =>
  [t?.trade, t?.organisation, t?.location, t?.state].every(isFilledText);

// Any field filled at all (used to drop empty placeholder cards before saving)
export const hasTradeData = (t) =>
  !!(
    t?.trade || t?.organisation || t?.location || t?.state ||
    t?.yearsExperience || t?.serviceArea || t?.certificatePath
  );

/* ── Normalise whatever the API returns ────────────────────────── */
// Accepts camelCase or snake_case, and either a flat object or { personal, informalSkills }.
export const normalizeProfile = (profile) => {
  const p = profile || {};
  const personal = p.personal || p;
  return {
    firstName: (personal.firstName ?? personal.first_name ?? "").toString().trim(),
    lastName: (personal.lastName ?? personal.last_name ?? "").toString().trim(),
    phone: (personal.phone ?? "").toString().trim(),
    email: (personal.email ?? "").toString().trim(),
    // The profile page saves the CV as cv_url
    cvPath:
      p.cvPath || p.cv_path || p.cvUrl || p.cv_url ||
      personal.cvPath || personal.cv_path || personal.cvUrl || personal.cv_url || null,
    trades: [p.informalSkills, p.informal_skills, p.trades].find(Array.isArray) || [],
  };
};

/* ── What is missing? (empty array = ready) ────────────────────── */
// workType: "informal" | "formal"  (take it from job.work_type)
export const getMissingForJob = (workType, profile) => {
  const p = normalizeProfile(profile);
  const missing = [];

  if (workType === "informal") {
    // Tradespeople: name + phone + one finished trade. No CV.
    if (!(p.firstName && p.lastName)) missing.push("Your name");
    if (!p.phone) missing.push("Phone / WhatsApp number");
    if (!p.trades.some(isTradeComplete)) {
      missing.push("One finished trade (trade, business name, address, state)");
    }
  } else {
    // Formal: a CV is enough, OR a profile with name + phone
    const hasProfile = !!(p.firstName && p.lastName && p.phone);
    if (!p.cvPath && !hasProfile) missing.push("Upload your CV or create your profile");
  }

  return missing;
};

export const isProfileReady = (workType, profile) =>
  getMissingForJob(workType, profile).length === 0;