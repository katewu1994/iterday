import { useT } from '@/i18n/language';
import { useMemo, useState } from 'react';
import type { Epic, Story } from '@/domain/types';
import { useWorkspace } from '@/data/workspace-context';
import { progressQueries } from '@/data/queries';
import { useCounts } from '@/data/use-counts';
import { Button } from '@/components/ui/button';
import { ErrorMessage, Loading } from '@/components/feedback';

function useProgress(ids: string[]) {
  const { repo } = useWorkspace();
  const key = JSON.stringify([...ids].sort());
  const queries = useMemo(() => progressQueries(repo, JSON.parse(key) as string[]), [repo, key]);
  const counts = useCounts(repo, queries);
  const width = queries.length / 2;
  const total = counts.values.slice(0, width).reduce((a, b) => a + b, 0);
  const done = counts.values.slice(width).reduce((a, b) => a + b, 0);
  return { ready: counts.ready, error: counts.error, total, done };
}

function StoryProgress({ story }: { story: Story }) {
  const t = useT();
  const { ready, error, total, done } = useProgress([story.id]);
  if (error) return <ErrorMessage>{error}</ErrorMessage>;
  return (
    <span>
      {story.title}
      <small>{ready ? t('{done}/{total} tasks', { done, total }) : t('Loading…')}</small>
    </span>
  );
}

export function ProjectProgress({ epic, stories }: { epic: Epic; stories: Story[] }) {
  const t = useT();
  const [shown, setShown] = useState(stories.length > 10 ? 0 : 5);
  const children = stories.filter((s) => s.epicId === epic.id);
  const { ready, error, total, done } = useProgress(children.map((s) => s.id));
  return (
    <div className="progress-project">
      <div className="progress-heading">
        <strong>{epic.title}</strong>
        <span className="muted">
          {ready
            ? total
              ? `${t('{done}/{total} tasks', { done, total })} · ${Math.round((done / total) * 100)}%`
              : t('Task completion ratio: N/A')
            : error
              ? t('Unavailable')
              : t('Loading…')}
        </span>
      </div>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {!ready && !error && <Loading />}
      {ready && (
        <div className="progress-track">
          <span style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
        </div>
      )}
      {children.length === 1 && ready ? (
        <div className="story-progress">
          <span>
            {children[0].title}
            <small>{t('{done}/{total} tasks', { done, total })}</small>
          </span>
        </div>
      ) : (
        children.length > 1 && (
          <>
            {(stories.length > 10 || !shown) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={shown > 0}
                aria-label={t(shown ? 'Hide Stories · {title}' : 'Show Stories · {title}', {
                  title: epic.title,
                })}
                onClick={() => setShown(shown ? 0 : 5)}
              >
                {shown
                  ? t('Hide Stories')
                  : t('Show Stories ({count})', { count: children.length })}
              </Button>
            )}
            {shown > 0 && (
              <>
                <div className="story-progress">
                  {children.slice(0, shown).map((story) => (
                    <StoryProgress key={story.id} story={story} />
                  ))}
                </div>
                {children.length > shown && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShown((n) => n + 5)}
                  >
                    {t('More Stories')}
                  </Button>
                )}
              </>
            )}
          </>
        )
      )}
    </div>
  );
}
