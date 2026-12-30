 // lib/emailTemplates.js
// Table layout and inline styles for email clients. Blue top, orange curves, white body.
const C = { blue: "#0d3468", orange: "#f26a21", text: "#0b1f3f", muted: "#5b6b85", box: "#f3f6fb", line: "#d5deed" };
const SITE_URL = "https://jobnix.ng";
const SUBMIT_EMAIL = "submit@jobnix.ng";
const LOGO_URL = process.env.EMAIL_LOGO_URL || `${SITE_URL}/image/RENAMEPNG.png`;
const CURVE_TOP = `${SITE_URL}/image/email-curve-top.png`;
const CURVE_BOTTOM = `${SITE_URL}/image/email-curve-bottom.png`;

const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const p = (html, style = "") => `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:${C.text};${style}">${html}</p>`;
const small = (html) => p(html, `font-size:12.5px;color:${C.muted}`);
const box = (html, style = "") =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr><td bgcolor="${C.box}" style="border-radius:10px;padding:16px 20px;${style}">${html}</td></tr></table>`;
const button = (url, label) => url ? `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 18px"><tr>
<td align="center" bgcolor="${C.blue}" style="border-radius:8px"><a href="${esc(url)}" target="_blank" style="display:block;padding:14px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none">${label}</a></td>
</tr></table>` : "";
const codeBox = (code) =>
  box(`<span style="font:700 34px 'Courier New',monospace;letter-spacing:0.25em;color:${C.blue}">${esc(code)}</span>`, "text-align:center");
const tracker = (steps) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr>
${steps.map((s, i) => `<td width="${Math.floor(100 / steps.length)}%" style="border-top:4px solid ${i ? C.line : C.orange};padding-top:8px;font-size:12px;font-weight:700;color:${C.text}">${s}</td>`).join("")}
</tr></table>`;

const social = [["Facebook", "facebook.com"], ["Instagram", "instagram.com"], ["X", "x.com"]]
  .map(([name, domain]) => `<a href="https://${domain}/jobnixafrica" target="_blank" style="display:inline-block;margin:0 3px 8px;padding:6px 12px;border:1px solid ${C.line};border-radius:6px;font-size:12px;font-weight:700;color:${C.blue};text-decoration:none">${name}</a>`)
  .join("");

const curve = (src) => `<tr><td style="font-size:0;line-height:0"><img src="${src}" alt="" width="560" style="display:block;width:100%;height:auto;border:0"></td></tr>`;

const shell = ({ preheader, heading, intro = "", body, unsubscribeUrl }) => `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:#e9edf3;font-family:Helvetica,Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#e9edf3"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:560px;border-radius:12px;overflow:hidden">
<tr><td bgcolor="${C.blue}" style="padding:24px 28px 8px">
  <span style="display:inline-block;background:#ffffff;border-radius:8px;padding:10px 14px;margin-bottom:22px"><img src="${LOGO_URL}" alt="Jobnix" width="120" style="display:block;height:auto;border:0"></span>
  <h1 style="margin:0 0 8px;font-size:24px;line-height:1.3;color:#ffffff">${esc(heading)}</h1>
  ${intro ? p(intro, "color:#ffffff;margin:0") : ""}
</td></tr>
${curve(CURVE_TOP)}
<tr><td style="padding:12px 28px 0">${body}</td></tr>
<tr><td align="center" style="padding:18px 28px 0;border-top:1px solid ${C.line}">
  ${small(`Hiring? Email your job to <a href="mailto:${SUBMIT_EMAIL}" style="color:${C.blue}">${SUBMIT_EMAIL}</a> and we’ll post it for free.`)}
  <div>${social}</div>
  ${small(`@jobnixafrica · <a href="${SITE_URL}" style="color:${C.muted}">jobnix.ng</a>${unsubscribeUrl ? ` · <a href="${esc(unsubscribeUrl)}" style="color:${C.muted}">Unsubscribe</a>` : ""}`)}
</td></tr>
${curve(CURVE_BOTTOM)}
</table>
</td></tr></table>
</body>
</html>`;

export const recruiterLinkEmail = ({ jobTitle, url, unsubscribeUrl }) => ({
  subject: `Your applicants link for "${jobTitle}"`,
  html: shell({
    preheader: `View and track applicants for "${jobTitle}" on Jobnix.`,
    heading: jobTitle,
    intro: "Your applicants are one click away.",
    body: box("View and track everyone who has applied to this role.") +
      button(url, "View applicants") +
      small("We’ll email you a one-time code before the list opens. The link doesn’t expire, but each code lasts 10 minutes.") +
      small(`Or copy this link: <a href="${esc(url)}" style="color:${C.blue};word-break:break-all">${esc(url)}</a>`),
    unsubscribeUrl,
  }),
});

export const recruiterAccessCodeEmail = ({ jobTitle, code, unsubscribeUrl }) => ({
  subject: `Your access code for "${jobTitle}" applicants`,
  html: shell({
    preheader: `Your access code is ${code}. It expires in 10 minutes.`,
    heading: "Your access code",
    intro: `To view applicants for ${esc(jobTitle)}`,
    body: codeBox(code) + p("Enter it on the page you came from. It expires in <b>10 minutes</b>.") +
      small("Didn’t ask for this? Ignore this email."),
    unsubscribeUrl,
  }),
});

