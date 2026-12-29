 import { supabase } from "../config/supabase.js";
import { sendEmail } from "../lib/email.js";
import { notificationEmail } from "../lib/notificationEmail.js";

const PREFERENCE_COLUMN = {
  new_applicant: "new_applicant",
  application_status_change: "application_status_change",
  job_expiring_soon: "job_expiring_soon",
  payment_success: "payment_success",
  referral_commission: "referral_commission",
  message: "messages",
  weekly_summary: "weekly_summary",
};
const BUSINESS_EMAILS = ["new_applicant", "message", "job_expiring_soon"];

// Where business notifications open. The tab names match the business dashboard.
const DASHBOARD = "/business/dashboard";
const tabLink = (tab) => `${DASHBOARD}?tab=${tab}`;

async function getPrefs(businessId) {
  const { data } = await supabase
    .from("notification_preferences")
    .select("*")
    .eq("business_id", businessId)
    .maybeSingle();
  return data || {};
}

async function emailUser(userId, { title, body, link, isMessage }) {
  try {
    const { data } = await supabase.from("profiles").select("email").eq("id", userId).maybeSingle();
    if (!data?.email) return;
    const url = `${process.env.PUBLIC_SITE_URL || "https://jobnix.ng"}${link || ""}`;
    await sendEmail({ to: data.email, ...notificationEmail({ title, body, url, isMessage }) });
  } catch (err) {
    console.error("notification email failed:", err.message);
  }
}

// OneSignal finds all of the user's devices by their user id (external_id)
async function sendPush(id, { title, body, link }) {
  const site = process.env.PUBLIC_SITE_URL || "https://jobnix.ng";
  const res = await fetch("https://api.onesignal.com/notifications?c=push", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Key ${process.env.ONESIGNAL_API_KEY}`,
    },
    body: JSON.stringify({
      app_id: process.env.ONESIGNAL_APP_ID,
      target_channel: "push",
      include_aliases: { external_id: [String(id)] },
      headings: { en: title },
      contents: { en: body },
      url: `${site}${link || ""}`,
    }),
  });
  const result = await res.json().catch(() => ({}));
  if (!res.ok || !result.id) {
    console.error("sendPush error:", res.status, JSON.stringify(result.errors || result));
  }
}

// "to" is a businessId, or { applicantId }
async function notify(to, type, { title, body, link, email } = {}) {
  try {
    const isApplicant = Boolean(to?.applicantId);
    const column = isApplicant ? "applicant_id" : "business_id";
    const id = isApplicant ? to.applicantId : to;
    if (!id) return;

    const prefs = isApplicant ? {} : await getPrefs(id);
    if (prefs[PREFERENCE_COLUMN[type]] === false) return;

    // The in-app notification keeps the preview: the user is signed in to see it
    const { error } = await supabase
      .from("notifications")
      .insert({ [column]: id, type, title, body, link: link || null });
    if (error) console.error("notify insert error:", error.message);

    const isMessage = type === "message";
    const wantsEmail = isApplicant
      ? email ?? isMessage
      : BUSINESS_EMAILS.includes(type) && prefs.email_notifications !== false;
    if (wantsEmail) emailUser(id, { title, body, link, isMessage }); // no await: keeps requests fast

    // Message pushes show no sender or preview, so nothing private appears on a lock screen
    const push = isMessage
      ? { title: "New message", body: "Open Jobnix to read it.", link }
      : { title, body, link };
    await sendPush(id, push);
  } catch (err) {
    console.error("notify error:", err.message);
  }
}

const money = (amount, currency) => `${currency} ${Number(amount).toLocaleString()}`;

// ── Business ──
export const notifyNewApplicant = (businessId, jobTitle, applicantName) =>
  notify(businessId, "new_applicant", { title: "New applicant", body: `${applicantName} applied for "${jobTitle}"`, link: tabLink("applicants") });

export const notifyApplicationStatusChange = (businessId, applicantName, jobTitle, status) =>
  notify(businessId, "application_status_change", { title: "Application updated", body: `${applicantName}'s application for "${jobTitle}" is now ${status}`, link: tabLink("applicants") });

export const notifyJobExpiringSoon = (businessId, jobTitle, deadline) =>
  notify(businessId, "job_expiring_soon", { title: "Job posting expiring soon", body: `"${jobTitle}" closes on ${new Date(deadline).toLocaleDateString("en-NG")}`, link: tabLink("jobs") });

export const notifyPaymentSuccess = (businessId, jobTitle, amount, currency = "NGN") =>
  notify(businessId, "payment_success", { title: "Payment successful", body: `Payment of ${money(amount, currency)} for "${jobTitle}" was received`, link: tabLink("jobs") });

export const notifyReferralCommissionEarned = (businessId, name, amount, currency = "NGN") =>
  notify(businessId, "referral_commission", { title: "Referral commission earned", body: `You earned ${money(amount, currency)} from ${name}'s job posting`, link: tabLink("referral") });

export const notifyNewMessage = (businessId, senderName, preview) =>
  notify(businessId, "message", { title: `New message from ${senderName}`, body: preview, link: tabLink("messages") });

export const notifyWeeklySummary = (businessId, summaryText) =>
  notify(businessId, "weekly_summary", { title: "Your weekly summary", body: summaryText, link: DASHBOARD });

// ── Job seeker ──
export const notifyApplicantMessage = (applicantId, senderName, preview) =>
  notify({ applicantId }, "message", { title: `New message from ${senderName}`, body: preview, link: "/messages" });

export const notifyApplicationReceived = (applicantId, jobTitle, { email = false } = {}) =>
  notify({ applicantId }, "application_status_change", { title: "Application sent", body: `Your application for "${jobTitle}" was sent`, link: "/my-applications", email });

export const notifyApplicantStatus = (applicantId, jobTitle, status) =>
  notify({ applicantId }, "application_status_change", { title: "Application updated", body: `Your application for "${jobTitle}" is now ${status}`, link: "/my-applications", email: true });

export const notifyJobAlert = (applicantId, matches, urgent) => {
  const first = matches[0].job;
  return notify({ applicantId }, "job_alert", {
    title: urgent ? "Urgent job near you" : "New jobs for you",
    body: matches.length === 1 ? first.title : `${first.title} and ${matches.length - 1} more`,
    link: `/jobs/${first.slug}`,
  });
};