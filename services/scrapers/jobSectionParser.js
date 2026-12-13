 // Reads the full text and labelled sections of a HotNigerianJobs post, without AI.

const BLOCKS =
  "p, div, li, ul, ol, h1, h2, h3, h4, h5, h6, tr, table, section, article, blockquote";

// Where the job post itself sits. The first one with real text wins.
const CONTENT_SELECTORS = [
  ".mycase4",
  "#jobdesc",
  ".jobdesc",
  ".job-description",
  ".job-details",
  "#job-details",
  "article",
  ".entry-content",
  ".post-content",
  "main",
];

// Page parts that are never part of the job
const NOISE =
  "script, style, noscript, iframe, ins, nav, header, footer, aside, form, .sidebar, #sidebar, .widget, .advert, .ads";

const RESPONSIBILITIES =
  /^(?:(?:key|main|core|primary|major|job|your)\s+)?(?:(?:duties|roles?|tasks)\s*(?:and|&|\/)\s*)?(?:responsibilities|duties|tasks|what you(?:'|’)ll do|the role|key result areas?)$/i;

const REQUIREMENTS =
  /^(?:(?:job|key|minimum|required|educational|academic)\s+)?(?:requirements?|qualifications?|skills|competencies|experience|person specifications?|who you are|what we(?:'|’)re looking for)(?:\s*(?:and|&|\/|,)\s*(?:requirements?|qualifications?|experience|skills|competencies))*$/i;

// "Job Description" is usually followed by the duties, so it is kept, not dropped
const OVERVIEW =
  /^(?:job (?:description|summary|purpose|overview|brief)|summary|overview|about the (?:role|job|position)|role (?:summary|purpose|overview|description))$/i;

// A line starting with one of these ends the current section
const STOP =
  /^(?:engagement arrangement|compensation|remuneration|benefits|what we offer|perks|application (?:closing date|deadline)|closing date|deadline|how to apply|method of application|interested and qualified|click here to apply|note\b)/i;

// Ad words the site glues onto lines, like "Recruitment: FindRecruiters"
const AD_WORDS =
  /\s*\b(?:GetHealth Tips|BookCare Services|JobPosting Service|FindRecruiters|TrainManagers)\b\s*/gi;

const LABELS = {
  company: /^(?:company|employer|organi[sz]ation)\s*:\s*(.+)$/i,
  location: /^(?:job )?location\s*:\s*(.+)$/i,
  employment_type: /^(?:employment|job|contract) type\s*:\s*(.+)$/i,
  salary: /^(?:salary|pay)\s*:\s*(.+)$/i,
};

export function findContentRoot($) {
  for (const selector of CONTENT_SELECTORS) {
    const element = $(selector).first();
    const length = element.text().replace(/\s+/g, " ").trim().length;

    if (element.length && length > 300) return element;
  }

  return $("body");
}

// The post as clean lines, keeping its line breaks and bullets
export function toLines($, root = findContentRoot($)) {
  const copy = root.clone();

  copy.find(NOISE).remove();
  copy.find("br").replaceWith("\n");
  copy.find(BLOCKS).each((_, element) => {
    $(element).prepend("\n").append("\n");
  });

  return copy
    .text()
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function sectionFor(heading) {
  if (RESPONSIBILITIES.test(heading)) return "responsibilities";
  if (REQUIREMENTS.test(heading)) {
    return /qualification/i.test(heading) ? "qualifications" : "requirements";
  }
  if (OVERVIEW.test(heading)) return "overview";
  return null;
}

export function parseJobSections($, lines = toLines($)) {
  const sections = { responsibilities: [], requirements: [], qualifications: [], overview: [] };
  const fields = { company: null, location: null, employment_type: null, salary: null };
  let current = null;

  const add = (text) => {
    // Remove bullets and "1." numbering, but keep "3–5 years"
    const item = text
      .replace(/^(?:[•●▪·*]\s*|[-–]\s+|\d{1,2}[.)]\s+)/, "")
      .replace(AD_WORDS, "")
      .trim();

    if (item && !sections[current].includes(item)) sections[current].push(item);
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(AD_WORDS, " ").trim();
    if (!line) continue;

    // A new position on the same page: stop adding to the last one
    if (/^job title\s*:/i.test(line)) {
      current = null;
      continue;
    }

    let isLabel = false;

    for (const [key, pattern] of Object.entries(LABELS)) {
      const match = line.match(pattern);

      if (match) {
        isLabel = true;
        if (!fields[key] && match[1].length < 150) fields[key] = match[1].trim();
      }
    }

    if (isLabel) continue;

    // Handles "Requirements" on its own line and "Requirements: B.Sc in ..." on one line
    const colon = line.match(/^([^:]{2,60}):\s*(.*)$/);
    const heading = (colon ? colon[1] : line).trim();
    const rest = colon ? colon[2].trim() : "";
    const section = sectionFor(heading);

    // "Overview:" under "Key Responsibilities" is a sub-heading, not a new section
    if (section === "overview" && current && current !== "overview" && !rest) continue;

    if (section) {
      const sameSection = current === section;
      current = section;
      if (rest) add(sameSection ? line : rest);
      continue;
    }

    if (STOP.test(line)) {
      current = null;
      continue;
    }

    // Skip short sub-headings like "Human Capital:" or "Generic:"
    if (current && /:$/.test(line) && line.length <= 60) continue;

    if (current) add(line);
  }

  // Many posts list the duties straight under "Job Description"
  if (!sections.responsibilities.length && sections.overview.length > 1) {
    sections.responsibilities = sections.overview;
  }

  return {
    ...fields,
    responsibilities: sections.responsibilities.join("\n"),
    requirements: sections.requirements.join("\n"),
    qualifications: sections.qualifications.join("\n"),
  };
}