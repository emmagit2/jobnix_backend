 
import { createClient } from "@supabase/supabase-js";

const url = process.env.MESSAGING_SUPABASE_URL;
const serviceKey = process.env.MESSAGING_SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  throw new Error("Messaging Supabase environment variables are missing");
}

export const externalJobsDB = createClient(url, serviceKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});
