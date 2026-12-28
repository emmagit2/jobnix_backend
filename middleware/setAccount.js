import { supabase } from "../config/supabase.js";

// Use after requireAuth
export default async function setAccount(req, res, next) {
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("account_type")
      .eq("id", req.userId)
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      return res.status(403).json({ success: false, message: "Profile not found" });
    }

    if (["business", "corporate"].includes(data.account_type)) {
      req.businessId = req.userId;
    } else {
      req.applicantId = req.userId;
    }
    next();
  } catch (err) {
    console.error("[setAccount]", err);
    res.status(500).json({ success: false, message: "Something went wrong." });
  }
}