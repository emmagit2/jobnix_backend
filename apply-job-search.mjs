 // Adds job search to the business chat.
// Run from your backend folder:
//   node apply-job-search.mjs controllers/webAIChat.controller.js
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";

const file = process.argv[2] || "controllers/webAIChat.controller.js";
const raw = readFileSync(file, "utf8");
const windows = raw.includes("\r\n");
let code = raw.replace(/\r\n/g, "\n");

if (code.includes("search_jobs")) {
  console.log("This file already has some job search changes. Nothing was changed.");
  process.exit(1);
}

// Replaces text that must appear exactly once.
const change = (find, replacement) => {
  if (code.split(find).length !== 2) {
    console.log("Could not find this line exactly once. Nothing was changed:\n" + find);
    process.exit(1);
  }
  code = code.replace(find, () => replacement);
};
const after = (find, lines) => change(find, [find, ...lines].join("\n"));

// 1. Import
after('import { searchWorkersNearby } from "../services/workerGeoSearch.js";', [
  'import { searchJobs } from "./publicAIChat.controller.js";',
]);

// 2. Tool
after("\n  PREPARE_JOB_TOOL,", [
  '  tool("search_jobs", "Find open jobs for someone who wants to WORK, not hire.",',
  '    { trade: str, state: str, work_type: { type: "string", enum: ["formal", "informal"] } },',
  '    ["trade", "work_type"]),',
]);

// 3. Handler
change("  async list_my_jobs({ businessId }) {", [
  "  async search_jobs({ out }, args) {",
  "    const found = await searchJobs(args);",
  "    out.switch_account = true;",
  "    out.jobs = found.jobs;",
  "    return { jobs: found.jobs.map(({ id, ...job }) => job), note: found.note };",
  "  },",
  "",
  "  async list_my_jobs({ businessId }) {",
].join("\n"));

// 4. Instructions
after("- Ask one short question when something important is missing.", [
  '- "I want a brand marketer job" or "I want to work as..." means they want WORK, not to hire. This is allowed. Call search_jobs and list each job\'s title and location. Then say: to apply, tap "Switch to job seeker" to log in or create a job seeker account.',
  '- When HIRING a cook, ask "Do you need a professional cook?" first. For a driver or security guard, ask "Is this formal or informal work?" unless they already said.',
  "- When HIRING for formal work (professional cook, accountant, marketer, manager and other office jobs), do not search workers or prepare a job. Ask them to email support@jobnix.ng from their company email with the job title and description.",
]);
change("other than the hiring tasks described here", "other than the hiring and job search tasks described here");

// 5. No forced worker search for these words
change("(post|job|applicants?|message)", "(post|job|work|cook|driver|security|applicants?|message)");

copyFileSync(file, file + ".backup");
writeFileSync(file, windows ? code.replace(/\n/g, "\r\n") : code);
console.log("Done. All five changes are in " + file + " (old copy: " + file + ".backup)");