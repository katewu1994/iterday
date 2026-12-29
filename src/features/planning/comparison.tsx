import type { Translate } from '@/i18n/translate';
import { useT } from '@/i18n/language';
import { useState } from 'react';
import { formatInTimeZone } from 'date-fns-tz';
import { Link } from 'react-router-dom';
import { TIME_ZONE, todayKey } from '@/domain/dates';
import {
  baselineProgress,
  type Baseline,
  type BaselineItem,
  type Comparison,
  type ComparisonRow,
} from '@/domain/baselines';
import { useWorkspace } from '@/data/workspace-context';
import { useComparison, useEpicGraph, useVersion, useVersions } from '@/data/use-planning';
import type { Epic } from '@/domain/types';
import { Hint } from '@/components/hint';
import { Loading, ErrorMessage } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import './planning.css';

export function savedTime(version: Baseline, t: Translate) {
  const pattern = t.lang === 'ja' ? 'yyyy年M月d日 HH:mm:ss' : 'MMM d, yyyy · HH:mm:ss';
  return formatInTimeZone(version.createdAt.toDate(), TIME_ZONE, pattern) + ' ' + t('JST');
}
export function versionLabel(version: Baseline, t: Translate) {
  return version.name + ' · ' + savedTime(version, t);
}
export function signed(value: number) {
  return value > 0 ? '+' + value : String(value);
}
export function Delta({ days }: { days: number | null }) {
  const t = useT();
  return days === null ? (
    <span className="muted" title={t('A date is missing')}>
      —
    </span>
  ) : (
    <span className={'variance ' + (days > 0 ? 'late' : days < 0 ? 'early' : 'muted')}>
      {t('{days}d', { days: signed(days) })}
    </span>
  );
}
export function RetryMessage({ message, retry }: { message: string; retry: () => void }) {
  const t = useT();
  return (
    <div>
      <ErrorMessage>{message}</ErrorMessage>
      <Button type="button" variant="outline" onClick={retry}>
        {t('Retry')}
      </Button>
    </div>
  );
}
export function VersionInfo({ version, historical }: { version: Baseline; historical: boolean }) {
  const t = useT();
  return (
    <div className="version-meta">
      <p>
        {historical && version.epicTitle + ' · '}
        {t('{count} tasks · {unscheduled} unscheduled', {
          count: version.taskCount,
          unscheduled: version.unscheduledCount,
        })}{' '}
        · {t('Saved by')} {version.createdBy}
      </p>
      {version.reason && <p>{version.reason}</p>}
    </div>
  );
}
export function ScopeSummary({ result }: { result: Comparison }) {
  const t = useT();
  const { scope, original, current, live } = result;
  const changed = scope.added + scope.moved + scope.archived + scope.deleted + scope.removed;
  const unscheduled = result.rows.filter((r) => r.before && !r.before.plannedFinishDate).length;
  return (
    <div className="scope-metrics">
      <div>
        <h3>{t('Task scope')}</h3>
        <strong>
          {original} → {current} <small>({signed(current - original)})</small>
        </strong>
        <p hidden={!changed}>
          {live
            ? t('{count} added · {moved} moved · {archived} archived · {deleted} deleted', {
                count: scope.added,
                moved: scope.moved,
                archived: scope.archived,
                deleted: scope.deleted,
              })
            : t('{count} added · {removed} removed', {
                count: scope.added,
                removed: scope.removed,
              })}
        </p>
      </div>
      <div>
        <h3>{t('Target finish')}</h3>
        <strong>
          {result.originalFinish ?? '—'} → {result.currentFinish ?? '—'}{' '}
          <Delta days={result.targetDelta} />
        </strong>
        <p hidden={!unscheduled && !result.unscheduled}>
          {t(
            live
              ? '{original} originally unscheduled · {compared} now'
              : '{original} originally unscheduled · {compared} in comparison',
            {
              original: unscheduled,
              compared: result.unscheduled,
            },
          )}
        </p>
      </div>
    </div>
  );
}

function planOrder(a: BaselineItem, b: BaselineItem) {
  const byStart = (a.plannedStartDate ?? '~').localeCompare(b.plannedStartDate ?? '~');
  return (
    byStart ||
    a.storyTitle.localeCompare(b.storyTitle) ||
    a.title.localeCompare(b.title) ||
    a.id.localeCompare(b.id)
  );
}

