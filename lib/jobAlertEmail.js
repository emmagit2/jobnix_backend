 // lib/jobAlertEmail.js
//
// Builds the subject, HTML and plain-text body for a job alert email.
// Returns { subject, html, text, headers }.
//
// Check JOB_URL: it must match how your site opens one job.
import { shell, p, button, esc } from "./emailTemplates.js";
import { card } from "./emailCards.js";

const SITE_URL = process.env.SITE_URL || "https://jobnix.ng";
const JOB_URL = (job) => `${SITE_URL}/jobs/${job.slug || job.id}`;
const SETTINGS_URL = `${SITE_URL}/settings`;

const money = (n, cur) =>
  new Intl.NumberFormat("en-NG", { maximumFractionDigits: 0 }).format(Number(n)) +
  (cur && cur !== "NGN" ? ` ${cur}` : "");

function payLine(job) {
  const cur = job.salary_currency || "NGN";
  const symbol = cur === "NGN" ? "₦" : "";
  if (job.salary_min && job.salary_max)
    return `${symbol}${money(job.salary_min, cur)} – ${symbol}${money(job.salary_max, cur)}`;
  if (job.salary_min) return `From ${symbol}${money(job.salary_min, cur)}`;
  if (job.pay_amount) {
    // pay_amount can be typed text such as "15k - 20k" or "₦15,000"
    const raw = String(job.pay_amount);
    const amount = Number.isFinite(Number(raw)) ? `${symbol}${money(raw, cur)}` : raw;
    return `${amount}${job.pay_type ? ` (${job.pay_type})` : ""}`;
  }
  return "";
}

const fmtDate = (d) =>
  new Date(d).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });

const jobCard = ({ job, reasons }) =>
  card({
    title: job.title,
    href: JOB_URL(job),
    sub: [job.location, job.job_type, payLine(job)].filter(Boolean).join(" · "),
    note: (reasons || []).filter(Boolean).join(" · "),
    left: job.deadline ? `Apply by ${esc(fmtDate(job.deadline))}` : "JOBNIX",
    right: `${job.is_urgent ? "URGENT · " : ""}<a href="${esc(JOB_URL(job))}" style="color:#b8470a">View job</a>`,
  });

export function buildJobAlertEmail(user, matches, { urgent = false, totalMatches = matches.length } = {}) {
  const name = user.first_name || (user.full_name || "").split(" ")[0] || "there";
  const count = matches.length;
  const more = Math.max(0, totalMatches - count);
  const moreLine = `+ ${more} more matching ${more === 1 ? "job" : "jobs"}`;

  const subject = urgent
    ? count === 1 ? `Urgent job: ${matches[0].job.title}` : `${count} urgent jobs near you`
    : count === 1 ? `New job for you: ${matches[0].job.title}` : `${count} new jobs for you`;

  const intro = urgent
    ? "These urgent jobs just came up in your chosen places:"
    : "Here are new jobs that match your settings:";

  const html = shell({
    preheader: intro,
    kicker: urgent ? "Urgent jobs" : "Job alert",
    heading: `Hi ${name},`,
    intro,
    body: matches.map(jobCard).join("") +
      (more > 0 ? p(`${moreLine} on Jobnix.`, "color:#4d5d78;font-size:13px") : "") +
      button(`${SITE_URL}/jobs`, "See all jobs") +
      p(`You get this because job alerts are on for your account. <a href="${SETTINGS_URL}" style="color:#0d3468">Change or turn off alerts</a>.`, "color:#4d5d78;font-size:12px"),
    unsubscribeUrl: SETTINGS_URL,
  });

  const textRows = matches
    .map(({ job }) => {
      const meta = [job.location, job.job_type, payLine(job)].filter(Boolean).join(" · ");
      return `- ${job.title}${meta ? ` (${meta})` : ""}\n  ${JOB_URL(job)}`;
    })
    .join("\n\n");

  const text =
    `Hi ${name},\n\n${intro}\n\n${textRows}\n` +
    (more > 0 ? `\n${moreLine}: ${SITE_URL}/jobs\n` : "") +
    `\nChange or turn off alerts: ${SETTINGS_URL}\n`;

  return { subject, html, text, headers: { "List-Unsubscribe": `<${SETTINGS_URL}>` } };
}