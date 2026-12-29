import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  GoogleAuthProvider,
  browserPopupRedirectResolver,
  getRedirectResult,
  onIdTokenChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { firebaseRuntime, checkEmulators } from '@/lib/firebase';
import { signInToEmulator } from './emulator';
import {
  allowedSession,
  invalidLogin,
  signInWithTestPassword,
  type TestLogin,
} from './test-credentials';

interface AuthState {
  user: User | null;
  loading: boolean;
  error: string | null;
  owner: boolean;
  emulator: boolean;
  testLogin: boolean;
  signIn: (input?: string | TestLogin) => Promise<void>;
  clearError: () => void;
  logout: () => Promise<void>;
}
const Context = createContext<AuthState | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(!!firebaseRuntime.client);
  const [error, setError] = useState<string | null>(firebaseRuntime.error);
  useEffect(() => {
    const client = firebaseRuntime.client;
    if (!client) return;
    let active = true;
    if (client.config.redirect)
      void getRedirectResult(client.auth).catch((e: Error) => {
        if (active) setError(e.message);
      });
    let revision = 0;
    const unsubscribe = onIdTokenChanged(
      client.auth,
      async (value) => {
        const current = ++revision;
        if (!value) {
          setUser(null);
          setLoading(false);
          return;
        }
        // Never render the previous account while checking a cross-tab switch.
        setUser((previous) => (previous?.uid === value.uid ? previous : null));
        try {
          const token = await value.getIdTokenResult();
          if (!active || revision !== current) return;
          if (!allowedSession(client.config, value.uid, token.signInProvider, token.claims.email)) {
            setError(invalidLogin);
            setUser(null);
            await signOut(client.auth);
          } else setUser(value);
        } catch {
          if (!active || revision !== current) return;
          setUser(null);
          setError('Sign-in failed. Please retry.');
        } finally {
          if (active && revision === current) setLoading(false);
        }
      },
      (e) => {
        revision++;
        setUser(null);
        setError(e.message);
        setLoading(false);
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  async function signIn(input?: string | TestLogin) {
    const client = firebaseRuntime.client;
    if (!client) return;
    setError(null);
    try {
      if (client.config.emulator) await checkEmulators();
      if (typeof input === 'object') {
        await signInWithTestPassword(client.auth, input, client.config);
      } else if (client.config.emulator) {
        if (input !== undefined && !/^demo-[a-z0-9_-]{1,50}$/.test(input))
          throw new Error('Choose a local ID starting with demo-.');
        await signInToEmulator(client.auth, input);
      } else {
        if (input !== undefined)
          throw new Error('Demo sign-in requires the loopback Auth Emulator.');
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        if (client.config.redirect) {
          if (client.config.firebase.authDomain !== window.location.hostname)
            throw new Error(
              'Redirect sign-in requires authDomain to match this Hosting domain. Follow README setup before enabling redirect.',
            );
          await signInWithRedirect(client.auth, provider);
        } else await signInWithPopup(client.auth, provider, browserPopupRedirectResolver);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed. Please retry.');
    }
  }
  async function logout() {
    try {
      if (firebaseRuntime.client) await signOut(firebaseRuntime.client.auth);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-out failed.');
    }
  }
  const ownerUid = firebaseRuntime.client?.config.ownerUid;
  const emulator = firebaseRuntime.client?.config.emulator === true;
  return (
    <Context.Provider
      value={{
        user,
        loading,
        error,
        owner: !!ownerUid && user?.uid === ownerUid,
        emulator,
        testLogin: !!user && user.uid === firebaseRuntime.client?.config.testUid,
        signIn,
        clearError: () => setError(null),
        logout,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useAuth() {
  const value = useContext(Context);
  if (!value) throw new Error('AuthProvider is missing');
  return value;
}
