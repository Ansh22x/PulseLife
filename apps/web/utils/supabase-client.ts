import { createPulseSupabaseClient } from '@pulselife/supabase';

export function getWebSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  return createPulseSupabaseClient({
    url,
    anonKey,
    storage:
      typeof window !== 'undefined'
        ? window.localStorage
        : {
            getItem: () => null,
            setItem: () => {},
            removeItem: () => {},
          },
    detectSessionInUrl: true,
  });
}
