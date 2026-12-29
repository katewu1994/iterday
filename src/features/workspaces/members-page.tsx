import type { PlainMessage } from '@/i18n/translate';
import { useT } from '@/i18n/language';
import { useId, useMemo, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Archive, LogOut, Pencil, UserPlus, RotateCcw } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { useUnsavedChanges } from '@/lib/use-unsaved-changes';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Hint } from '@/components/hint';
import { ErrorMessage, Loading } from '@/components/feedback';
import { useWorkspace } from '@/data/workspace-context';
import { useSpace } from '@/data/space-context';
import { usePagedQueries } from '@/data/use-query-data';
import { useRelatedWorkspace } from '@/data/use-task-queries';
import { assignedToQuery, changeTeam, type TeamChange } from '@/data/access';
import {
  accountId,
  memberLabel,
  teamName,
  teamRole,
  type Team,
  type RosterMember,
} from '@/domain/workspaces';
import { statusLabels, type Task } from '@/domain/types';
import { taskHiddenReason } from '@/domain/selectors';
import { errorMessage } from '@/domain/validation';

const byId = (a: Task, b: Task) => a.id.localeCompare(b.id);
function Assignments({ uid }: { uid: string }) {
  const t = useT();
  const { data, repo } = useWorkspace();
  const queries = useMemo(() => [assignedToQuery(repo, uid)], [repo, uid]);
  const page = usePagedQueries<Task>(repo, queries, byId);
  const related = useRelatedWorkspace(repo, data, page.items);
  if (page.error)
    return (
      <>
        <ErrorMessage>{page.error}</ErrorMessage>
        <Button type="button" variant="outline" onClick={page.refresh}>
          {t('Retry')}
        </Button>
      </>
    );
  if (related.error) return <ErrorMessage>{related.error}</ErrorMessage>;
  if (!page.ready || !related.ready) return <Loading label={t('Checking assignments…')} />;
  if (!page.items.length) return <p className="muted">{t('No tasks assigned to this account.')}</p>;
  return (
    <section className="assignment-list">
      <h3>{t('Review existing assignments')}</h3>
      <ul>
        {page.items.map((task) => (
          <li key={task.id}>
            {task.title}{' '}
            <span className="badge">
              {t.label(taskHiddenReason(task, related.data) ?? statusLabels[task.status])}
            </span>
          </li>
        ))}
      </ul>
      {page.hasMore && (
        <Button type="button" variant="ghost" onClick={page.loadMore} disabled={page.loading}>
          {t('Load more assignments')}
        </Button>
      )}
    </section>
  );
}

const schema = z.object({ uid: z.string(), name: z.string() });
const addMemberDescription =
  'Enter an active account ID. They will have immediate access to {team} and its shared work.';
type Request = {
  baseline: Team;
  action: TeamChange;
  title: PlainMessage;
  description: PlainMessage | typeof addMemberDescription;
  target?: RosterMember;
  critical?: boolean;
};