function Dates({
  start,
  end,
  startDelta,
  endDelta,
  empty,
  absent = false,
  workdays,
}: {
  start?: string | null;
  end?: string | null;
  startDelta?: number | null;
  endDelta?: number | null;
  empty: string;
  absent?: boolean;
  workdays?: number | null;
}) {
  const t = useT();
  if (absent || (!start && !end)) return <span className="muted">{empty}</span>;
  return (
    <div className="comparison-dates">
      <div>
        <small>{t('Start')}</small> {start ?? '—'}{' '}
        {start && startDelta !== undefined && <Delta days={startDelta} />}
      </div>
      <div>
        <small>{t('Finish')}</small> {end ?? '—'}{' '}
        {end && endDelta !== undefined && <Delta days={endDelta} />}
      </div>
      {workdays != null && (
        <small className="muted">
          {t(workdays === 1 ? '{days} workday' : '{days} workdays', { days: workdays })}
        </small>
      )}
      {(!start || !end) && <small className="muted">{empty}</small>}
    </div>
  );
}
function RowName({ row }: { row: ComparisonRow }) {
  const t = useT();
  const label = (row.after ?? row.before)!;
  return (
    <>
      <span>{label.title}</span>
      <small>{label.storyTitle}</small>
      {row.before &&
        row.after &&
        (row.before.title !== label.title ||
          row.before.storyId !== label.storyId ||
          row.before.storyTitle !== label.storyTitle) && (
          <small>
            {t('Originally')} {row.before.storyTitle} / {row.before.title}
          </small>
        )}
      {row.change !== 'kept' && <span className="badge">{t.label(row.change)}</span>}
    </>
  );
}

