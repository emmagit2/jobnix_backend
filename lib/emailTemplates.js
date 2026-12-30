 // lib/emailTemplates.js
// Table layout and inline styles for email clients. About 70% white, with blue and orange curves.
const C = { blue: "#0d3468", orange: "#f26a21", accent: "#b8470a", text: "#0b1f3f", muted: "#4d5d78", box: "#f2f5fc", line: "#e3e9f5" };
const SITE_URL = "https://jobnix.ng";
const SUBMIT_EMAIL = "submit@jobnix.ng";
// Where the email images are hosted. Set EMAIL_ASSETS_URL to use another public host.
const ASSETS = process.env.EMAIL_ASSETS_URL || `${SITE_URL}/image`;
const LOGO_URL = process.env.EMAIL_LOGO_URL || `${SITE_URL}/image/RENAMEPNG.png`;

export const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const p = (html, style = "") => `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:${C.text};${style}">${html}</p>`;
export const small = (html) => p(html, `font-size:12.5px;color:${C.muted}`);
export const box = (html, style = "") =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px"><tr><td bgcolor="${C.box}" style="border-radius:10px;padding:16px 20px;${style}">${html}</td></tr></table>`;
export const button = (url, label) => url ? `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 16px"><tr>
<td align="center" bgcolor="${C.blue}" style="border-radius:6px"><a href="${esc(url)}" target="_blank" style="display:block;padding:13px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none">${label}</a></td>
</tr></table>` : "";

const codeBox = (code) =>
  box(`<span style="font:700 30px 'Courier New',monospace;letter-spacing:0.3em;color:${C.blue}">${esc(code)}</span>`, "text-align:center");

// Ticket-style card with a tear line
const ticket = ({ title, sub = "", left, right }) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.box}" style="margin:0 0 18px;border-radius:10px;text-align:left">
<tr><td colspan="2" style="padding:14px 20px 12px;border-bottom:2px dashed #b9c5de">
  <div style="font-size:17px;font-weight:800;color:${C.blue}">${esc(title)}</div>
  ${sub ? `<div style="font-size:13px;color:${C.muted}">${esc(sub)}</div>` : ""}
</td></tr>
<tr>
  <td style="padding:10px 20px 12px;font-size:12px;font-weight:700;color:${C.blue}">${left}</td>
  <td align="right" style="padding:10px 20px 12px;font-size:12px;font-weight:700;color:${C.accent}">${right}</td>
</tr></table>`;

// Numbered step circles. The first step is marked done, the second is current.
export const tracker = (steps) => {
  const look = [[C.orange, C.text], [C.blue, "#ffffff"], [C.line, C.blue]];
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr>
${steps.map((s, i) => {
    const [bg, fg] = look[Math.min(i, 2)];
    return `<td align="center" width="${Math.floor(100 / steps.length)}%" style="font-size:12px;font-weight:700;color:${C.text}">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" width="26" height="26" bgcolor="${bg}" style="border-radius:13px;font-size:12px;font-weight:700;color:${fg}">${i ? i + 1 : "✓"}</td></tr></table>
<div style="padding-top:7px">${s}</div></td>`;
  }).join("")}
</tr></table>`;
};

// Orange circles with white icons. The alt text shows if images are blocked.
const social = `<table role="presentation" align="center" cellpadding="0" cellspacing="0"><tr>
${[["facebook", "f", "https://facebook.com/jobnixafrica"], ["tiktok", "TT", "https://tiktok.com/@jobnixafrica"], ["x", "X", "https://x.com/jobnixafrica"]]
  .map(([name, alt, url]) => `<td style="padding:0 6px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" width="36" height="36" bgcolor="${C.orange}" style="border-radius:18px"><a href="${url}" target="_blank" style="text-decoration:none"><img src="${ASSETS}/icon-${name}.png" alt="${alt}" width="16" height="16" style="display:block;border:0;color:#ffffff;font-size:12px;font-weight:700"></a></td></tr></table></td>`)
  .join("")}
</tr></table>`;

