import { useT } from '@/i18n/language';
import { useId, useMemo, useState, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, ChevronsUpDown, Plus, Settings, UserRound, UsersRound } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useSpace } from '@/data/space-context';
import type { Repository } from '@/data/repository';
import { createTeam, membershipsQuery, teamRef } from '@/data/access';
import { useServerDocument } from '@/data/use-server-document';
import { usePagedQueries } from '@/data/use-query-data';
import { type Team, type TeamMember, teamRole, teamName } from '@/domain/workspaces';
import { errorMessage } from '@/domain/validation';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { ErrorMessage, Loading } from '@/components/feedback';
import { AccountId } from '@/features/auth/account-id';
import { useAuth } from '@/features/auth/auth-context';
import { confirmDiscard, useUnsavedChanges } from '@/lib/use-unsaved-changes';
import { firebaseRuntime } from '@/lib/firebase';

const schema = z.object({ name: teamName });
function CreateTeam({
  repo,
  close,
  submitting,
}: {
  repo: Repository;
  close: () => void;
  submitting: (saving: boolean) => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const nameId = useId();
  const request = useRef<{ name: string; id: string } | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { name: '' },
  });
  const [error, setError] = useState('');
  const submitted = useUnsavedChanges(isSubmitting || isDirty);
  return (
    <form
      noValidate
      onSubmit={(event) =>
        void handleSubmit(async ({ name }) => {
          if (request.current?.name !== name) request.current = { name, id: repo.newId() };
          setError('');
          submitting(true);
          try {
            const id = await createTeam(repo, name, request.current.id);
            repo.assertCurrent();
            submitted();
            close();
            await navigate('/t/' + id + '/members');
          } catch (e) {
            setError(errorMessage(e));
          } finally {
            submitting(false);
          }
        })(event)
      }
    >
      <label className="field" htmlFor={nameId}>
        {t('Team name')}
        <input
          id={nameId}
          className="field-input"
          required
          maxLength={80}
          aria-invalid={!!errors.name}
          aria-describedby={errors.name ? nameId + '-error' : undefined}
          {...register('name')}
        />
        {errors.name && (
          <span role="alert" className="field-error" id={nameId + '-error'}>
            {t.message(errors.name.message)}
          </span>
        )}
      </label>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <div className="form-actions">
        <Button type="button" disabled={isSubmitting} variant="outline" onClick={close}>
          {t('Cancel')}
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? t('Creating…') : t('Create team')}
        </Button>
      </div>
    </form>
  );
}
type Membership = TeamMember & { id: string };
const byRecent = (a: Membership, b: Membership) =>
  b.joinedAt.toMillis() - a.joinedAt.toMillis() || a.teamId.localeCompare(b.teamId);
const teamKey = (m: Membership) => m.teamId;

function TeamLink({
  repo,
  member,
  close,
}: {
  repo: Repository;
  member: Membership;
  close: () => void;
}) {
  const t = useT();
  const { ready, error, value } = useServerDocument<Team>(teamRef(repo.db, member.teamId));
  if (!ready) return <p className="muted">{t('Loading team…')}</p>;
  if (error || !value)
    return (
      <p role="status">
        {t('Team unavailable ·')} {member.teamId}
      </p>
    );
  const selected = value.id === repo.teamId;
  return (
    <Link
      className="space-option"
      to={'/t/' + encodeURIComponent(value.id) + '/dashboard'}
      aria-current={selected ? 'true' : undefined}
      onClick={close}
    >
      <UsersRound size={18} />
      <span>
        {value.name}
        <small>
          {t.label(teamRole(value, member))}
          {value.archived ? t(' · Archived') : ''}
        </small>
      </span>
      {selected && <Check size={18} />}
    </Link>
  );
}

