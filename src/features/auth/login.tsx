import { useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from './auth-context';
import { firebaseRuntime } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Loading, ErrorMessage } from '@/components/feedback';

export function RequireOwner() {
  const auth = useAuth();
  const location = useLocation();
  if (auth.loading) return <Loading />;
  if (!auth.user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  if (!auth.owner)
    return (
      <div className="auth-page">
        <div className="auth-card panel">
          <ShieldCheck size={28} />
          <h1>Access denied</h1>
          <p className="muted">This private workspace is available to its owner only.</p>
          <p>Your Firebase UID:</p>
          <code className="uid-display">{auth.user.uid}</code>
          <p className="muted">
            If you are setting up Iterday, use this UID in your local configuration and prepared
            Security Rules.
          </p>
          {auth.error && <ErrorMessage>{auth.error}</ErrorMessage>}
          <Button onClick={() => void auth.logout()}>Sign out</Button>
        </div>
      </div>
    );
  return <Outlet />;
}
export function LoginPage() {
  const auth = useAuth();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  if (auth.loading) return <Loading />;
  if (auth.user) {
    const from = (location.state as { from?: string } | null)?.from;
    return (
      <Navigate
        to={
          from?.startsWith('/') && !from.startsWith('//') && from !== '/login' ? from : '/dashboard'
        }
        replace
      />
    );
  }
  const emulator = firebaseRuntime.client?.config.emulator;
  return (
    <div className="auth-page">
      <div className="brand">
        iterday<span>.</span>
      </div>
      <section className="auth-card panel">
        <h2>Welcome to Iterday</h2>
        {auth.error && <ErrorMessage>{auth.error}</ErrorMessage>}
        {firebaseRuntime.client ? (
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await auth.signIn();
              } finally {
                setBusy(false);
              }
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.6 12.2c0-.7-.1-1.4-.2-2.1H12v4h5.4a4.7 4.7 0 0 1-2 3.1v2.6h3.2c1.9-1.8 3-4.3 3-7.6ZM12 22c2.7 0 5-1 6.6-2.5l-3.2-2.6c-.9.6-2 .9-3.4.9a6 6 0 0 1-5.7-4.2H3v2.7A10 10 0 0 0 12 22ZM6.3 13.6a6 6 0 0 1 0-3.2V7.7H3a10 10 0 0 0 0 8.6l3.3-2.7ZM12 6.2c1.5 0 2.8.5 3.8 1.5l2.9-2.8A9.5 9.5 0 0 0 12 2a10 10 0 0 0-9 5.7l3.3 2.7A6 6 0 0 1 12 6.2Z"
              />
            </svg>
            {busy ? 'Signing in…' : emulator ? 'Continue as local owner' : 'Continue with Google'}
          </Button>
        ) : (
          <p>
            Local development: run <code>npm run emulators</code> and{' '}
            <code>npm run dev:emulator</code>. For cloud setup, follow README.md.
          </p>
        )}
        <div className="login-note">
          <ShieldCheck size={17} />
          <span>
            {emulator
              ? 'Emulator mode · simulated Google identity · local data only'
              : 'A private workspace. Access is restricted to the owner.'}
          </span>
        </div>
      </section>
    </div>
  );
}
