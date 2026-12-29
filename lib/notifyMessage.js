// lib/notifyMessage.js
// Sends the "new message" alert to the right kind of user.
import { supabase } from "../config/supabase.js";
import messagingAdminDB from "./messagingAdminDB.js";
import * as notificationService from "../services/notificationService.js";

async function isBusinessRecipient(recipientId, jobId) {
  if (jobId) {
    const { data: job } = await supabase.from("jobs").select("submitted_by_business_id").eq("id", jobId).maybeSingle();
    if (job?.submitted_by_business_id) return job.submitted_by_business_id === recipientId;
  }
  const { data } = await supabase.from("business_profiles").select("id").eq("id", recipientId).maybeSingle();
  return Boolean(data);
}

// Never await this before res.json(): a slow notification must not hold up sending
export async function notifyMessageRecipient({ recipientId, senderId, content, jobId }) {
  try {
    const { data: sender } = await messagingAdminDB.from("users").select("display_name").eq("id", senderId).maybeSingle();
    const name = sender?.display_name || "Someone";
    const preview = content.length > 120 ? `${content.slice(0, 117)}...` : content;

    const send = (await isBusinessRecipient(recipientId, jobId))
      ? notificationService.notifyNewMessage
      : notificationService.notifyApplicantMessage;
    await send(recipientId, name, preview);
  } catch (err) {
    console.error("[notifyMessageRecipient] failed (non-fatal):", err?.message || err);
  }
}