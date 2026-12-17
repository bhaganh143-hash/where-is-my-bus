import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const PRIMARY_ADMIN_EMAIL =
  (import.meta.env.VITE_PRIMARY_ADMIN_EMAIL as string | undefined) || 'bhaganh143@gmail.com';

export function isSupabaseConfigured(): boolean {
  return Boolean(
    supabaseUrl &&
      supabaseAnonKey &&
      !supabaseUrl.includes('YOUR_PROJECT_REF') &&
      !supabaseAnonKey.includes('YOUR_SUPABASE_PUBLIC_ANON_KEY')
  );
}

let cachedClient: SupabaseClient | null = null;

/**
 * Returns the authoritative Supabase client using ONLY the public anon key.
 * SECURITY: Never expose service_role keys in Vite or Android APK builds.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 4, // Minimizes free-tier realtime consumption
        },
      },
    });
  }
  return cachedClient;
}
