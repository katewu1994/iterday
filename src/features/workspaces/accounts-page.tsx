import { useT } from '@/i18n/language';
import { useMemo, useState, useRef } from 'react';
import { Navigate } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { useUnsavedChanges } from '@/lib/use-unsaved-changes';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ErrorMessage, Loading } from '@/components/feedback';
import { ConflictError } from '@/data/conflict';
import { useWorkspace } from '@/data/workspace-context';
import { usePagedQueries } from '@/data/use-query-data';
import { accountExpired, accountsQuery, changeAccount, type AccountAction } from '@/data/access';
import { accountId, type AccountAccess } from '@/domain/workspaces';
import { errorMessage } from '@/domain/validation';
import { formatEventTime } from '@/domain/dates';
import { firebaseRuntime } from '@/lib/firebase';
import { useAuth } from '@/features/auth/auth-context';

const schema = z.object({ uid: accountId });
const labels = {
  invite: 'Renew invitation',
  suspend: 'Suspend account',
  revoke: 'Revoke invitation',
  resume: 'Restore access',
} as const;
type Action = Exclude<AccountAction, 'accept'>;
type Row = AccountAccess & { id: string };
const recent = (a: Row, b: Row) =>
  b.updatedAt.toMillis() - a.updatedAt.toMillis() || b.uid.localeCompare(a.uid);
const detail = {
  invite: 'Only this account can accept the new invitation. It expires in seven days.',
  suspend:
    'The account will lose access to Personal and all teams. Its data stays in place. Transfer any team ownership first to avoid locking owner controls.',
  resume: 'Access to Personal and existing team memberships will resume.',
  revoke: 'The current invitation will no longer work.',
} as const;

function Directory() {
  const t = useT();
  const { repo } = useWorkspace();
  const queries = useMemo(() => [accountsQuery(repo.db)], [repo]);
  const page = usePagedQueries<Row>(repo, queries, recent);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { uid: '' },
  });
  const [confirmation, setConfirmation] = useState<{ account: Row; action: Action }>();
  const [feedback, setFeedback] = useState<{ uid: string; action: Action }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useUnsavedChanges(busy || isDirty);
  const request = useRef<{ key: string; id: string } | null>(null);
  async function act(uid: string, previous: Row | null, action: Action) {
    if (busy) return;
    setError('');
    setFeedback(undefined);
    if (uid === repo.uid) {
      setError('The site owner already has access and cannot be suspended.');
      return;
    }
    const key = JSON.stringify([uid, previous?.lastOperationId, action]);
    if (request.current?.key !== key) request.current = { key, id: repo.newId() };
    setBusy(true);
    try {
      await changeAccount(repo, uid, previous, action, request.current.id);
      request.current = null;
      setFeedback({ uid, action });
      if (!previous) reset({ uid: '' });
      setConfirmation(undefined);
    } catch (e) {
      setError(
        !previous && e instanceof ConflictError
          ? 'An entry for this ID already exists. Manage it in the list.'
          : errorMessage(e),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="management">
      <header className="page-header">
        <div>
          <h1>{t('Accounts')}</h1>
          <p className="muted">
            {t('Approve access to Iterday. Team membership is managed separately.')}
          </p>
        </div>
      </header>
      <section className="panel">
        <h2>{t('Invite an account')}</h2>
        <p className="panel-subtitle">
          {t(
            'Verify the person and their account ID privately. Invitations appear at sign-in and expire after seven days.',
          )}
        </p>
        <form
          noValidate
          className="inline-form"
          onSubmit={(event) => void handleSubmit(({ uid }) => act(uid, null, 'invite'))(event)}
        >
          <label>
            {t('Account ID')}
            <Input
              {...register('uid')}
              aria-invalid={!!errors.uid || !!(!confirmation && error)}
              aria-describedby={
                errors.uid
                  ? 'account-input-error'
                  : !confirmation && error
                    ? 'invitation-error'
                    : undefined
              }
              autoComplete="off"
              required
              maxLength={128}
            />
          </label>
          <Button type="submit" disabled={busy}>
            <UserPlus /> {t('Invite account')}
          </Button>
        </form>
        {errors.uid && (
          <p id="account-input-error" className="field-error" role="alert">
            {t.message(errors.uid.message)}
          </p>
        )}
        {!confirmation && error && (
          <div id="invitation-error">
            <ErrorMessage>{error}</ErrorMessage>
          </div>
        )}
        {feedback && (
          <p className="form-result" role="status">
            {feedback.action === 'invite'
              ? t('Invitation ready for {id}. They can accept at sign-in.', { id: feedback.uid })
              : feedback.uid +
                ' · ' +
                {
                  revoke: t('Invitation revoked'),
                  suspend: t('Account suspended'),
                  resume: t('Access restored'),
                }[feedback.action]}
          </p>
        )}
      </section>
      <section className="panel">
        <h2>{t('Account access')}</h2>
        {page.error ? (
          <>
            <ErrorMessage>{page.error}</ErrorMessage>
            <Button variant="outline" onClick={page.refresh}>
              {t('Retry')}
            </Button>
          </>
        ) : !page.ready ? (
          <Loading label={t('Loading accounts…')} />
        ) : !page.items.length ? (
          <p className="muted">{t('No invitations yet.')}</p>
        ) : (
          <ul className="management-list">
            {page.items.map((account) => {
              const actions: Action[] =
                account.status === 'active'
                  ? ['suspend']
                  : account.status === 'suspended'
                    ? ['resume']
                    : account.status === 'revoked'
                      ? ['invite']
                      : ['invite', 'revoke'];
              return (
                <li key={account.uid}>
                  <div>
                    <h3>{account.uid}</h3>
                    <span className="badge">
                      {t.label(accountExpired(account) ? 'expired' : account.status)}
                    </span>
                    {account.status === 'invited' && !accountExpired(account) && (
                      <small>
                        {t('Expires')} {formatEventTime(account.expiresAt.toDate(), t.lang)}{' '}
                        {t('JST')}
                      </small>
                    )}
                  </div>
                  <div className="row flex-wrap">
                    {actions.map((action) => (
                      <Button
                        type="button"
                        key={action}
                        aria-label={t(labels[action]) + ' · ' + account.uid}
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          setError('');
                          setConfirmation({ account, action });
                        }}
                      >
                        {t(labels[action])}
                      </Button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {page.hasMore && (
          <Button type="button" variant="ghost" onClick={page.loadMore} disabled={page.loading}>
            {t('Load more accounts')}
          </Button>
        )}
      </section>
      {confirmation && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) {
              setError('');
              setConfirmation(undefined);
            }
          }}
          title={
            confirmation.action === 'revoke'
              ? t('Revoke invitation?')
              : t('{action}?', { action: t(labels[confirmation.action]) })
          }
          description={t(detail[confirmation.action])}
        >
          <p className="uid-display">{confirmation.account.uid}</p>
          {error && <ErrorMessage>{error}</ErrorMessage>}
          <div className="form-actions">
            <Button
              data-safe-action
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setError('');
                setConfirmation(undefined);
              }}
            >
              {t('Cancel')}
            </Button>
            <Button
              disabled={busy}
              variant={
                ['revoke', 'suspend'].includes(confirmation.action) ? 'destructive' : 'default'
              }
              onClick={() =>
                void act(confirmation.account.uid, confirmation.account, confirmation.action)
              }
            >
              {t(labels[confirmation.action])}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
export default function AccountsPage() {
  const { owner } = useAuth();
  if (!owner || firebaseRuntime.client?.config.accessMode === 'owner')
    return <Navigate to="/dashboard" replace />;
  return <Directory />;
}
