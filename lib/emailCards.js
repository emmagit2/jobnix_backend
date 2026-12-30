// lib/emailCards.js
// Ticket-style card with a tear line, matching the application emails.
import { esc } from "./emailTemplates.js";

const C = { blue: "#0d3468", accent: "#b8470a", text: "#0b1f3f", muted: "#4d5d78", box: "#f2f5fc", green: "#12704f" };

// title, sub and note are escaped here. body, left and right are HTML.
export const card = ({ title, href, sub = "", note = "", body = "", left = "", right = "" }) => {
  const name = href
    ? `<a href="${esc(href)}" style="color:${C.blue};text-decoration:none">${esc(title)}</a>`
    : esc(title);
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.box}" style="margin:0 0 18px;border-radius:10px;text-align:left">
<tr><td colspan="2" style="padding:14px 20px 12px;border-bottom:2px dashed #b9c5de">
  <div style="font-size:17px;font-weight:800;line-height:1.35;color:${C.blue}">${name}</div>
  ${sub ? `<div style="margin-top:4px;font-size:13px;color:${C.muted}">${esc(sub)}</div>` : ""}
  ${note ? `<div style="margin-top:4px;font-size:12px;color:${C.green}">${esc(note)}</div>` : ""}
  ${body ? `<div style="margin-top:8px;font-size:14px;line-height:1.65;color:${C.text}">${body}</div>` : ""}
</td></tr>
<tr>
  <td style="padding:10px 20px 12px;font-size:12px;font-weight:700;color:${C.blue}">${left}</td>
  <td align="right" style="padding:10px 20px 12px;font-size:12px;font-weight:700;color:${C.accent}">${right}</td>
</tr></table>`;
};