import { AppState, AppStateStatus } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { createPulseSupabaseClient, StorageAdapter } from '@pulselife/supabase';

const ExpoSecureStoreAdapter: StorageAdapter = {
  getItem: (key: string) => {
    return SecureStore.getItemAsync(key);
  },
  setItem: (key: string, value: string) => {
    return SecureStore.setItemAsync(key, value);
  },
  removeItem: (key: string) => {
    return SecureStore.deleteItemAsync(key);
  },
};

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

/** false when EXPO_PUBLIC_SUPABASE_* are not set (the app is local-first and works without them). */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

// createClient() throws on an empty URL. Expo Router evaluates every route module (including the
// unused (auth)/sign-in screen) at startup in release builds, so a missing env var would crash
// the whole app on launch. Fall back to inert placeholders instead.
export const supabase = createPulseSupabaseClient({
  url: supabaseUrl || 'https://placeholder.supabase.co',
  anonKey: supabaseAnonKey || 'placeholder-anon-key',
  storage: ExpoSecureStoreAdapter,
  autoRefreshToken: true,
  persistSession: true,
  detectSessionInUrl: false,
});

// Toggle Supabase token auto-refresh based on foreground/background AppState
let appStateSubscribed = false;
export function registerSupabaseAppStateRefresh() {
  if (appStateSubscribed) return;
  appStateSubscribed = true;

  AppState.addEventListener('change', (state: AppStateStatus) => {
    if (state === 'active') {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
}
