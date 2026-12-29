import { useT } from '@/i18n/language';
import { UserRound, UserRoundMinus } from 'lucide-react';
import { useSpace } from '@/data/space-context';
import { type AssigneeFilter, memberLabel } from '@/domain/workspaces';

export function AssigneeSelect({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (uid: string | null) => void;
}) {
  const t = useT();
  const { team, roster, permissions } = useSpace();
  if (!team) return null;
  return (
    <div className="field">
      <label htmlFor="task-assignee">{t('Assignee')}</label>
      <select
        className="field-input"
        id="task-assignee"
        disabled={!permissions.assign}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">{t('Unassigned')}</option>
        {value && !roster.some((m) => m.uid === value) && (
          <option value={value}>
            {t('Former member ·')} {value}
          </option>
        )}
        {roster.map((m) => (
          <option key={m.uid} value={m.uid}>
            {memberLabel(m)}
          </option>
        ))}
      </select>
      {!permissions.assign && (
        <small className="muted">{t('Assignment changes are disabled in this workspace.')}</small>
      )}
    </div>
  );
}
export function AssigneePicker({
  value,
  onChange,
}: {
  value: AssigneeFilter;
  onChange: (value: AssigneeFilter) => void;
}) {
  const t = useT();
  const { team } = useSpace();
  if (!team) return null;
  return (
    <select
      className="filter-select"
      aria-label={t('Filter by assignee')}
      value={value}
      onChange={(e) => onChange(e.target.value as AssigneeFilter)}
    >
      <option value="all">{t('All assignees')}</option>
      <option value="mine">{t('Assigned to me')}</option>
      <option value="unassigned">{t('Unassigned')}</option>
    </select>
  );
}
export function Assignee({ uid }: { uid?: string | null }) {
  const t = useT();
  const { team, roster } = useSpace();
  if (!team) return null;
  const member = roster.find((m) => m.uid === uid);
  const label = !uid
    ? t('Unassigned')
    : member
      ? (member.username ?? member.uid)
      : t('Former member');
  return (
    <span className="assignee" title={uid && uid !== label ? label + ' · ' + uid : label}>
      {uid ? <UserRound size={13} /> : <UserRoundMinus size={13} />}
      <span dir="auto">{label}</span>
    </span>
  );
}