export const recruiterHubAccessCodeEmail = ({ code, unsubscribeUrl }) => ({
  subject: "Your Jobnix recruiter dashboard code",
  html: shell({
    preheader: `Your access code is ${code}. It expires in 10 minutes.`,
    heading: "Open your recruiter dashboard",
    body: codeBox(code) + p("Enter this code where you requested it. It expires in <b>10 minutes</b>.") +
      small("Didn’t ask for this? Ignore this email."),
    unsubscribeUrl,
  }),
});

// byEmail: true when the application was emailed to the employer
export const applicationConfirmationEmail = ({ jobTitle, companyName, applicantName, jobUrl, unsubscribeUrl, byEmail = false }) => {
  const at = companyName ? ` at ${companyName}` : "";
  return {
    subject: `You applied to "${jobTitle}"${at} ✅`,
    html: shell({
      preheader: `Your application for "${jobTitle}" was ${byEmail ? "emailed to the employer" : "received"}.`,
      heading: byEmail ? "Your application was emailed" : "Application sent ✓",
      intro: `Hi ${esc(applicantName || "there")}, you applied for <b>${esc(jobTitle)}</b>${esc(at)}.`,
      body: tracker(byEmail ? ["Emailed", "Employer replies"] : ["Sent", "Review", "Decision"]) +
        p(byEmail
          ? "Replies go straight to your email, so check your inbox and spam folder."
          : "The employer will reach out directly if you’re a good fit.") +
        button(jobUrl, "View job posting") + small("Good luck. We’re rooting for you."),
      unsubscribeUrl,
    }),
  };
};

export const onboardingEmail = ({ accountType, name, orgName, status, ctaUrl, unsubscribeUrl }) => {
  const isEmployer = accountType === "business";
  const isCorporate = accountType === "corporate";
  const isPending = isCorporate && status === "pending";

  let heading, steps, label, subject;
  if (isCorporate) {
    heading = isPending ? `Your request to join ${orgName} is in` : `Welcome to ${orgName} on Jobnix`;
    subject = isPending ? `Your request to join ${orgName}` : heading;
    steps = isPending
      ? ["We’ve told an admin you’re waiting.", "You’ll get access once they approve you."]
      : ["Your workspace is ready.", "Review candidates with your team."];
    label = isPending ? "View request status" : "Go to workspace";
  } else {
    heading = `Welcome, ${name || "there"}. Let’s find your next ${isEmployer ? "hire" : "role"}`;
    subject = `Welcome to Jobnix, let’s find your next ${isEmployer ? "hire" : "role"}`;
    steps = isEmployer
      ? ["Post your first job.", "Review applicants.", "Message candidates."]
      : ["Complete your profile.", "Browse open roles.", "Apply."];
    label = isEmployer ? "Post your first job" : "Browse jobs";
  }

  return {
    subject,
    html: shell({
      preheader: isPending ? `Your request to join ${orgName} is pending approval.` : "Your Jobnix account is ready.",
      heading,
      intro: isCorporate ? `Hi ${esc(name || "there")},` : "",
      body: box(steps.map((s, i) => p(`<b>${i + 1}.</b> ${s}`, "margin:4px 0")).join("")) +
        button(ctaUrl, label) + small("Questions? Email us at " + SUBMIT_EMAIL + "."),
      unsubscribeUrl,
    }),
  };
};

export const candidateApplicationEmail = ({
  jobTitle, companyName, applicantName, applicantEmail, applicantPhone,
  headline, cvAttached, cvUrl, profileUrl, jobUrl, unsubscribeUrl,
  coverLetterText, coverLetterAttached,
}) => {
  const link = (href, text) => `<a href="${esc(href)}" style="color:${C.blue}">${text}</a>`;
  const cv = cvAttached
    ? `Attached to this email${cvUrl ? ` · ${link(cvUrl, "view online")}` : ""}`
    : cvUrl ? link(cvUrl, "View CV online") : "No CV uploaded, see profile";

  const card = p(`<b style="font-size:20px">${esc(applicantName)}</b>${headline ? `<br>${esc(headline)}` : ""}`) +
    p(`Email: ${link(`mailto:${applicantEmail}`, esc(applicantEmail))}${applicantPhone ? `<br>Phone: ${esc(applicantPhone)}` : ""}<br>CV: ${cv}`, "margin:0");

  return {
    subject: `New candidate for "${jobTitle}" — ${applicantName}`,
    html: shell({
      preheader: `${applicantName} saw your job on Jobnix and applied${cvAttached ? ", CV attached" : ""}.`,
      heading: jobTitle,
      intro: `Hi ${esc(companyName || "there")}, ${esc(applicantName)} saw your job on Jobnix and applied.`,
      body: box(card) +
        (coverLetterText ? box(p("<b>Cover letter</b>") + p(esc(coverLetterText).replace(/\r?\n/g, "<br>"), "margin:0")) : "") +
        (coverLetterAttached ? small("A cover letter file is also attached.") : "") +
        (!cvAttached && cvUrl ? button(cvUrl, "View CV") : button(profileUrl, "View full profile")) +
        p("<b>Interested?</b> Reply to this email to reach the candidate.") +
        (jobUrl ? small(`Job listing: ${link(jobUrl, esc(jobUrl))}`) : "") +
        box(p(`<b>Your vacancy was seen on Jobnix.</b><br>Sign up free to post jobs and manage applicants in one place. ${link(SITE_URL, "Join Jobnix")}`, "margin:0")),
      unsubscribeUrl,
    }),
  };
};