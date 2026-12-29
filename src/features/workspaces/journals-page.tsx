import { useT } from '@/i18n/language';
import { useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { BookLock, ChevronRight } from 'lucide-react';
import { useWorkspace } from '@/data/workspace-context';
import { journalQuery } from '@/data/access';
import { usePagedQueries } from '@/data/use-query-data';
import { Button } from '@/components/ui/button';
import { EmptyState, Loading, ErrorMessage } from '@/components/feedback';
import type { TeamJournal } from '@/domain/workspaces';
import type { Review } from '@/domain/types';
import { formatEventTime } from '@/domain/dates';
import { firebaseRuntime } from '@/lib/firebase';

type Journal = TeamJournal & { id: string };
function bySave(a: Journal | Review, b: Journal | Review) {
  return b.updatedAt.toMillis() - a.updatedAt.toMillis() || b.id.localeCompare(a.id);
}
function Entries({ journal }: { journal: Journal }) {
  const t = useT();
  const { repo } = useWorkspace();
  const queries = useMemo(() => [journalQuery(repo, journal.teamId)], [repo, journal.teamId]);
  const page = usePagedQueries<Review>(repo, queries, bySave);
  if (page.error)
    return (
      <>
        <ErrorMessage>{page.error}</ErrorMessage>
        <Button onClick={page.refresh}>{t('Retry')}</Button>
      </>
    );
  if (!page.ready) return <Loading label={t('Loading saved reviews…')} />;
  return (
    <section className="panel journal-entries">
      <h2>{journal.teamName}</h2>
      <p className="panel-subtitle">
        {t('Read only · Numbers reflect the last save in each period.')}
      </p>
      {!page.items.length && <p>{t('No saved reflections.')}</p>}
      {page.items.map((r) => (
        <details key={r.id}>
          <summary>
            {r.type === 'daily' ? t('Daily') : t('Weekly')} · {r.periodKey}
          </summary>
          <p className="muted">
            {t('Saved')} {formatEventTime(r.updatedAt.toDate(), t.lang)} {t('JST')}
          </p>
          {r.summarySnapshot && (
            <p className="journal-counts">
              {Object.entries({
                tasksCreated: t('Created'),
                todo: t('To Do'),
                doing: t('Doing'),
                done: t('Done'),
              }).map(([key, label]) => (
                <span key={key}>
                  {label} <strong>{String(r.summarySnapshot?.[key] ?? '—')}</strong>
                </span>
              ))}
            </p>
          )}
          {(
            [
              ['achievements', r.type === 'daily' ? t('Achievements') : t('Wins')],
              ['notes', t('Notes')],
              ['blockers', t('What Didn’t Work')],
              ['nextFocus', t('Next Week’s Focus')],
            ] as const
          ).map(
            ([key, label]) =>
              r[key] && (
                <div key={key}>
                  <h3>{label}</h3>
                  <p>{r[key]}</p>
                </div>
              ),
          )}
          {!(r.achievements || r.notes || r.blockers || r.nextFocus) && (
            <p className="muted">{t('No text saved for this period.')}</p>
          )}
        </details>
      ))}
      {page.hasMore && (
        <Button variant="outline" disabled={page.loading} onClick={page.loadMore}>
          {t('Load more reviews')}
        </Button>
      )}
    </section>
  );
}

function Journals() {
  const t = useT();
  const { repo } = useWorkspace();
  const [selected, setSelected] = useState<Journal>();
  const queries = useMemo(() => [journalQuery(repo)], [repo]);
  const page = usePagedQueries<Journal>(repo, queries, bySave);
  return (
    <div className="management">
      <header className="page-header">
        <div>
          <h1>{t('Team history')}</h1>
          <p className="muted">
            {t('Your private reviews and saved statistics, including teams you’ve left.')}
          </p>
        </div>
      </header>
      {selected ? (
        <>
          <Button variant="outline" onClick={() => setSelected(undefined)}>
            {t('All team journals')}
          </Button>
          <Entries journal={selected} />
        </>
      ) : (
        <section className="panel">
          {page.error ? (
            <>
              <ErrorMessage>{page.error}</ErrorMessage>
              <Button onClick={page.refresh}>{t('Retry')}</Button>
            </>
          ) : !page.ready ? (
            <Loading label={t('Loading journals…')} />
          ) : !page.items.length ? (
            <EmptyState title={t('No saved team reviews')}>
              {t('Your team reflections will appear here after you save one.')}
            </EmptyState>
          ) : (
            <div className="space-list">
              {page.items.map((journal) => (
                <button
                  className="space-option"
                  key={journal.teamId}
                  onClick={() => setSelected(journal)}
                >
                  <BookLock size={19} />
                  <span>
                    {journal.teamName}
                    <small>
                      {t('Last saved')} {formatEventTime(journal.updatedAt.toDate(), t.lang)}{' '}
                      {t('JST')}
                    </small>
                  </span>
                  <ChevronRight size={17} />
                </button>
              ))}
            </div>
          )}
          {page.hasMore && (
            <Button variant="outline" disabled={page.loading} onClick={page.loadMore}>
              {t('Load more journals')}
            </Button>
          )}
        </section>
      )}
    </div>
  );
}
export default function JournalsPage() {
  if (firebaseRuntime.client?.config.accessMode !== 'teams')
    return <Navigate to="/dashboard" replace />;
  return <Journals />;
}
