import { createBrowserClient } from '@supabase/ssr';

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}

/** Headers till våra egna API:er, så att servern vet vem som är inloggad (userFromRequest). */
export async function jsonHeaders(): Promise<Record<string, string>> {
  const { data } = await createClient().auth.getSession();
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` };
}
