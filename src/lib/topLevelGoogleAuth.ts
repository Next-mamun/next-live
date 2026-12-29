import { signInWithGoogleSmart } from '@/lib/nativeGoogleAuth';
import type { UserProfile } from '@/types';

/**
 * Performs top-window Google Sign-In / Sign-Up on Next (with native Android 1-tap / Custom Tab bridge)
 * and ensures a synced profile exists before returning control to callers such as the Nexto AI SSO bridge.
 */
export async function performTopLevelGoogleAuth(
  setCurrentUser: (user: UserProfile | null) => void,
  returnTo?: string
): Promise<{ user: UserProfile | null; redirected?: boolean; error?: string }> {
  const res = await signInWithGoogleSmart(setCurrentUser, {
    mode: 'login',
    returnTo: returnTo || (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/'),
  });
  return {
    user: res.user,
    redirected: res.redirected,
    error: res.error,
  };
}
