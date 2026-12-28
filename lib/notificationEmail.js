const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const notificationEmail = ({ title, body, url }) => ({
  subject: `Jobnix: ${title}`,
  html: `
<div style="background:#f4f6f9;padding:40px 16px;font-family:Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e6e9ef;border-radius:20px;overflow:hidden">
    <tr><td style="height:4px;background:#0d3468;font-size:0">&nbsp;</td></tr>
    <tr><td align="center" style="padding:32px 32px 20px">
      <img src="${process.env.EMAIL_LOGO_URL || "https://jobnix.ng/image/RENAMEPNG.png"}" alt="Jobnix" width="132" style="display:block;border:0">
    </td></tr>
    <tr><td style="padding:8px 36px 32px;border-top:1px solid #e6e9ef">
      <h1 style="font-size:22px;color:#1e293b;margin:24px 0 14px">${esc(title)}</h1>
      <p style="font-size:14px;line-height:1.65;color:#1e293b;margin:0 0 26px">${esc(body)}</p>
      <a href="${esc(url)}" style="display:inline-block;background:#f26a21;color:#ffffff;padding:14px 30px;border-radius:12px;font-size:14px;font-weight:bold;text-decoration:none">View on Jobnix</a>
    </td></tr>
    <tr><td align="center" style="padding:20px 32px;border-top:1px solid #e6e9ef;font-size:11px;color:#64748b">
      Jobnix &middot; <a href="https://jobnix.ng" style="color:#64748b">jobnix.ng</a>
    </td></tr>
  </table>
</div>`,
});