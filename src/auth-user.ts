export interface AuthLike {
  currentUser: { uid: string; getIdToken(forceRefresh?: boolean): Promise<string> } | null;
  authStateReady(): Promise<void>;
  signOut(): Promise<void>;
}

// The server no longer accepts the stored user; anything else (such as being offline) keeps it.
const GONE = new Set(['auth/invalid-refresh-token', 'auth/user-token-expired', 'auth/user-not-found', 'auth/user-disabled', 'auth/invalid-user-token']);

/**
 * Signs out a stored user the server has deleted. Must settle before Firestore's first request:
 * Firestore fails for good on a rejected token refresh, stalling every read and write on the page.
 * Reaches the server only when the stored token has expired.
 */
export async function dropDeletedUser(auth: AuthLike): Promise<void> {
  try {
    await auth.authStateReady();
    await auth.currentUser?.getIdToken();
  } catch (e) {
    if (GONE.has((e as { code?: string }).code ?? '')) await auth.signOut().catch(() => {});
  }
}
