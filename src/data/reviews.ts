import { readInTransaction } from './query-client';
import { doc, serverTimestamp } from 'firebase/firestore';
import { z } from 'zod';
import { ConflictError, Repository, runTransaction } from './repository';
import { period } from '@/domain/dates';
import type { TaskPeriodMetrics } from '@/domain/metrics';
import type { Team } from '@/domain/workspaces';
import type { Review } from '@/domain/types';
export const reviewSchema = z.object({
  achievements: z.string().max(20000, 'Use 20,000 characters or fewer.'),
  blockers: z.string().max(20000, 'Use 20,000 characters or fewer.'),
  notes: z.string().max(20000, 'Use 20,000 characters or fewer.'),
  nextFocus: z.string().max(20000, 'Use 20,000 characters or fewer.'),
});
export type ReviewText = z.infer<typeof reviewSchema>;
export async function saveReview(
  repo: Repository,
  type: Review['type'],
  date: string,
  text: ReviewText,
  summary: TaskPeriodMetrics,
  baseline: Review | null,
) {
  const range = period(type, date);
  const fields = reviewSchema.parse(text);
  const ref = repo.ref('reviews', range.id);
  await runTransaction(repo, async (tx) => {
    const snap = await readInTransaction(tx, ref);
    const current = snap.exists() ? (snap.data() as Review) : null;
    if (
      (current && (!baseline || !current.updatedAt.isEqual(baseline.updatedAt))) ||
      (!current && baseline)
    )
      throw new ConflictError();
    if (repo.teamId) {
      const team = await repo.read<Team>(tx, doc(repo.db, 'teams', repo.teamId));
      if (team.archived) throw new Error('This team is archived.');
      tx.set(doc(repo.db, 'users', repo.uid, 'teamJournals', repo.teamId), {
        teamId: team.id,
        teamName: team.name,
        updatedAt: serverTimestamp(),
      });
    }
    tx.set(
      ref,
      {
        id: range.id,
        type,
        periodKey: range.periodKey,
        ...fields,
        summarySnapshot: { basis: 'latest-status', ...summary },
        createdAt: current?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      // Replace the summary map so an older event-based snapshot cannot retain
      // stale metric keys. Handwritten text and createdAt remain independent.
      {
        mergeFields: [
          'id',
          'type',
          'periodKey',
          ...Object.keys(fields),
          'summarySnapshot',
          'createdAt',
          'updatedAt',
        ],
      },
    );
  });
  // Read directly through a server transaction. A listener-backed read can still
  // observe its pre-save snapshot before the write reaches the active listener.
  return runTransaction(repo, async (tx) => {
    const saved = await repo.read<Review>(tx, ref);
    if (Object.entries(fields).some(([key, value]) => saved[key as keyof ReviewText] !== value))
      throw new ConflictError();
    return saved;
  });
}