function ChangeDialog({
  request,
  close,
  success,
}: {
  request: Request;
  close: () => void;
  success: (message: string, uid?: string) => void;
}) {
  const t = useT();
  const { repo } = useWorkspace();
  const navigate = useNavigate();
  const { action, baseline } = request;
  const { roster } = useSpace();
  const target = roster.find((m) => m.uid === request.target?.uid) ?? request.target;
  const fieldId = useId();
  const title = t(request.title);
  const description =
    request.description === addMemberDescription
      ? t(request.description, { team: baseline.name })
      : t(request.description);
  const [error, setError] = useState('');
  const receipt = useRef<{ input: string; op: string } | null>(null);
  const {
    register,
    handleSubmit,
    setError: fieldError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      uid: '',
      name: baseline.name,
    },
  });
  const submitted = useUnsavedChanges(isDirty || isSubmitting);
  const leaving = action.type === 'remove' && action.uid === repo.uid;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isSubmitting) close();
      }}
      title={request.critical ? t('{action}?', { action: title }) : title}
      description={baseline.name + ' · ' + description}
    >
      <form
        noValidate
        onSubmit={(event) =>
          void handleSubmit(async (values) => {
            setError('');
            let input = action;
            if (action.type === 'add') {
              const result = accountId.safeParse(values.uid);
              if (!result.success) {
                fieldError('uid', { message: 'Enter a valid account ID.' });
                return;
              }
              input = { type: 'add', uid: result.data };
            }
            if (action.type === 'rename') {
              const result = teamName.safeParse(values.name);
              if (!result.success) {
                fieldError('name', { message: 'Enter a team name up to 80 characters.' });
                return;
              }
              input = { type: 'rename', name: result.data };
            }

            const key = JSON.stringify(input);
            if (receipt.current?.input !== key) receipt.current = { input: key, op: repo.newId() };
            try {
              const result = await changeTeam(repo, baseline, input, receipt.current.op);
              submitted();
              if (leaving) {
                if (window.location.pathname === repo.base + '/members')
                  await navigate('/dashboard', { replace: true });
                return;
              }
              success(
                result === 'already-member'
                  ? 'Already a member. Their role is unchanged.'
                  : input.type === 'add'
                    ? 'Member added. They can now open this team.'
                    : 'Team updated.',
                input.type === 'add' ? input.uid : undefined,
              );
            } catch (e) {
              setError(
                input.type === 'add' &&
                  e &&
                  typeof e === 'object' &&
                  'code' in e &&
                  e.code === 'permission-denied'
                  ? 'Member not added. Check the ID, active account status and your team permissions.'
                  : errorMessage(e),
              );
            }
          })(event)
        }
      >
        {target && <p className="uid-display mb-4">{memberLabel(target)}</p>}
        {action.type === 'remove' && <Assignments uid={action.uid} />}
        {action.type === 'add' && (
          <label className="field" htmlFor={fieldId}>
            {t('Account ID')}
            <Input
              id={fieldId}
              {...register('uid')}
              aria-invalid={!!errors.uid || !!error}
              aria-describedby={
                errors.uid ? fieldId + '-error' : error ? fieldId + '-server-error' : undefined
              }
              autoComplete="off"
              maxLength={128}
              required
            />
            {errors.uid && (
              <span id={fieldId + '-error'} className="field-error" role="alert">
                {t.message(errors.uid.message)}
              </span>
            )}
          </label>
        )}
        {action.type === 'rename' && (
          <label className="field" htmlFor={fieldId}>
            {t('Team name')}
            <Input
              id={fieldId}
              {...register('name')}
              maxLength={80}
              required
              aria-invalid={!!errors.name}
              aria-describedby={errors.name ? fieldId + '-error' : undefined}
            />
            {errors.name && (
              <span className="field-error" role="alert" id={fieldId + '-error'}>
                {t.message(errors.name.message)}
              </span>
            )}
          </label>
        )}
        {error && (
          <div id={fieldId + '-server-error'}>
            <ErrorMessage>{error}</ErrorMessage>
          </div>
        )}
        <div className="form-actions flex-wrap">
          <Button
            data-safe-action={request.critical}
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={close}
          >
            {t('Cancel')}
          </Button>
          <Button
            type="submit"
            disabled={isSubmitting}
            variant={request.critical ? 'destructive' : 'default'}
          >
            {isSubmitting ? t('Saving…') : action.type === 'rename' ? t('Save') : title}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