export function ComparisonTable({
  result,
  base,
  target,
}: {
  result: Comparison;
  base: string;
  target: string;
}) {
  const t = useT();
  const [onlyChanges, setOnlyChanges] = useState(false);
  const rows = result.rows
    .filter(
      (r) =>
        !onlyChanges ||
        r.change !== 'kept' ||
        r.before?.plannedStartDate !== r.after?.plannedStartDate ||
        r.before?.plannedFinishDate !== r.after?.plannedFinishDate ||
        r.before?.title !== r.after?.title ||
        r.before?.storyId !== r.after?.storyId ||
        r.before?.durationWorkdays !== r.after?.durationWorkdays ||
        r.before?.storyTitle !== r.after?.storyTitle ||
        !!r.actualStartDelta ||
        !!r.actualFinishDelta,
    )
    .sort((a, b) => planOrder((a.before ?? a.after)!, (b.before ?? b.after)!));
  return (
    <section className="comparison">
      <div className="section-toolbar">
        <div className="heading-hint">
          <h2>{t('Task variance')}</h2>
          <Hint>
            {t(
              'Calendar days against {name} · + later, − earlier. A dash means a required date is missing.',
              { name: base },
            )}{' '}
            {result.live ? t('Actual dates use JST.') : ''}
          </Hint>
        </div>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={onlyChanges}
            onChange={(e) => setOnlyChanges(e.target.checked)}
          />{' '}
          {t('Changes only')}
        </label>
      </div>
      {!rows.length ? (
        <p className="muted">{t('No differences in task plans, names or scope.')}</p>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label={t('Task variance')}>
          <table className="variance-table">
            <caption className="sr-only">
              {t('{name} compared with {other}, start and finish dates', {
                name: base,
                other: target,
              })}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t('Task / Story')}</th>
                <th scope="col">{t('Baseline · {name}', { name: base })}</th>
                <th scope="col">{t('Plan · {name}', { name: target })}</th>
                {result.live && <th scope="col">{t('Actual')}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row">
                    <RowName row={r} />
                  </th>
                  <td data-heading={t('Baseline · {name}', { name: base })}>
                    <Dates
                      workdays={r.before?.durationWorkdays}
                      start={r.before?.plannedStartDate}
                      end={r.before?.plannedFinishDate}
                      absent={!r.before}
                      empty={r.before ? t('Unscheduled') : t('Outside baseline')}
                    />
                  </td>
                  <td data-heading={t('Plan · {name}', { name: target })}>
                    <Dates
                      workdays={r.after?.durationWorkdays}
                      start={r.after?.plannedStartDate}
                      end={r.after?.plannedFinishDate}
                      startDelta={r.plannedStartDelta}
                      endDelta={r.plannedFinishDelta}
                      absent={!r.after}
                      empty={r.after ? t('Unscheduled') : t('Outside scope')}
                    />
                  </td>
                  {result.live && (
                    <td data-heading={t('Actual')}>
                      <Dates
                        start={r.actualStart}
                        end={r.actualFinish}
                        startDelta={r.actualStartDelta}
                        endDelta={r.actualFinishDelta}
                        absent={r.change === 'moved' || r.change === 'deleted'}
                        empty={
                          r.change === 'moved' || r.change === 'deleted'
                            ? t('Outside Epic')
                            : !r.actualFinish
                              ? t('No completion recorded')
                              : t('First start unknown')
                        }
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function SnapshotTable({ items }: { items: BaselineItem[] }) {
  const t = useT();
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label={t('Saved plan')}>
      <table className="variance-table">
        <caption className="sr-only">{t('Saved task dates and durations')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('Task / Story')}</th>
            <th scope="col">{t('Planned dates')}</th>
            <th scope="col">{t('Workdays')}</th>
          </tr>
        </thead>
        <tbody>
          {[...items].sort(planOrder).map((item) => (
            <tr key={item.id}>
              <th scope="row">
                {item.title}
                <small>{item.storyTitle}</small>
              </th>
              <td data-heading={t('Planned dates')}>
                <Dates
                  start={item.plannedStartDate}
                  end={item.plannedFinishDate}
                  empty={t('Unscheduled')}
                />
              </td>
              <td data-heading={t('Workdays')}>{item.durationWorkdays ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ProgressNumbers({
  result,
  header,
  through,
  from,
}: {
  result: Comparison;
  header: Baseline;
  through: string;
  from?: string;
}) {
  const t = useT();
  const progress = baselineProgress(result, through, from);
  const saved = todayKey(header.createdAt.toDate());
  return (
    <div className="progress-snapshot">
      <div className="heading-hint">
        <h3>
          {from ? t('Weekly progress') : t('Progress through {date}', { date: through })} ·{' '}
          {header.name}
        </h3>
        <Hint>
          {t(
            'Based on {count} original tasks with a finish date. Actuals count completed work still in this Epic, including archived tasks. Reopening or moving a task changes these totals.',
            { count: progress.total },
          )}
        </Hint>
      </div>
      {from && saved >= from && (
        <p className="period-note">
          {saved > through
            ? t('Retrospective comparison. This version was saved after the week ended.')
            : t('This version was saved during the selected week.')}
        </p>
      )}
      <dl className="progress-grid">
        <div>
          <dt>{t('Planned')}</dt>
          <dd>{progress.planned}</dd>
        </div>
        <div>
          <dt>{t('Actual')}</dt>
          <dd>{progress.actual}</dd>
        </div>
        <div>
          <dt>{t('Difference')}</dt>
          <dd>{signed(progress.difference)}</dd>
        </div>
      </dl>
      {progress.outstanding.length > 0 && (
        <details>
          <summary>
            {t('Due and unfinished · {count}', { count: progress.outstanding.length })}
          </summary>
          <ul>
            {progress.outstanding.map((item) => (
              <li key={item.id}>
                {item.after?.title ?? item.before?.title} · {item.before?.plannedFinishDate}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function SelectedProgress({ epic, through, from }: { epic: Epic; through: string; from?: string }) {
  const t = useT();
  const { repo } = useWorkspace();
  const versions = useVersions(repo, epic.id);
  const [selected, setSelected] = useState('');
  const id = selected || versions.items?.at(-1)?.id;
  const base = useVersion(
    repo,
    versions.items?.find((v) => v.id === id),
  );
  const source = useEpicGraph(repo, id ? epic : undefined, false);
  const result = useComparison(repo, base.value, source.graph);
  if (versions.error) return <RetryMessage message={versions.error} retry={versions.retry} />;
  if (!versions.items) return <Loading label={t('Loading versions…')} />;
  if (!versions.items.length)
    return (
      <p className="muted">
        {t('No baseline yet.')}{' '}
        <Link className="text-link" to={repo.base + '/baselines/' + encodeURIComponent(epic.id)}>
          {t('Open Baselines')}
        </Link>
      </p>
    );
  const failed = [base, source, result].find((s) => s.error);
  return (
    <>
      <label className="field">
        {t('Baseline')}
        <select className="field-input" value={id} onChange={(e) => setSelected(e.target.value)}>
          {versions.items.map((v) => (
            <option value={v.id} key={v.id}>
              {versionLabel(v, t)}
            </option>
          ))}
        </select>
      </label>
      {failed ? (
        <RetryMessage message={failed.error!} retry={failed.retry} />
      ) : !result.value || !base.value ? (
        <Loading label={t('Checking progress…')} />
      ) : (
        <>
          <ScopeSummary result={result.value} />
          <ProgressNumbers
            result={result.value}
            header={base.value.header}
            through={through}
            from={from}
          />
          <Link
            className="text-link"
            to={repo.base + '/baselines/' + encodeURIComponent(epic.id) + '?base=' + id}
          >
            {t('View task variance')}
          </Link>
        </>
      )}
    </>
  );
}

export function BaselineProgress({ through, from }: { through: string; from?: string }) {
  const t = useT();
  const { data, repo } = useWorkspace();
  const [id, setId] = useState('');
  const epics = data.epics.filter((e) => e.status === 'active');
  const epic = epics.find((e) => e.id === id);
  if (!epics.length || repo.planningMode !== 'full') return null;
  return (
    <section className="panel baseline-progress">
      <div className="panel-title">
        <h2>{t('Baseline progress')}</h2>
        <select
          aria-label={t('Baseline Epic')}
          className="filter-select"
          value={epic?.id ?? ''}
          onChange={(e) => setId(e.target.value)}
        >
          <option value="">{t('Select an Epic')}</option>
          {epics.map((e) => (
            <option value={e.id} key={e.id}>
              {e.title}
            </option>
          ))}
        </select>
      </div>
      {epic && <SelectedProgress key={epic.id} epic={epic} through={through} from={from} />}
    </section>
  );
}
