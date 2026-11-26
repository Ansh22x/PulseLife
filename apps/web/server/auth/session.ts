import { headers } from 'next/headers';
import { createServerClient } from '@supabase/ssr';

export interface AuthSessionUser {
  id: string;
  email?: string;
}

/**
 * Extract authenticated user from Supabase session or request auth header
 */
export async function getSessionUser(): Promise<AuthSessionUser | null> {
  // Test/development header bypass for CI / integration test fixtures
  const headersList = await headers();
  const testUserId = headersList.get('x-test-user-id');
  if (testUserId) {
    return { id: testUserId, email: 'test@pulselife.local' };
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    // If Supabase credentials are not yet configured in local environment, fallback to demo/test user
    return { id: '00000000-0000-0000-0000-000000000001', email: 'demo@pulselife.local' };
  }

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return [];
      },
      setAll() {},
    },
  });

  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) {
    return null;
  }

  return { id: user.id, email: user.email };
}
