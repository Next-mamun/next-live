import { auth } from './firebase';

const readUserToken = async (
  user: NonNullable<typeof auth.currentUser>,
  forceRefresh: boolean
): Promise<string | null> => {
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    if (forceRefresh) {
      try {
        return await user.getIdToken(false);
      } catch {
        return null;
      }
    }
    return null;
  }
};

export async function getFirebaseIdToken(waitMs = 3000, forceRefresh = false): Promise<string | null> {
  try {
    if (auth.currentUser) {
      return await readUserToken(auth.currentUser, forceRefresh);
    }

    if (typeof window === 'undefined') return null;

    if (typeof (auth as any).authStateReady === 'function') {
      await Promise.race([
        (auth as any).authStateReady(),
        new Promise<void>((resolve) => setTimeout(resolve, waitMs)),
      ]);
      if (auth.currentUser) {
        return await readUserToken(auth.currentUser, forceRefresh);
      }
    }

    return await new Promise<string | null>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          unsub();
          resolve(null);
        }
      }, Math.min(waitMs, 1000));

      const unsub = auth.onAuthStateChanged(async (user) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsub();
        if (!user) {
          resolve(null);
          return;
        }
        resolve(await readUserToken(user, forceRefresh));
      });
    });
  } catch {
    return null;
  }
}

export async function getAuthHeaders(
  extra?: Record<string, string>,
  waitMs = 3000,
  forceRefresh = false
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...(extra || {}) };
  const token = await getFirebaseIdToken(waitMs, forceRefresh);
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}
