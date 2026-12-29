 // lib/notificationEmail.js
// Table layout and inline styles for email clients.
// isMessage: true hides the content (subject, preview and body) behind placeholder bars.
const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Placeholder bar as a table cell, which Outlook renders more reliably than an empty div
const bar = (width, padding) => `
  <tr><td style="padding:${padding}">
    <table role="presentation" width="${width}" cellpadding="0" cellspacing="0" border="0">
      <tr><td height="10" bgcolor="#C7D6EF" style="height:10px;line-height:10px;font-size:0;border-radius:5px">&nbsp;</td></tr>
    </table>
  </td></tr>`;

const hiddenMessage = `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#EEF3FB" style="border-radius:14px" aria-hidden="true">
    ${bar("85%", "22px 22px 6px")}
    ${bar("100%", "6px 22px")}
    ${bar("55%", "6px 22px 22px")}
  </table>
  <p style="margin:24px 0;font-size:15px;line-height:24px;color:#4a4a5e">Your message is kept private. Sign in to read it and reply.</p>`;

export const notificationEmail = ({ title, body = "", url, firstName, isMessage = false }) => {
  const heading = isMessage
    ? (firstName ? `${firstName}, a message is waiting for you` : "A message is waiting for you")
    : title;
  const subject = isMessage ? "A message is waiting for you on Jobnix" : `Jobnix: ${title}`;
  const preheader = isMessage ? "Open your inbox to read it." : body;
  const buttonLabel = isMessage ? "Open my messages" : "View on Jobnix";

  const content = isMessage
    ? hiddenMessage
    : `<p style="margin:0 0 24px;font-size:15px;line-height:24px;color:#4a4a5e">${esc(body).replace(/\r?\n/g, "<br>")}</p>`;

  const text = [heading, isMessage ? "Your message is kept private. Sign in to read it and reply." : body, `${buttonLabel}: ${url}`].join("\n\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:#0E4FA3;font-family:'Trebuchet MS',Arial,sans-serif">
  <div style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0E4FA3">
    <tr><td align="center" style="padding:40px 16px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px">
        <tr><td align="center" style="padding-bottom:28px;color:#ffffff">
          <p style="margin:0 0 24px;font-size:16px;font-weight:bold">Jobnix</p>
          <h1 style="margin:0;font-size:32px;line-height:40px;color:#ffffff">${esc(heading)}</h1>
        </td></tr>

        <tr><td bgcolor="#ffffff" align="center" style="border-radius:20px;padding:32px 28px">
          ${content}
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr><td align="center" bgcolor="#1A1A2E" style="border-radius:999px">
              <a href="${esc(url)}" target="_blank" style="display:block;padding:16px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none">${buttonLabel}</a>
            </td></tr>
          </table>
        </td></tr>

        <tr><td align="center" style="padding-top:24px;font-size:12px;line-height:20px;color:#dbe7fb">
          Button not working? Copy this link:<br>
          <a href="${esc(url)}" style="color:#ffffff;word-break:break-all">${esc(url)}</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
};