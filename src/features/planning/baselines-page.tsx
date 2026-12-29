import { useT } from '@/i18n/language';
import { useMemo, useState } from 'react';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { BookmarkPlus, ChartGantt, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, Loading, ErrorMessage } from '@/components/feedback';
import { QueryFeedback } from '@/components/query-feedback';
import { useSpace } from '@/data/space-context';
import { useWorkspace } from '@/data/workspace-context';
import { usePagedQueries } from '@/data/use-query-data';
import { baselineQuery } from '@/data/baselines';
import {
  useComparison,
  useEpicGraph,
  useVersion,
  useVersions,
  newestBaseline,
} from '@/data/use-planning';
import { useToday } from '@/lib/use-today';
import type { Epic } from '@/domain/types';
import type { Baseline } from '@/domain/baselines';
import { BaselineDialog } from './baseline-dialog';
import {
  versionLabel,
  savedTime,
  ComparisonTable,
  ProgressNumbers,
  ScopeSummary,
  SnapshotTable,
  VersionInfo,
  RetryMessage,
} from './comparison';

function Library() {
  const t = useT();
  const { repo, data } = useWorkspace();
  const queries = useMemo(() => [baselineQuery(repo)], [repo]);
  const page = usePagedQueries<Baseline>(repo, queries, newestBaseline);
  return (
    <section className="panel">
      <h2>{t('Saved versions')}</h2>
      <p className="panel-subtitle">{t('Includes versions of archived and deleted Epics.')}</p>
      {page.ready && !page.error && !page.items.length && (
        <EmptyState title={t('No baseline yet')}>
          {repo.planningMode === 'full'
            ? t('Select an active Epic above to view its plan.')
            : t('No saved versions to show.')}
        </EmptyState>
      )}
      <ul className="version-list">
        {page.items.map((v) => {
          const epic = data.epics.find((e) => e.id === v.epicId);
          return (
            <li key={v.id}>
              <Link
                to={
                  repo.base +
                  '/baselines/' +
                  encodeURIComponent(v.epicId) +
                  '?base=' +
                  encodeURIComponent(v.id)
                }
              >
                <div>
                  <h3>{v.name}</h3>
                  <p>
                    {v.epicTitle} · {t('{count} tasks', { count: v.taskCount })}
                    {!epic ? t(' · Historical Epic') : ''}
                  </p>
                </div>
                <div>
                  <p>{savedTime(v, t)}</p>
                  <p>
                    {t('Saved by')} {v.createdBy}
                  </p>
                </div>
                <ChevronRight size={17} />
              </Link>
            </li>
          );
        })}
      </ul>
      <QueryFeedback {...page} />
    </section>
  );
}

