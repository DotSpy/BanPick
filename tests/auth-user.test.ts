import { describe, expect, it } from 'vitest';
import { dropDeletedUser, type AuthLike } from '../src/auth-user';

const fakeAuth = (opts: { user?: boolean; token?: () => Promise<string> }) => {
  const calls: string[] = [];
  const auth: AuthLike & { calls: string[] } = {
    calls,
    currentUser: opts.user ? { uid: 'old', getIdToken: (force?: boolean) => { calls.push(`token:${force ?? false}`); return (opts.token ?? (async () => 't'))(); } } : null,
    authStateReady: async () => {},
    signOut: async () => { calls.push('signOut'); auth.currentUser = null; },
  };
  return auth;
};
const rejected = (code: string) => async () => { throw Object.assign(new Error(code), { code }); };

describe('dropDeletedUser', () => {
  it('does nothing when the browser has no stored user', async () => {
    const auth = fakeAuth({});
    await dropDeletedUser(auth);

    expect(auth.calls).toEqual([]);
  });

  it('keeps a stored user whose token is still good, without forcing a refresh', async () => {
    const auth = fakeAuth({ user: true });
    await dropDeletedUser(auth);

    expect([auth.calls, auth.currentUser?.uid]).toEqual([['token:false'], 'old']);
  });

  it.each(['auth/invalid-refresh-token', 'auth/user-token-expired', 'auth/user-not-found', 'auth/user-disabled', 'auth/invalid-user-token'])('signs out a stored user the server rejects (%s)', async (code) => {
    const auth = fakeAuth({ user: true, token: rejected(code) });
    await dropDeletedUser(auth);

    expect([auth.calls, auth.currentUser]).toEqual([['token:false', 'signOut'], null]);
  });

  it('keeps the stored user while offline', async () => {
    const auth = fakeAuth({ user: true, token: rejected('auth/network-request-failed') });
    await dropDeletedUser(auth);

    expect([auth.calls, auth.currentUser?.uid]).toEqual([['token:false'], 'old']);
  });

  it('never fails the page, even if signing out fails', async () => {
    const auth = fakeAuth({ user: true, token: rejected('auth/user-not-found') });
    auth.signOut = async () => { throw new Error('boom'); };

    await expect(dropDeletedUser(auth)).resolves.toBeUndefined();
  });
});
