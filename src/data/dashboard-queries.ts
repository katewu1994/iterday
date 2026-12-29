import { useMemo } from 'react';
import { query, Timestamp, where } from 'firebase/firestore';
import { period, shiftDate } from '@/domain/dates';
import type { TaskStatus } from '@/domain/types';
import type { Repository } from './repository';
import { taskFilters, userCollection } from './queries';
import { useCounts } from './use-counts';

export function useDashboardCounts(repo: Repository, storyIds: string[], today: string) {
  const key = JSON.stringify([...storyIds].sort());
  const specification = useMemo(() => {
    const ids = JSON.parse(key) as string[];
    const statuses: TaskStatus[] = ['todo', 'doing', 'done'];
    const current = statuses.map((status) =>
      taskFilters(ids, status).map((filters) => query(userCollection(repo, 'tasks'), ...filters)),
    );
    const week = period('weekly', today);
    const statusRange = (status: TaskStatus, start: Date, end: Date) =>
      query(
        userCollection(repo, 'tasks'),
        where(`statusChangedAt.${status}`, '>=', Timestamp.fromDate(start)),
        where(`statusChangedAt.${status}`, '<', Timestamp.fromDate(end)),
      );
    const chart = Array.from({ length: 7 }, (_, i) => {
      const key = shiftDate(today, i - 6),
        range = period('daily', key);
      return {
        key,
        queries: [
          statusRange('doing', range.start, range.end),
          statusRange('done', range.start, range.end),
        ],
      };
    });
    return {
      current,
      chart,
      queries: [...current.flat(), statusRange('done', week.start, week.end)],
      history: chart.flatMap((d) => d.queries),
    };
  }, [repo, key, today]);
  const counts = useCounts(repo, specification.queries);
  // Submit the headline counts before the fourteen independent chart
  // requests. Slow or failed history must not hold the whole dashboard.
  const history = useCounts(repo, specification.history, counts.ready || !!counts.error);
  const width = specification.current[0].length;
  const [todo, doing, done] = specification.current.map((_queries, index) =>
    counts.values.slice(index * width, (index + 1) * width).reduce((a, b) => a + b, 0),
  );
  const total = todo + doing + done;
  const weekly = { done: counts.values[width * 3] ?? 0 };
  const chart = specification.chart.map(({ key }, index) => ({
    key,
    metrics: {
      doing: history.values[index * 2] ?? 0,
      done: history.values[1 + index * 2] ?? 0,
    },
  }));
  return {
    ...counts,
    chartReady: history.ready,
    chartError: history.error,
    current: { todo, doing, done, total, ratio: total ? done / total : null },
    weekly,
    chart,
  };
}
