import { createClient, SupabaseClient } from '@supabase/supabase-js';

export interface StorageAdapter {
  getItem: (key: string) => string | null | Promise<string | null>;
  setItem: (key: string, value: string) => void | Promise<void>;
  removeItem: (key: string) => void | Promise<void>;
}

export interface CreatePulseSupabaseOptions {
  url: string;
  anonKey: string;
  storage: StorageAdapter;
  detectSessionInUrl?: boolean;
  autoRefreshToken?: boolean;
  persistSession?: boolean;
}

/**
 * Platform-agnostic Supabase client factory.
 * Web passes localStorage with detectSessionInUrl: true;
 * Mobile passes expo-secure-store adapter with detectSessionInUrl: false.
 */
export function createPulseSupabaseClient(
  options: CreatePulseSupabaseOptions
): SupabaseClient {
  return createClient(options.url, options.anonKey, {
    auth: {
      storage: options.storage,
      autoRefreshToken: options.autoRefreshToken ?? true,
      persistSession: options.persistSession ?? true,
      detectSessionInUrl: options.detectSessionInUrl ?? true,
    },
  });
}
