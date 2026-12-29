 // messagingAdminDB.js
// Server-side ONLY. Never import this file into frontend/client bundle code.

import { createClient } from '@supabase/supabase-js';

const messagingAdminDB = createClient(
  process.env.MESSAGING_SUPABASE_URL,
  process.env.MESSAGING_SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

/**
 * Mirrors a user (candidate or business) from Database 1 into Database 2's users table.
 * Safe to call on every signup and every login (upsert = create-or-update).
 * Empty values are left out, so they never wipe what is already saved.
 *
 * @param {{ id: string, role: string, name?: string, avatar_url?: string, org_name?: string }} user
 */
export async function syncUserToMessagingDB(user) {
  if (!user?.id || !user?.role) {
    throw new Error('syncUserToMessagingDB: user.id and user.role are required');
  }

  const row = { id: user.id, role: user.role };
  if (user.name) row.display_name = user.name;
  if (user.avatar_url) row.avatar_url = user.avatar_url;
  if (user.org_name) row.org_name = user.org_name;

  const { error } = await messagingAdminDB
    .from('users')
    .upsert(row, { onConflict: 'id' });

  if (error) {
    console.error('[messaging-sync] upsert failed for user', user.id, error);
    return { ok: false, error };
  }
  return { ok: true };
}

export default messagingAdminDB;