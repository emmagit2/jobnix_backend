 import { supabase } from "../config/supabase.js";
import * as prefsRepo from "../lib/notificationPreferencesRepo.js";

function owner(req) {
  if (req.businessId) return ["business_id", req.businessId];
  if (req.applicantId) return ["applicant_id", req.applicantId];
  const err = new Error("Not signed in");
  err.status = 401;
  throw err;
}

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    console.error(`[${req.method} ${req.originalUrl}]`, err);
    res.status(err.status || 500).json({
      success: false,
      message: err.status ? err.message : "Something went wrong.",
    });
  }
};

const toClientShape = (p) => ({
  emailNotifications: p.email_notifications ?? true, // ADDED
  newApplicant: p.new_applicant,
  jobExpiringSoon: p.job_expiring_soon,
  messages: p.messages,
  weeklySummary: p.weekly_summary,
  applicationStatusChange: p.application_status_change,
  paymentSuccess: p.payment_success,
  referralCommission: p.referral_commission,
});

function requireBusiness(req) {
  if (!req.businessId) {
    const err = new Error("Business account required");
    err.status = 403;
    throw err;
  }
}

export const getPreferences = handle(async (req, res) => {
  requireBusiness(req);
  res.json(toClientShape(await prefsRepo.get(req.businessId)));
});

export const savePreferences = handle(async (req, res) => {
  requireBusiness(req);
  const b = req.body;
  const prefs = await prefsRepo.update(req.businessId, {
    email_notifications: b.emailNotifications, // ADDED
    new_applicant: b.newApplicant,
    job_expiring_soon: b.jobExpiringSoon,
    messages: b.messages,
    weekly_summary: b.weeklySummary,
    application_status_change: b.applicationStatusChange,
    payment_success: b.paymentSuccess,
    referral_commission: b.referralCommission,
  });
  res.json(toClientShape(prefs));
});

export const listNotifications = handle(async (req, res) => {
  const [column, id] = owner(req);
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);

  let query = supabase
    .from("notifications")
    .select("id, type, title, body, link, metadata, is_read, created_at")
    .eq(column, id)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (req.query.before) query = query.lt("created_at", req.query.before);

  const { data, error } = await query;
  if (error) throw error;

  const { count, error: countError } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq(column, id)
    .eq("is_read", false);
  if (countError) throw countError;

  res.json({ success: true, notifications: data, unread_count: count || 0 });
});

export const markAsRead = handle(async (req, res) => {
  const { error } = await supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("id", req.params.id)
    .eq(...owner(req));
  if (error) throw error;
  res.json({ success: true });
});

export const markAllAsRead = handle(async (req, res) => {
  const { error } = await supabase
    .from("notifications")
    .update({ is_read: true })
    .eq(...owner(req))
    .eq("is_read", false);
  if (error) throw error;
  res.json({ success: true });
});

export const deleteNotification = handle(async (req, res) => {
  const { error } = await supabase
    .from("notifications")
    .delete()
    .eq("id", req.params.id)
    .eq(...owner(req));
  if (error) throw error;
  res.json({ success: true });
});

export const subscribePush = handle(async (req, res) => {
  const [column, id] = owner(req);
  const { endpoint, keys } = req.body;
  if (!endpoint || !keys?.p256dh || !keys?.auth) {
    return res.status(400).json({ success: false, message: "Invalid push subscription" });
  }
  const { error } = await supabase.from("push_subscriptions").upsert(
    {
      business_id: null,
      applicant_id: null,
      [column]: id,
      endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
    },
    { onConflict: "endpoint" }
  );
  if (error) throw error;
  res.json({ success: true });
});

export const unsubscribePush = handle(async (req, res) => {
  const { endpoint } = req.body;
  if (!endpoint) {
    return res.status(400).json({ success: false, message: "endpoint is required" });
  }
  const { error } = await supabase
    .from("push_subscriptions")
    .delete()
    .eq("endpoint", endpoint)
    .eq(...owner(req));
  if (error) throw error;
  res.json({ success: true });
});

export const getVapidPublicKey = (req, res) =>
  res.json({ success: true, publicKey: process.env.VAPID_PUBLIC_KEY });