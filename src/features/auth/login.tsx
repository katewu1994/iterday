import { LanguagePicker, useT } from '@/i18n/language';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ArrowLeft, ChevronDown, KeyRound, ShieldCheck } from 'lucide-react';
import { useAuth } from './auth-context';
import { TestAccountForm } from './test-login';
import type { TestLogin } from './test-credentials';
import './login.css';
import { firebaseRuntime } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Loading, ErrorMessage } from '@/components/feedback';

import { AccountId } from './account-id';
import { useServerDocument } from '@/data/use-server-document';
import { Repository } from '@/data/repository';
import { accessRef, accountExpired, changeAccount } from '@/data/access';
import { errorMessage } from '@/domain/validation';
import type { AccountAccess } from '@/domain/workspaces';
import { defaultUsername } from '@/domain/profile';

function AccountGate({
  uid,
  enabled,
  retry,
}: {
  uid: string;
  enabled: boolean;
  retry: () => void;
}) {
  const t = useT();
  const { error, logout, user } = useAuth();
  const client = firebaseRuntime.client!;
  const defaultName = defaultUsername(user?.email ?? null, uid);
  const repo = useMemo(
    () =>
      new Repository(
        client.db,
        uid,
        null,
        () => client.auth.currentUser?.uid === uid,
        undefined,
        client.config.planningMode,
        defaultName,
      ),
    [client, uid, defaultName],
  );
  const account = useServerDocument<AccountAccess>(enabled ? accessRef(client.db, uid) : null);
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState(false);
  const [request, setRequest] = useState<{ invitation: string; op: string }>();
  if (!account.ready) return <Loading label={t('Checking account access…')} />;
  const current = account.value;
  if (current?.status === 'active' && current.uid === uid) return <Outlet />;
  const invited = current?.status === 'invited' && !accountExpired(current);
  const suspended = current?.status === 'suspended';
  async function accept() {
    if (!current || pending) return;
    setFailure('');
    setPending(true);
    const op = request?.invitation === current.invitationId ? request.op : repo.newId();
    setRequest({ invitation: current.invitationId, op });
    try {
      await changeAccount(repo, uid, current, 'accept', op);
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="auth-page">
      <div className="brand">
        iterday<span>.</span>
      </div>
      <section className="auth-card panel">
        <ShieldCheck size={28} />
        <h1>
          {!enabled
            ? t('Access denied')
            : account.error
              ? t('Access unavailable')
              : suspended
                ? t('Account suspended')
                : invited
                  ? t('You’re invited')
                  : t('Awaiting approval')}
        </h1>
        <p className="muted">
          {!enabled
            ? t('Access is restricted to the site owner.')
            : account.error
              ? t('We couldn’t verify this account.')
              : suspended
                ? t('Contact the site owner to restore access. Your data is preserved.')
                : invited
                  ? client.config.accessMode === 'teams'
                    ? t(
                        'Accept this invitation to open your private Personal workspace and create teams.',
                      )
                    : t('Accept this invitation to open your private Personal workspace.')
                  : (current?.status === 'invited' ? t('This invitation has expired. ') : '') +
                    t(
                      'Share your account ID privately with the site owner to request access. This page updates automatically.',
                    )}
        </p>
        <AccountId uid={uid} />
        {(error || account.error || failure) && (
          <ErrorMessage>{error || account.error || failure}</ErrorMessage>
        )}
        {account.error && <Button onClick={retry}>{t('Retry')}</Button>}
        {invited && (
          <Button disabled={pending} onClick={() => void accept()}>
            {pending ? t('Opening…') : t('Accept invitation')}
          </Button>
        )}
        <Button variant="outline" onClick={() => void logout()}>
          {t('Sign out')}
        </Button>
      </section>
      <LanguagePicker />
    </div>
  );
}
export function RequireAccount() {
  const auth = useAuth();
  const location = useLocation();
  const [attempt, setAttempt] = useState(0);
  // A fresh sign-in follows its deep link. Signing out (even in another tab)
  // must not forward the previous account's selected team, task or review.
  const [entered, setEntered] = useState(false);
  if (auth.user && !entered) setEntered(true);
  if (auth.loading) return <Loading />;
  if (!auth.user)
    return (
      <Navigate
        to="/login"
        state={entered ? null : { from: location.pathname + location.search + location.hash }}
        replace
      />
    );
  if (auth.owner || auth.testLogin) return <Outlet />;
  const config = firebaseRuntime.client?.config;
  return (
    <AccountGate
      key={auth.user.uid + '-' + attempt}
      uid={auth.user.uid}
      enabled={!!config?.ownerUid && config.accessMode !== 'owner'}
      retry={() => setAttempt((n) => n + 1)}
    />
  );
}
export function LoginPage() {
  const t = useT();
  const auth = useAuth();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'choices' | 'password' | 'demo'>('choices');
  const title = useRef<HTMLHeadingElement>(null);
  const previousView = useRef(view);
  const localId = useId();
  const [id, setId] = useState('demo-');
  const emulator = auth.emulator;
  const passwordEnabled = !!firebaseRuntime.client?.config.testUid;
  useLayoutEffect(() => {
    // Announce the new heading before the first keystroke or autofill can land.
    if (previousView.current !== view) title.current?.focus();
    previousView.current = view;
  }, [view]);
  function changeView(next: typeof view) {
    auth.clearError();
    setView(next);
  }
  async function submit(input?: string | TestLogin) {
    if (busy) return;
    setBusy(true);
    try {
      await auth.signIn(input);
    } finally {
      setBusy(false);
    }
  }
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
  return (
    <div className="auth-page">
      <div className="brand">
        iterday<span>.</span>
      </div>
      <section className="auth-card panel login-card">
        <div className="login-heading">
          {view !== 'choices' && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('Back to sign-in options')}
              onClick={() => changeView('choices')}
              disabled={busy}
            >
              <ArrowLeft />
            </Button>
          )}
          <h1 ref={title} tabIndex={-1}>
            {view === 'password'
              ? t('Test account login')
              : view === 'demo'
                ? t('Local Google account')
                : t('Welcome to Iterday')}
          </h1>
        </div>
        {auth.error && view !== 'password' && <ErrorMessage>{auth.error}</ErrorMessage>}
        {!firebaseRuntime.client ? (
          <p>
            {t(
              'Local development: run npm run emulators and npm run dev. For cloud setup, follow README.md.',
            )}
          </p>
        ) : passwordEnabled && view === 'password' ? (
          <TestAccountForm busy={busy} submit={submit} />
        ) : emulator && view === 'demo' ? (
          <form
            className="test-login"
            onSubmit={(event) => {
              event.preventDefault();
              void submit(id.trim());
            }}
          >
            <div className="field">
              <label htmlFor={localId}>{t('Local account ID')}</label>
              <input
                className="field-input"
                id={localId}
                name="localId"
                value={id}
                onChange={(e) => setId(e.target.value)}
                required
                pattern={'demo-[a-z0-9_\\-]{1,50}'}
                maxLength={55}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
            <Button type="submit" disabled={busy}>
              {busy ? t('Signing in…') : t('Continue with local ID')}
            </Button>
          </form>
        ) : (
          <div className="login-options">
            <div className="login-primary">
              <Button type="button" disabled={busy} onClick={() => void submit()}>
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.6 12.2c0-.7-.1-1.4-.2-2.1H12v4h5.4a4.7 4.7 0 0 1-2 3.1v2.6h3.2c1.9-1.8 3-4.3 3-7.6ZM12 22c2.7 0 5-1 6.6-2.5l-3.2-2.6c-.9.6-2 .9-3.4.9a6 6 0 0 1-5.7-4.2H3v2.7A10 10 0 0 0 12 22ZM6.3 13.6a6 6 0 0 1 0-3.2V7.7H3a10 10 0 0 0 0 8.6l3.3-2.7ZM12 6.2c1.5 0 2.8.5 3.8 1.5l2.9-2.8A9.5 9.5 0 0 0 12 2a10 10 0 0 0-9 5.7l3.3 2.7A6 6 0 0 1 12 6.2Z"
                  />
                </svg>
                {busy
                  ? t('Signing in…')
                  : emulator
                    ? t('Continue as local owner')
                    : t('Continue with Google')}
              </Button>
              {emulator && (
                <Button
                  type="button"
                  size="icon"
                  title={t('Use another local account')}
                  aria-label={t('Use another local account')}
                  disabled={busy}
                  onClick={() => changeView('demo')}
                >
                  <ChevronDown />
                </Button>
              )}
            </div>
            {passwordEnabled && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => changeView('password')}
              >
                <KeyRound />
                {t('Sign in with a password')}
              </Button>
            )}
          </div>
        )}
        <div className="login-note">
          <ShieldCheck size={17} />
          <span>
            {view === 'password'
              ? t('Use the test account only. Never enter your Google password.')
              : emulator
                ? t('Emulator mode · simulated Google identity · local data only')
                : passwordEnabled
                  ? t('Only existing accounts can sign in.')
                  : firebaseRuntime.client?.config.accessMode === 'owner'
                    ? t('A private workspace. Access is restricted to the owner.')
                    : t('Access by invitation. Your personal projects stay private.')}
          </span>
        </div>
      </section>
      <LanguagePicker />
    </div>
  );
}