function Memberships({ repo, close }: { repo: Repository; close: () => void }) {
  const t = useT();
  const queries = useMemo(() => [membershipsQuery(repo.db, repo.uid)], [repo]);
  const pages = usePagedQueries<Membership>(repo, queries, byRecent, 25, teamKey);
  if (pages.error)
    return (
      <>
        <ErrorMessage>{pages.error}</ErrorMessage>
        <Button variant="outline" onClick={pages.refresh}>
          {t('Retry')}
        </Button>
      </>
    );
  if (!pages.ready) return <Loading label={t('Finding your teams…')} />;
  return (
    <>
      {pages.items.map((member) => (
        <TeamLink key={member.teamId} repo={repo} member={member} close={close} />
      ))}
      {pages.hasMore && (
        <Button variant="ghost" disabled={pages.loading} onClick={pages.loadMore}>
          {t('Load more teams')}
        </Button>
      )}
    </>
  );
}

export function SpaceSwitcher({ repo, username }: { repo: Repository; username: string | null }) {
  const t = useT();
  const settingsId = useId();
  const { team } = useSpace();
  const { logout, user, testLogin } = useAuth();
  const account = testLogin ? repo.defaultName : user?.email;
  const enabled = firebaseRuntime.client?.config.accessMode === 'teams';
  const [view, setView] = useState<'switch' | 'create' | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => setView(null);
  return (
    <>
      <button
        type="button"
        className="space-picker"
        aria-haspopup="dialog"
        aria-label={t('Workspaces · {name}', { name: team?.name ?? t('Personal') })}
        onClick={() => setView('switch')}
      >
        {team ? <UsersRound size={16} /> : <UserRound size={16} />}
        <span>{team?.name ?? t('Personal')}</span>
        <ChevronsUpDown size={15} />
      </button>
      <Dialog
        open={!!view}
        onOpenChange={(open) => {
          if (!open && !busy) close();
        }}
        title={view === 'create' ? t('Create team') : t('Workspaces')}
        description={
          view === 'create'
            ? t('Start with an empty team. Your personal projects and reviews stay private.')
            : undefined
        }
      >
        {view === 'create' ? (
          <CreateTeam repo={repo} close={close} submitting={setBusy} />
        ) : (
          view === 'switch' && (
            <div className="stack">
              <div className="space-list">
                <Link
                  className="space-option"
                  to="/dashboard"
                  aria-current={!team ? 'true' : undefined}
                  onClick={close}
                >
                  <UserRound size={18} />
                  <span>
                    {t('Personal')}
                    <small>{testLogin ? t('Test account') : t('Only you')}</small>
                  </span>
                  {!team && <Check size={18} />}
                </Link>
                {enabled && <Memberships repo={repo} close={close} />}
              </div>
              {enabled && (
                <Button type="button" variant="outline" onClick={() => setView('create')}>
                  <Plus /> {t('Create team')}
                </Button>
              )}
              <div className="account-section">
                <Link
                  className="space-option"
                  to="/settings"
                  onClick={close}
                  aria-labelledby={settingsId}
                  aria-describedby={settingsId + '-identity'}
                >
                  <Settings size={18} aria-hidden="true" />
                  <span id={settingsId + '-identity'}>
                    {username ? <bdi>{username}</bdi> : t('Your account')}
                    {account && account !== username && (
                      <small>
                        <bdi>{account}</bdi>
                      </small>
                    )}
                  </span>
                  <span id={settingsId} className="text-link">
                    {t('Settings')}
                  </span>
                </Link>
                {enabled && (
                  <p className="muted text-xs">
                    {t('To join a team, share your account ID with its owner or admin.')}
                  </p>
                )}
                {(!testLogin || enabled) && <AccountId uid={repo.uid} />}
                <Button
                  type="button"
                  variant="ghost"
                  onClick={async () => {
                    if (!confirmDiscard(t)) return;
                    await logout();
                  }}
                >
                  {t('Switch account')}
                </Button>
              </div>
            </div>
          )
        )}
      </Dialog>
    </>
  );
}