const curve = (file) => `<tr><td style="font-size:0;line-height:0"><img src="${ASSETS}/${file}" alt="" width="560" style="display:block;width:100%;height:auto;border:0"></td></tr>`;

export const shell = ({ preheader, kicker = "", heading, intro = "", body, unsubscribeUrl, hiring = false }) => `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:#e9eef7;font-family:Helvetica,Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#e9eef7"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:560px;border-radius:10px;overflow:hidden">
${curve("email-top-v2.png")}
<tr><td align="center" style="padding:14px 28px 0"><img src="${LOGO_URL}" alt="Jobnix" width="90" style="display:block;width:90px;height:auto;border:0"></td></tr>
<tr><td align="center" style="padding:22px 32px 6px;text-align:center">
  ${kicker ? p(esc(kicker).toUpperCase(), `margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:1.5px;color:${C.accent}`) : ""}
  <h1 style="margin:0 0 10px;font-size:22px;line-height:1.3;color:${C.blue}">${esc(heading)}</h1>
  ${intro ? p(intro, `font-size:15px;color:${C.muted}`) : ""}
  ${body}
</td></tr>
${curve("email-foot-v2.png")}
<tr><td align="center" bgcolor="${C.blue}" style="padding:6px 32px 20px;text-align:center">
  ${hiring ? p(`Hiring? Email your job to <a href="mailto:${SUBMIT_EMAIL}" style="color:#ffffff;font-weight:700">${SUBMIT_EMAIL}</a>`, "color:#ffffff;font-size:13px") : ""}
  ${social}
  ${p(`@jobnixafrica · <a href="${SITE_URL}" style="color:#ffffff">jobnix.ng</a>${unsubscribeUrl ? ` · <a href="${esc(unsubscribeUrl)}" style="color:#ffffff">Unsubscribe</a>` : ""}`, "margin:12px 0 0;color:#ffffff;font-size:12px")}
</td></tr>
</table>
</td></tr></table>
</body>
</html>`;

export const recruiterLinkEmail = ({ jobTitle, url, unsubscribeUrl }) => ({
  subject: `Your applicants link for "${jobTitle}"`,
  html: shell({
    hiring: true,
    preheader: `View and track applicants for "${jobTitle}" on Jobnix.`,
    kicker: "Your applicants",
    heading: jobTitle,
    intro: "View and track everyone who has applied to this role.",
    body: button(url, "View applicants") +
      small("We’ll email you a one-time code before the list opens. The link doesn’t expire, but each code lasts 10 minutes.") +
      small(`Or copy this link: <a href="${esc(url)}" style="color:${C.blue};word-break:break-all">${esc(url)}</a>`),
    unsubscribeUrl,
  }),
});

export const recruiterAccessCodeEmail = ({ jobTitle, code, unsubscribeUrl }) => ({
  subject: `Your access code for "${jobTitle}" applicants`,
  html: shell({
    hiring: true,
    preheader: `Your access code is ${code}. It expires in 10 minutes.`,
    kicker: "Secure access",
    heading: "Your access code",
    intro: `To view applicants for <b>${esc(jobTitle)}</b>`,
    body: codeBox(code) + p("Enter it on the page you came from. It expires in <b>10 minutes</b>.") +
      small("Didn’t ask for this? Ignore this email."),
    unsubscribeUrl,
  }),
});

export const recruiterHubAccessCodeEmail = ({ code, unsubscribeUrl }) => ({
  subject: "Your Jobnix recruiter dashboard code",
  html: shell({
    hiring: true,
    preheader: `Your access code is ${code}. It expires in 10 minutes.`,
    kicker: "Secure access",
    heading: "Open your recruiter dashboard",
    body: codeBox(code) + p("Enter this code where you requested it. It expires in <b>10 minutes</b>.") +
      small("Didn’t ask for this? Ignore this email."),
    unsubscribeUrl,
  }),
});

