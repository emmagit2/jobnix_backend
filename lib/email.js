 // lib/email.js
// Thin wrapper so controllers don't care which provider sends the email (Resend).

// Always show "Jobnix Africa" as the sender, even if EMAIL_FROM is only an address
const rawFrom = (process.env.EMAIL_FROM || "no-reply@jobnix.ng").trim().replace(/^["']+|["']+$/g, "");
const address = rawFrom.match(/<([^>]+)>/)?.[1] || rawFrom;
const FROM_ADDRESS = `Jobnix Africa <${address}>`;

export async function sendEmail({ to, subject, html, text, headers, replyTo, attachments }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error("No email provider configured (RESEND_API_KEY missing) — cannot send this email.");
  }

  const payload = { from: FROM_ADDRESS, to, subject, html };

  if (text) payload.text = text;
  if (headers) payload.headers = headers;

  // Candidate's address, so the recruiter's "Reply" goes straight to them
  if (replyTo) payload.reply_to = replyTo;

  // attachments: [{ filename, content: Buffer | base64 string }]
  if (attachments?.length) {
    payload.attachments = attachments.map((a) => ({
      filename: a.filename,
      content: Buffer.isBuffer(a.content) ? a.content.toString("base64") : a.content,
    }));
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || "Failed to send email");
  }
  return res.json();
}