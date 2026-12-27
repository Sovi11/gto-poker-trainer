import type { Session, SupabaseClient } from '@supabase/supabase-js';

// Supabase is entirely optional. Without the env vars the app is exactly the
// local-only trainer it always was: no client is created, no bytes of
// supabase-js are downloaded, and every cloud call site checks
// `supabaseEnabled()` before doing anything.

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export function supabaseEnabled(): boolean {
  // Sign-in only works from the https address, so plain http stays local-only.
  return Boolean(url && anonKey) && globalThis.isSecureContext !== false;
}

let clientPromise: Promise<SupabaseClient> | null = null;

/** The shared client, created on first use via dynamic import. */
export function getSupabase(): Promise<SupabaseClient> {
  if (!url || !anonKey) return Promise.reject(new Error('Supabase is not configured'));
  if (!clientPromise) {
    clientPromise = import('@supabase/supabase-js').then(({ createClient }) =>
      // detectSessionInUrl picks the tokens out of the magic-link redirect.
      // The project is shared with another app; ours is all in schema `poker`.
      createClient(url, anonKey, { db: { schema: 'poker' }, auth: { detectSessionInUrl: true, flowType: 'pkce' } }) as unknown as SupabaseClient,
    );
  }
  return clientPromise;
}

export async function getSession(): Promise<Session | null> {
  const supabase = await getSupabase();
  const { data } = await supabase.auth.getSession();
  return data.session;
}

const returnTo = (): string => window.location.origin + import.meta.env.BASE_URL;

/** Leaves for Google and comes back signed in. */
export async function signInWithGoogle(): Promise<void> {
  const supabase = await getSupabase();
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: returnTo() } });
  if (error) throw error;
}

/** Send the magic link. Resolves when the email is queued, not when clicked. */
export async function signInWithEmail(email: string): Promise<void> {
  const supabase = await getSupabase();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    // A neutral name for new accounts: the shared project would otherwise use the start of the address.
    options: { emailRedirectTo: returnTo(), data: { display_name: 'Player' } },
  });
  if (error) throw error;
}

export async function signOut(): Promise<void> {
  const supabase = await getSupabase();
  await supabase.auth.signOut();
}

/** Subscribe to session changes. Returns an unsubscribe function. */
export function onAuthChange(cb: (session: Session | null) => void): () => void {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  getSupabase()
    .then((supabase) => {
      if (cancelled) return;
      const { data } = supabase.auth.onAuthStateChange((_event, session) => cb(session));
      unsub = () => data.subscription.unsubscribe();
    })
    .catch(() => {
      /* not configured */
    });
  return () => {
    cancelled = true;
    unsub?.();
  };
}
