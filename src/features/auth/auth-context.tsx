import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  GoogleAuthProvider,
  browserPopupRedirectResolver,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { firebaseRuntime, checkEmulators } from '@/lib/firebase';
import { signInToEmulator } from './emulator';

interface AuthState {
  user: User | null;
  loading: boolean;
  error: string | null;
  owner: boolean;
  emulator: boolean;
  signIn: () => Promise<void>;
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
    const unsubscribe = onAuthStateChanged(
      client.auth,
      (value) => {
        setUser(value);
        setLoading(false);
      },
      (e) => {
        setError(e.message);
        setLoading(false);
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  async function signIn() {
    const client = firebaseRuntime.client;
    if (!client) return;
    setError(null);
    try {
      if (client.config.emulator) {
        await checkEmulators();
        await signInToEmulator(client.auth);
      } else {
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
  return (
    <Context.Provider
      value={{
        user,
        loading,
        error,
        owner: !!ownerUid && user?.uid === ownerUid,
        emulator: firebaseRuntime.client?.config.emulator === true,
        signIn,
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