function Compare({ epic, id }: { epic?: Epic; id: string }) {
  const t = useT();
  const { repo } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const versions = useVersions(repo, id);
  const all = versions.items ?? [];
  const left = all.find((v) => v.id === params.get('base')) ?? all.at(-1);
  const comparisons = repo.planningMode === 'full';
  const against = comparisons ? (params.get('against') ?? (epic ? 'current' : 'saved')) : 'saved';
  const right = all.find((v) => v.id === against && v.id !== left?.id);
  const live = !!(epic && left && against === 'current');
  const base = useVersion(repo, left);
  const target = useVersion(repo, right);
  const source = useEpicGraph(repo, live ? epic : undefined, false);
  const result = useComparison(repo, base.value, source.graph, target.value);
  if (versions.error) return <RetryMessage message={versions.error} retry={versions.retry} />;
  if (!versions.items) return <Loading label={t('Loading versions…')} />;
  if (!left)
    return (
      <div className="panel">
        <EmptyState title={t('No baseline yet')}>
          {epic
            ? t('Save a version to start tracking changes. Earlier plans cannot be reconstructed.')
            : t('There are no saved versions for this Epic.')}
        </EmptyState>
      </div>
    );
  const failed = [base, target, source, result].find((s) => s.error);
  return (
    <div className="stack">
      <section className="panel version-controls">
        {params.has('base') && left.id !== params.get('base') && (
          <p className="workspace-notice" role="status">
            {t('The requested version is unavailable. Showing the earliest saved plan.')}
          </p>
        )}
        {comparisons && against !== 'current' && against !== 'saved' && !right && (
          <p className="workspace-notice" role="status">
            {t('The comparison version is unavailable. Choose another version.')}
          </p>
        )}
        {!epic && (
          <p className="workspace-notice">
            {t(
              'Historical Epic · Only saved plans are available. Current progress is unavailable.',
            )}
          </p>
        )}
        <div className="form-grid">
          <label className="field">
            {t('Baseline')}
            <select
              className="field-input"
              value={left.id}
              onChange={(e) =>
                setParams({
                  base: e.target.value,
                  against: e.target.value === against ? (epic ? 'current' : 'saved') : against,
                })
              }
            >
              {all.map((v) => (
                <option value={v.id} key={v.id}>
                  {versionLabel(v, t)}
                </option>
              ))}
            </select>
          </label>
          {comparisons ? (
            <label className="field">
              {t('Compare with')}
              <select
                className="field-input"
                value={live ? 'current' : (right?.id ?? 'saved')}
                onChange={(e) => setParams({ base: left.id, against: e.target.value })}
              >
                {epic && <option value="current">{t('Current')}</option>}
                <option value="saved">{t('Saved plan only')}</option>
                {all
                  .filter((v) => v.id !== left.id)
                  .map((v) => (
                    <option value={v.id} key={v.id}>
                      {versionLabel(v, t)}
                    </option>
                  ))}
              </select>
            </label>
          ) : (
            <p className="muted">{t('Read only · Comparisons are currently paused.')}</p>
          )}
        </div>
        <div className="version-pair">
          <VersionInfo label={t('Baseline')} version={left} />
          {right ? (
            <VersionInfo label={t('Comparison')} version={right} />
          ) : (
            live && (
              <div className="version-meta">
                <small>{t('Comparison')}</small>
                <h3>{t('Current plan and actuals')}</h3>
                <p>
                  {epic!.title} {t('· Live')}
                </p>
                <Link
                  className="text-link"
                  to={
                    repo.base +
                    '/gantt/' +
                    encodeURIComponent(id) +
                    '?base=' +
                    encodeURIComponent(left.id)
                  }
                >
                  {t('Show on Gantt')}
                </Link>
              </div>
            )
          )}
        </div>
      </section>
      {failed ? (
        <RetryMessage message={failed.error!} retry={failed.retry} />
      ) : !base.value || ((right || live) && !result.value) ? (
        <Loading label={t('Reading task dates…')} />
      ) : result.value ? (
        <div className="panel">
          <ScopeSummary result={result.value} />
          {live && <ProgressNumbers result={result.value} header={left} through={today} />}
          <ComparisonTable
            result={result.value}
            base={left.name}
            target={right?.name ?? t('Current')}
          />
        </div>
      ) : (
        <section className="panel">
          <h2>{t('Saved plan')}</h2>
          <SnapshotTable items={base.value.items} />
        </section>
      )}
    </div>
  );
}
export default function BaselinesPage() {
  const t = useT();
  const { data, repo } = useWorkspace();
  const { permissions } = useSpace();
  const { epicId } = useParams();
  const navigate = useNavigate();
  const [save, setSave] = useState(false);
  const epic = data.epics.find((e) => e.id === epicId);
  const valid = !epicId || (!epicId.includes('/') && epicId.length <= 128);
  return (
    <div className="planning-page">
      <header className="page-header">
        <div>
          <h1>{t('Baselines')}</h1>
          <p className="muted">
            {repo.planningMode === 'full'
              ? t('Compare saved plans, scope and delivery dates.')
              : t('Saved versions are available in read-only mode.')}
          </p>
        </div>
        <div className="row flex-wrap">
          {epic && (
            <Button variant="outline" asChild>
              <Link to={repo.base + '/gantt/' + encodeURIComponent(epic.id)}>
                <ChartGantt /> {t('Gantt')}
              </Link>
            </Button>
          )}
          {epic && permissions.manage && repo.planningMode === 'full' && (
            <Button type="button" onClick={() => setSave(true)}>
              <BookmarkPlus /> {t('Save baseline')}
            </Button>
          )}
        </div>
      </header>
      <div className="planning-toolbar">
        <label>
          {t('Epic')}
          <select
            className="filter-select"
            value={epicId ?? ''}
            onChange={(e) =>
              void navigate(
                repo.base +
                  '/baselines' +
                  (e.target.value ? '/' + encodeURIComponent(e.target.value) : ''),
              )
            }
          >
            <option value="">{t('All versions')}</option>
            {epicId && !epic && <option value={epicId}>{t('Historical Epic')}</option>}
            {data.epics.map((e) => (
              <option key={e.id} value={e.id}>
                {e.title}
              </option>
            ))}
          </select>
        </label>
        {epicId && (
          <Link className="text-link" to={repo.base + '/baselines'}>
            {t('All versions')}
          </Link>
        )}
      </div>
      {!valid ? (
        <ErrorMessage>{t('Invalid Epic link.')}</ErrorMessage>
      ) : epicId ? (
        <Compare key={epicId} id={epicId} epic={epic} />
      ) : (
        <Library />
      )}
      {epic && save && <BaselineDialog epicId={epic.id} onClose={() => setSave(false)} />}
    </div>
  );
}
