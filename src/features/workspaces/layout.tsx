import { LanguagePicker, useT } from '@/i18n/language';
import { useMemo, useLayoutEffect, useState } from 'react';
import { Link, Outlet, useLocation, useParams } from 'react-router-dom';
import { X } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { Button } from '@/components/ui/button';
import { OfflineNotice } from '@/components/offline-notice';
import { ErrorMessage, Loading } from '@/components/feedback';
import { SpaceContext, personalSpace, type Space } from '@/data/space-context';
import { WorkspaceProvider } from '@/data/workspace-context';
import { workspaceSession } from '@/data/session';
import { type ScheduleNotice } from '@/data/repository';
import { useServerDocument } from '@/data/use-server-document';
import { useProfile } from '@/data/use-profile';
import { useRoster } from '@/data/use-roster';
import { defaultUsername } from '@/domain/profile';
import { useQueryUnion } from '@/data/use-query-data';
import { teamRef, memberRef, rosterQuery } from '@/data/access';
import {
  type Team,
  type TeamMember,
  teamRole,
  teamPermissions,
  accountId,
} from '@/domain/workspaces';
import { firebaseRuntime } from '@/lib/firebase';
import { useAuth } from '@/features/auth/auth-context';
import { Suspense } from 'react';

function Workspace({ space }: { space: Space }) {
  const t = useT();
  const { user, error } = useAuth();
  const client = firebaseRuntime.client!;
  const uid = user!.uid;
  const defaultName = defaultUsername(user!.email, uid);
  const teamId = space.team?.id ?? null;
  const [notice, setNotice] = useState<ScheduleNotice | null>(null);
  const session = useMemo(
    () =>
      workspaceSession(
        client.db,
        uid,
        teamId,
        () => client.auth.currentUser?.uid,
        setNotice,
        client.config.planningMode,
        defaultName,
      ),
    [client, uid, teamId, defaultName],
  );
  useLayoutEffect(() => session.mount(), [session]);
  const { repo } = session;
  const profile = useProfile(repo);
  const names = useRoster(repo, space.roster, profile.username);
  const { pathname } = useLocation();
  const directory = ['/accounts', '/journals', '/settings', repo.base + '/members'].includes(
    pathname.replace(/\/$/, ''),
  );
  return (
    <SpaceContext.Provider value={space.team ? { ...space, roster: names.roster } : space}>
      <AppShell repo={repo} username={profile.username}>
        <OfflineNotice />
        {error && <ErrorMessage>{error}</ErrorMessage>}
        {names.error && (
          <div role="alert" className="workspace-notice">
            {t('Some usernames could not be loaded. Account IDs are shown instead.')}
            <Button type="button" variant="outline" onClick={names.retry}>
              {t('Retry')}
            </Button>
          </div>
        )}
        {space.team?.archived && (
          <p className="workspace-notice">
            {t('Archived team · Read only')}
            {space.permissions.archive && (
              <Link className="text-link" to={repo.base + '/members'}>
                {t('Manage team')}
              </Link>
            )}
          </p>
        )}
        {notice && (
          <div role={notice.failed ? 'alert' : 'status'} className="workspace-notice">
            <span>{t.message(notice.message)}</span>
            <Link
              className="text-link"
              to={repo.base + '/gantt/' + encodeURIComponent(notice.epicId)}
            >
              {t('Open Gantt')}
            </Link>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('Dismiss schedule notice')}
              onClick={() => setNotice(null)}
            >
              <X />
            </Button>
          </div>
        )}
        <WorkspaceProvider repository={repo} directory={directory}>
          <Suspense fallback={<Loading label={t('Opening your workspace…')} />}>
            <Outlet context={profile} />
          </Suspense>
        </WorkspaceProvider>
      </AppShell>
    </SpaceContext.Provider>
  );
}

function TeamUnavailable({ message, retry }: { message?: string; retry?: () => void }) {
  const t = useT();
  const { logout } = useAuth();
  return (
    <div className="auth-page">
      <section className="auth-card panel">
        <h1>{t('Team unavailable')}</h1>
        <p>
          {t.message(message) ||
            t('You don’t have access to this team. Check the link or contact a team manager.')}
        </p>
        <Button asChild>
          <Link to="/dashboard">{t('Return to Personal')}</Link>
        </Button>
        {retry && (
          <Button variant="outline" onClick={retry}>
            {t('Retry')}
          </Button>
        )}
        <Button variant="ghost" onClick={() => void logout()}>
          {t('Sign out')}
        </Button>
      </section>
      <LanguagePicker />
    </div>
  );
}
function TeamGate({ id, uid, retry }: { id: string; uid: string; retry: () => void }) {
  const t = useT();
  const { db } = firebaseRuntime.client!;
  const current = useServerDocument<TeamMember>(memberRef(db, id, uid));
  const detail = useServerDocument<Team>(teamRef(db, id));
  const queries = useMemo(() => [rosterQuery(db, id)], [db, id]);
  const members = useQueryUnion<TeamMember & { id: string }>(queries);
  const team = detail.value,
    me = current.value;
  const error = detail.error || current.error || members.error;
  if (error)
    return (
      <TeamUnavailable
        message={current.error || detail.error || t('Could not load the team roster.')}
        retry={retry}
      />
    );
  if (!current.ready || !detail.ready || !members.ready)
    return <Loading label={t('Checking team access…')} />;
  if (
    !team ||
    team.id !== id ||
    me?.uid !== uid ||
    me.teamId !== id ||
    !members.items.some((m) => m.uid === uid)
  )
    return <TeamUnavailable retry={retry} />;
  const role = teamRole(team, me);
  return (
    <Workspace
      space={{
        team,
        roster: members.items,
        role,
        permissions: teamPermissions(
          role,
          team.archived,
          firebaseRuntime.client!.config.assignmentMode,
        ),
      }}
    />
  );
}
export function WorkspaceLayout() {
  const { teamId } = useParams();
  const { user } = useAuth();
  const [attempt, setAttempt] = useState(0);
  if (!teamId) return <Workspace key={user!.uid} space={personalSpace} />;
  if (
    firebaseRuntime.client?.config.accessMode !== 'teams' ||
    !accountId.safeParse(teamId).success ||
    teamId.trim() !== teamId
  )
    return <TeamUnavailable />;
  return (
    <TeamGate
      key={JSON.stringify([user!.uid, teamId, attempt])}
      id={teamId}
      uid={user!.uid}
      retry={() => setAttempt((n) => n + 1)}
    />
  );
}