export default function MembersPage() {
  const t = useT();
  const { repo } = useWorkspace();
  const { team, roster, role, permissions } = useSpace();
  const [request, setRequest] = useState<Request | null>(null);
  const [notice, setNotice] = useState<{ message: string; uid?: string }>();
  if (!team) return null;
  const owner = role === 'owner';
  const current = roster.find((m) => m.uid === repo.uid);
  const open = (
    action: TeamChange,
    title: Request['title'],
    description: Request['description'],
    target?: RosterMember,
    critical = false,
  ) => {
    setNotice(undefined);
    setRequest({ baseline: team, action, title, description, target, critical });
  };
  const remove = (member: RosterMember) =>
    open(
      { type: 'remove', uid: member.uid },
      member.uid === repo.uid ? 'Leave team' : 'Remove member',
      'Team access ends immediately. Tasks keep their assignee until reassigned or cleared. Private reviews stay in the author’s Personal history.',
      member,
      true,
    );
  return (
    <div className="management">
      <header className="page-header">
        <div>
          <h1>{t('Members')}</h1>
          <p className="muted">
            {team.name} ·{' '}
            {t(roster.length === 1 ? '{count} member' : '{count} members', {
              count: roster.length,
            })}
          </p>
        </div>
        {permissions.manage && (
          <Button
            onClick={() => open({ type: 'add', uid: '' }, 'Add member', addMemberDescription)}
          >
            <UserPlus /> {t('Add member')}
          </Button>
        )}
      </header>
      {notice && (
        <section className="panel">
          <p role="status">{t.message(notice.message)}</p>
          {notice.uid && <Assignments uid={notice.uid} />}
        </section>
      )}
      <section className="panel">
        <div className="heading-hint">
          <h2>{t('Team access')}</h2>
          <Hint>
            {t(
              'Members can manage tasks and schedules. Admins can also manage members and save baselines.',
            )}
          </Hint>
        </div>
        <ul className="management-list">
          {roster.map((member) => {
            const level = teamRole(team, member);
            const self = member.uid === repo.uid;
            const mayRemove =
              permissions.manage && !self && level !== 'owner' && (owner || level === 'member');
            return (
              <li key={member.uid}>
                <div>
                  <h3>
                    <bdi>{member.username ?? member.uid}</bdi>{' '}
                    {self && <span className="muted"> {t('· You')}</span>}
                  </h3>
                  <span className={'badge ' + (level === 'owner' ? 'accent' : '')}>
                    {t.label(level)}
                  </span>
                  {member.username && member.username !== member.uid && (
                    <small>
                      <bdi>{member.uid}</bdi>
                    </small>
                  )}
                </div>
                <div className="row flex-wrap">
                  {!self && permissions.transfer && (
                    <>
                      <Button
                        aria-label={t(
                          level === 'member' ? 'Make admin · {name}' : 'Make member · {name}',
                          { name: memberLabel(member) },
                        )}
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          open(
                            {
                              type: 'role',
                              uid: member.uid,
                              role: level === 'member' ? 'admin' : 'member',
                            },
                            level === 'member' ? 'Make admin' : 'Make member',
                            level === 'member'
                              ? 'Grant access to team settings, member management and saving new baselines.'
                              : 'Remove administrative permissions and keep project access.',
                            member,
                          )
                        }
                      >
                        {level === 'member' ? t('Make admin') : t('Make member')}
                      </Button>
                      <Button
                        aria-label={t('Transfer ownership to {name}', {
                          name: memberLabel(member),
                        })}
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          open(
                            { type: 'transfer', uid: member.uid },
                            'Transfer ownership',
                            'You will become a regular member. Only the new owner can transfer ownership again or permanently delete shared work.',
                            member,
                            true,
                          )
                        }
                      >
                        {t('Transfer ownership')}
                      </Button>
                    </>
                  )}
                  {mayRemove && (
                    <Button
                      aria-label={t('Remove {name}', { name: memberLabel(member) })}
                      size="sm"
                      variant="ghost"
                      className="text-[var(--danger)]"
                      onClick={() => remove(member)}
                    >
                      {t('Remove')}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="panel">
        <div className="heading-hint">
          <h2>{t('Team settings')}</h2>
          <Hint>
            {owner
              ? t('Transfer ownership before leaving the team.')
              : t('Leaving preserves your private reviews in Personal.')}
          </Hint>
        </div>
        <div className="row flex-wrap">
          {permissions.manage && (
            <Button
              variant="outline"
              onClick={() =>
                open(
                  { type: 'rename', name: team.name },
                  'Rename team',
                  'Update the team name for all members.',
                )
              }
            >
              <Pencil /> {t('Rename team')}
            </Button>
          )}
          {permissions.archive && (
            <Button
              variant="outline"
              onClick={() =>
                open(
                  { type: 'archive', archived: !team.archived },
                  team.archived ? 'Restore team' : 'Archive team',
                  team.archived
                    ? 'Allow members to edit shared work again.'
                    : 'Everyone keeps read access. Only the owner can restore this team.',
                  undefined,
                  !team.archived,
                )
              }
            >
              {team.archived ? (
                <>
                  <RotateCcw /> {t('Restore team')}
                </>
              ) : (
                <>
                  <Archive /> {t('Archive team')}
                </>
              )}
            </Button>
          )}
          {permissions.leave && current && (
            <Button variant="outline" onClick={() => remove(current)}>
              <LogOut /> {t('Leave team')}
            </Button>
          )}
        </div>
      </section>
      {request && (
        <ChangeDialog
          request={request}
          close={() => setRequest(null)}
          success={(message, uid) => {
            setRequest(null);
            setNotice({ message, uid });
          }}
        />
      )}
    </div>
  );
}