// byEmail: true when the application was emailed to the employer
export const applicationConfirmationEmail = ({ jobTitle, companyName, applicantName, jobUrl, unsubscribeUrl, byEmail = false, messagesUrl }) => {
  const at = companyName ? ` at ${companyName}` : "";
  return {
    subject: `You applied to "${jobTitle}"${at} ✅`,
    html: shell({
      preheader: `Your application for "${jobTitle}" was ${byEmail ? "emailed to the employer" : "received"}.`,
      kicker: "Application sent",
      heading: byEmail ? "Your application was emailed" : "Your application was sent",
      intro: `Hi ${esc(applicantName || "there")}, your application is on its way.`,
      body: ticket({ title: jobTitle, sub: companyName, left: byEmail ? "BY EMAIL" : "JOBNIX DIRECT", right: "SENT ✓" }) +
        tracker(byEmail ? ["Emailed", "Employer replies"] : ["Sent", "Review", "Decision"]) +
        p(messagesUrl
          ? "Follow up with the employer in your Jobnix messages."
          : byEmail
          ? "Replies go straight to your email, so check your inbox and spam folder."
          : "The employer will contact you if you’re a good fit.") +
        (messagesUrl
          ? button(messagesUrl, "Check messages") + (jobUrl ? small(`<a href="${esc(jobUrl)}" style="color:${C.blue}">View job posting</a>`) : "")
          : button(jobUrl, "View job posting")),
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
      kicker: isPending ? "Request received" : "Welcome",
      heading,
      intro: isCorporate ? `Hi ${esc(name || "there")},` : "",
      body: box(steps.map((s, i) => p(`<b>${i + 1}.</b> ${esc(s)}`, "margin:4px 0")).join(""), "text-align:left") +
        button(ctaUrl, label) + small("Questions? Email us at " + SUBMIT_EMAIL + "."),
      unsubscribeUrl,
    }),
  };
};

export const candidateApplicationEmail = ({
  jobTitle, companyName, applicantName, applicantEmail, applicantPhone,
  headline, cvAttached, cvUrl, profileUrl, jobUrl, unsubscribeUrl,
  coverLetterText, coverLetterAttached, byEmail = false, informal = false, messagesUrl, postUrl,
}) => {
  const link = (href, text) => `<a href="${esc(href)}" style="color:${C.blue}">${text}</a>`;
  const cv = cvAttached
    ? `Attached to this email${cvUrl ? ` · ${link(cvUrl, "view online")}` : ""}`
    : cvUrl ? link(cvUrl, "View CV online") : "No CV uploaded";

  return {
    subject: `New candidate for "${jobTitle}" — ${applicantName}`,
    html: shell({
      preheader: `${applicantName} ${byEmail ? "saw your job on Jobnix and applied" : "applied for your job"}${!informal && cvAttached ? ", CV attached" : ""}.`,
      hiring: !informal,
      kicker: "New candidate",
      heading: jobTitle,
      intro: `Hi ${esc(companyName || "there")}, someone ${byEmail ? "saw your job on Jobnix and applied" : "just applied for your job"}.`,
      body: ticket({ title: applicantName, sub: headline, left: "JOBNIX", right: "NEW" }) +
        (informal ? "" : box(p(`Email: ${link(`mailto:${applicantEmail}`, esc(applicantEmail))}${applicantPhone ? `<br>Phone: ${esc(applicantPhone)}` : ""}${informal ? "" : `<br>CV: ${cv}`}`, "margin:0"), "text-align:left")) +
        (!informal && coverLetterText ? box(p("<b>Cover letter</b>") + p(esc(coverLetterText).replace(/\r?\n/g, "<br>"), "margin:0"), "text-align:left") : "") +
        (!informal && coverLetterAttached ? small("A cover letter file is also attached.") : "") +
        (!informal && !cvAttached && cvUrl ? button(cvUrl, "View CV") : "") +
        button(profileUrl, informal ? "View applicant" : "View profile") +
        (informal ? button(messagesUrl, "View messages") + button(postUrl, "View post") : "") +
        p(informal ? "<b>Interested?</b> Open your dashboard to view and message the applicant." : "<b>Interested?</b> Reply to this email to reach the candidate.") +
        (!informal && jobUrl ? small(link(jobUrl, "View your job listing")) : ""),
      unsubscribeUrl,
    }),
  };
};