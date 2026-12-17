import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { getSupabaseClient } from './supabaseClient';
import { useSyncStore } from '../state/useStores';
import { updateSyncState } from '../storage/db';

export async function getCurrentSession(): Promise<Session | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session ?? null;
}

export async function signUpWithEmail(email: string, password: string): Promise<{ needsConfirmation: boolean }> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Cloud sync is not configured for this build. Use Guest / Offline Mode.');
  }
  const { data, error } = await client.auth.signUp({ email: email.trim(), password });
  if (error) throw error;
  const needsConfirmation = !data.session;
  if (data.user) {
    await updateSyncState({ userId: data.user.id });
    useSyncStore.getState().setAuthUser({ id: data.user.id, email: data.user.email ?? email.trim() });
  }
  return { needsConfirmation };
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Cloud sync is not configured for this build. Use Guest / Offline Mode.');
  }
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;
  if (data.user) {
    await updateSyncState({ userId: data.user.id });
    useSyncStore.getState().setAuthUser({ id: data.user.id, email: data.user.email ?? email.trim() });
  }
}

export async function signInWithGoogleOAuth(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Cloud sync is not configured for this build.');
  }
  const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo },
  });
  if (error) throw error;
}

export async function sendPasswordResetEmail(email: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Cloud sync is not configured for this build.');
  }
  const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
  const { error } = await client.auth.resetPasswordForEmail(email.trim(), { redirectTo });
  if (error) throw error;
}

export async function signOutAccount(): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    await client.auth.signOut();
  }
  await updateSyncState({ userId: null });
  const store = useSyncStore.getState();
  store.setAuthUser(null);
  store.setSyncStatus('local-only');
  store.setDeviceRevoked(false);
}

export async function deleteAllCloudAccountData(confirmPhrase: string): Promise<void> {
  if (confirmPhrase !== 'DELETE_MY_SILO_CLOUD_DATA') {
    throw new Error('Type DELETE_MY_SILO_CLOUD_DATA exactly to confirm cloud deletion.');
  }
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Cloud sync is not configured.');
  }
  const { error } = await client.rpc('delete_user_cloud_data', {
    p_confirm: confirmPhrase,
  });
  if (error) throw error;
  await signOutAccount();
}

export function subscribeToAuthChanges(
  onAuthChange: (event: AuthChangeEvent, session: Session | null) => void,
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange(onAuthChange);
  return () => data.subscription.unsubscribe();
}
