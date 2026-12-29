// lib/fillMissingNames.js
// Fills in names missing from Database 2 using Database 1, then saves them.
import messagingAdminDB from "./messagingAdminDB.js";
import { supabase } from "../config/supabase.js";

// Placeholder names count as missing
const PLACEHOLDERS = ["unknown", "business", "applicant"];
const isMissing = (name) => !name?.trim() || PLACEHOLDERS.includes(name.trim().toLowerCase());

// Businesses (formal or informal): the business name always wins
async function applyBusinessNames(users) {
  const others = users.filter((u) => u && u.role !== "jobseeker");
  if (!others.length) return;

  const { data, error } = await supabase
    .from("business_profiles")
    .select("id, business_name, owner_name, logo_url")
    .in("id", others.map((u) => u.id));
  if (error) {
    console.error("[applyBusinessNames] lookup failed:", error.message);
    return;
  }

  await Promise.all(
    others.map(async (user) => {
      const biz = data?.find((b) => b.id === user.id);
      const businessName = biz?.business_name?.trim();
      const name = businessName || (isMissing(user.display_name) && biz?.owner_name?.trim());
      if (!name) return;

      const update = {
        display_name: name,
        avatar_url: biz.logo_url || user.avatar_url || null,
        org_name: businessName || user.org_name || null,
      };
      const changed = Object.keys(update).some((k) => update[k] !== (user[k] ?? null));
      if (!changed) return;
      Object.assign(user, update);

      const { error: saveErr } = await messagingAdminDB.from("users").update(update).eq("id", user.id);
      if (saveErr) console.error("[applyBusinessNames] save failed:", saveErr.message);
    })
  );
}

export async function fillMissingNames(users) {
  await applyBusinessNames(users);
  const missing = users.filter((u) => u && isMissing(u.display_name));
  if (!missing.length) return;

  const { data: profiles, error } = await supabase
    .from("profiles")
    .select("id, user_profiles ( full_name, avatar_url )")
    .in("id", missing.map((u) => u.id));
  if (error) console.error("[fillMissingNames] profile lookup failed:", error.message);

  await Promise.all(
    missing.map(async (user) => {
      try {
        const row = profiles?.find((p) => p.id === user.id);
        const profile = [].concat(row?.user_profiles ?? [])[0];
        let name = profile?.full_name?.trim() || user.org_name?.trim();
        let avatar = profile?.avatar_url;

        // Last resort: the name saved on the login account
        if (!name) {
          const { data } = await supabase.auth.admin.getUserById(user.id);
          const meta = data?.user?.user_metadata;
          name = (meta?.full_name || meta?.name)?.trim();
          avatar = avatar || meta?.avatar_url;
        }
        if (!name) return;

        user.display_name = name;
        user.avatar_url = user.avatar_url || avatar || null;

        const { error: saveErr } = await messagingAdminDB
          .from("users")
          .update({ display_name: user.display_name, avatar_url: user.avatar_url })
          .eq("id", user.id);
        if (saveErr) console.error("[fillMissingNames] save failed:", saveErr.message);
      } catch (e) {
        console.error("[fillMissingNames] failed for", user.id, e.message);
      }
    })
  );
}