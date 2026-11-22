import { useMemo, useState } from 'react';
import type { Epic, Story } from '@/domain/types';
import { useWorkspace } from '@/data/workspace-context';
import { progressQueries } from '@/data/queries';
import { useCounts } from '@/data/use-counts';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import { faAngleDown } from '@fortawesome/free-solid-svg-icons';
import { Icon } from '@/components/icon';
import { ErrorMessage, Loading } from '@/components/feedback';

export function ProjectProgress({ epic, stories }: { epic: Epic; stories: Story[] }) {
  const { repo } = useWorkspace();
  const [shown, setShown] = useState(5);
  const children = stories.filter((s) => s.epicId === epic.id);
  const key = JSON.stringify(children.map((s) => s.id).sort());
  /* eslint-disable react-hooks/preserve-manual-memoization -- Keep SDK Query identity stable; compiler cannot infer SDK purity. */
  const spec = useMemo(
    () => progressQueries(repo, JSON.parse(key) as string[], shown),
    [repo, key, shown],
  );
  /* eslint-enable react-hooks/preserve-manual-memoization */
  const counts = useCounts(spec.queries);
  const sums = spec.groups.map((group, index) =>
    group.map((queries, position) => {
      const offset =
        spec.groups.slice(0, index).flat(2).length + group.slice(0, position).flat().length;
      return counts.values.slice(offset, offset + queries.length).reduce((a, b) => a + b, 0);
    }),
  );
  const [total, done] = sums[0];
  return (
    <div className="progress-project">
      <div className="progress-heading">
        <strong>{epic.title}</strong>
        <span className="muted">
          {counts.ready
            ? total
              ? `${done}/${total} tasks · ${Math.round((done / total) * 100)}%`
              : 'Task completion ratio: N/A'
            : 'Loading…'}
        </span>
      </div>
      {counts.error && <ErrorMessage>{counts.error}</ErrorMessage>}
      {!counts.ready ? (
        <Loading />
      ) : (
        <>
          <LinearProgress
            className="progress-track"
            variant="determinate"
            color="success"
            value={total ? (done / total) * 100 : 0}
            aria-label={`${epic.title} task completion`}
          />
          <div className="story-progress">
            {spec.ids.slice(0, shown).map((id, index) => (
              <span key={id}>
                {children.find((s) => s.id === id)?.title}
                <small>
                  {sums[index + 1][1]}/{sums[index + 1][0]} tasks
                </small>
              </span>
            ))}
          </div>
          {children.length > shown && (
            <Button
              variant="text"
              size="small"
              startIcon={<Icon icon={faAngleDown} />}
              onClick={() => setShown((n) => n + 5)}
            >
              More Stories
            </Button>
          )}
        </>
      )}
    </div>
  );
}
