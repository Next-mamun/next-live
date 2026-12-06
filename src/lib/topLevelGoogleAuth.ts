import { auth, db } from '@/lib/firebase';
import { GoogleAuthProvider, signInWithPopup, signInWithRedirect } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { cacheUserInDexie, ensureUniqueUsername, fetchProfileSmart, syncProfileToSupabase } from '@/lib/profileSync';
import type { UserProfile } from '@/types';

/**
 * Performs top-window Google Sign-In / Sign-Up on Next and ensures a synced profile exists
 * before returning control to callers such as the Nexto AI SSO bridge.
 */
export async function performTopLevelGoogleAuth(
  setCurrentUser: (user: UserProfile | null) => void
): Promise<{ user: UserProfile | null; redirected?: boolean; error?: string }> {
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    const isStandalone =
      typeof window !== 'undefined' &&
      (window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone);
    const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

    if (isStandalone && !isInIframe) {
      await signInWithRedirect(auth, provider);
      return { user: null, redirected: true };
    }

    const result = await signInWithPopup(auth, provider);
    const uid = result.user.uid;

    let resolvedProfile: any = null;
    try {
      const userDoc = await getDoc(doc(db, 'profiles', uid));
      if (!userDoc.exists()) {
        const emailBase = result.user.email?.split('@')[0] || uid.substring(0, 8);
        const uniqueUsername = await ensureUniqueUsername(emailBase, uid);
        let bio = 'Just joined Next!';
        try {
          const { generateBio } = await import('@/services/geminiService');
          bio = await generateBio(uniqueUsername);
        } catch {}

        const newProfile = {
          username: uniqueUsername,
          display_name: result.user.displayName || uniqueUsername,
          email: result.user.email,
          bio,
          avatar_url:
            result.user.photoURL ||
            `https://api.dicebear.com/7.x/avataaars/svg?seed=${uniqueUsername}`,
          created_at: new Date().toISOString(),
        };
        try {
          await setDoc(doc(db, 'profiles', uid), newProfile);
        } catch {}
        resolvedProfile = { id: uid, ...newProfile };
      } else {
        resolvedProfile = { id: userDoc.id, ...userDoc.data() };
      }
    } catch {
      const existingSupa = await fetchProfileSmart(uid).catch(() => null);
      if (existingSupa) {
        resolvedProfile = existingSupa;
      } else {
        const emailBase = result.user.email?.split('@')[0] || uid.substring(0, 8);
        const uniqueUsername = await ensureUniqueUsername(emailBase, uid);
        resolvedProfile = {
          id: uid,
          username: uniqueUsername,
          email: result.user.email,
          display_name: result.user.displayName || uniqueUsername,
          avatar_url:
            result.user.photoURL ||
            `https://api.dicebear.com/7.x/avataaars/svg?seed=${uniqueUsername}`,
          created_at: new Date().toISOString(),
        };
      }
    }

    syncProfileToSupabase(resolvedProfile).catch(() => {});
    cacheUserInDexie(resolvedProfile).catch(() => {});
    setCurrentUser(resolvedProfile as UserProfile);
    return { user: resolvedProfile as UserProfile };
  } catch (err: any) {
    const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
    if (
      !isInIframe &&
      (err?.code === 'auth/popup-blocked' || err?.code === 'auth/operation-not-supported-in-this-environment')
    ) {
      try {
        const provider = new GoogleAuthProvider();
        await signInWithRedirect(auth, provider);
        return { user: null, redirected: true };
      } catch (redirectErr: any) {
        return { user: null, error: redirectErr?.message || 'Google sign-in failed.' };
      }
    }
    if (err?.code === 'auth/popup-closed-by-user') {
      return { user: null, error: 'Google sign-in window was closed before finishing.' };
    }
    return { user: null, error: err?.message || 'Google sign-in failed.' };
  }
}
