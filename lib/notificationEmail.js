 // lib/notificationEmail.js
// Same look as emailTemplates.js: table layout and inline styles for email clients.
const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const LOGO_URL = process.env.EMAIL_LOGO_URL || "https://jobnix.ng/image/RENAMEPNG.png";
const TAGLINE = "One Profile. One Verification. Your privacy, in your hands.";

const SOCIALS = [
  ["IG", "https://instagram.com/jobnixafrica"],
  ["FB", "https://facebook.com/jobnixafrica"],
  ["X", "https://x.com/jobnixafrica"],
];

const socialIcon = ([label, url]) => `
  <td style="padding:0 6px">
    <a href="${url}" target="_blank" style="display:inline-block;width:34px;line-height:34px;text-align:center;border:1px solid #e6e9ef;border-radius:10px;font-size:13px;font-weight:700;color:#0d3468;text-decoration:none">${label}</a>
  </td>`;

export const notificationEmail = ({ title, body, url }) => ({
  subject: `Jobnix: ${title}`,
  html: `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f4f6f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(body)}</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f9;padding:48px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e6e9ef;border-radius:24px;overflow:hidden">
        <tr><td style="height:4px;line-height:4px;font-size:0;background-color:#0d3468;background-image:linear-gradient(90deg,#0d3468 0%,#1f5da8 55%,#f26a21 100%)">&nbsp;</td></tr>

        <tr><td align="center" style="padding:44px 32px 28px;border-bottom:1px solid #e6e9ef">
          <img src="${LOGO_URL}" alt="Jobnix" width="132" style="display:block;height:auto;border:0;margin:0 auto 16px">
          <span style="display:inline-block;background:#eef2f8;border-radius:999px;padding:7px 16px;font-size:11px;font-weight:700;color:#0d3468">${TAGLINE}</span>
        </td></tr>

        <tr><td style="padding:38px 36px">
          <p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#f26a21;text-transform:uppercase;letter-spacing:0.06em">Notification</p>
          <h1 style="margin:0 0 18px;font-size:22px;font-weight:800;color:#1e293b;line-height:1.35">${esc(title)}</h1>
          <div style="background:#f4f6f9;border-radius:16px;padding:18px 20px;font-size:14px;line-height:1.65;color:#1e293b">${esc(body).replace(/\r?\n/g, "<br>")}</div>

          <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:26px">
            <tr><td style="border-radius:14px;background:#f26a21">
              <a href="${esc(url)}" target="_blank" style="display:inline-block;padding:15px 34px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none">View on Jobnix &nbsp;&rarr;</a>
            </td></tr>
          </table>
        </td></tr>

        <tr><td align="center" style="padding:26px 32px 34px;border-top:1px solid #e6e9ef">
          <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 16px"><tr>${SOCIALS.map(socialIcon).join("")}</tr></table>
          <p style="margin:0;font-size:11.5px;color:#64748b;line-height:1.6">
            <strong style="color:#1e293b">Jobnix</strong><br>
            <a href="https://jobnix.ng" style="color:#64748b">jobnix.ng</a> &middot; <a href="https://x.com/jobnixafrica" style="color:#64748b">@jobnixafrica</a>
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
});