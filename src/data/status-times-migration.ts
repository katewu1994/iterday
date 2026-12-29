import { FirebaseError } from 'firebase/app';
import {
  documentId,
  limit,
  orderBy,
  query,
  runTransaction,
  startAfter,
  where,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import type { ActivityLog, Task, TaskStatus, TaskStatusTimes } from '@/domain/types';
import { taskStatuses } from '@/domain/types';
import type { Repository } from './repository';
import { countQuery, readQuery, readDocument, readInTransaction, beginReads } from './query-client';
import { userCollection } from './queries';

export interface MigrationProgress {
  completed: number;
  total: number;
}
const complete = (task: Task) => task.statusTimesVersion === 1;

export async function migrateTaskStatusTimes(
  repo: Repository,
  progress: (value: MigrationProgress) => void = () => {},
  signal?: AbortSignal,
) {
  if (repo.teamId) return;
  const tasks = userCollection(repo, 'tasks');
  const [total, migrated] = await Promise.all([
    countQuery(query(tasks)),
    countQuery(query(tasks, where('statusTimesVersion', '==', 1))),
  ]);
  signal?.throwIfAborted();
  progress({ completed: migrated, total });
  if (total === migrated) return;
  let completed = migrated;
  let cursor: QueryDocumentSnapshot<DocumentData> | undefined;
  while (true) {
    signal?.throwIfAborted();
    const page = await readQuery(
      query(tasks, orderBy(documentId()), ...(cursor ? [startAfter(cursor)] : []), limit(50)),
    );
    for (const snapshot of page.docs) {
      signal?.throwIfAborted();
      const task = { ...snapshot.data(), id: snapshot.id } as Task;
      if (complete(task)) continue;
      const logs = new Map<TaskStatus, ActivityLog>();
      // A stored slot (including null) is authoritative. Only unknown slots
      // need one indexed lookup of the latest immutable legacy transition.
      await Promise.all(
        taskStatuses
          .filter((status) => task.statusChangedAt?.[status] === undefined)
          .map(async (status) => {
            const matches = await readQuery(
              query(
                userCollection(repo, 'activity_logs'),
                where('entityId', '==', task.id),
                where('type', '==', 'task_status_changed'),
                where('toStatus', '==', status),
                orderBy('occurredAt', 'desc'),
                limit(1),
              ),
            );
            const match = matches.docs[0];
            if (match) logs.set(status, { ...match.data(), id: match.id } as ActivityLog);
          }),
      );
      signal?.throwIfAborted();
      try {
        await runTransaction(repo.db, async (tx) => {
          beginReads(tx);
          const currentSnapshot = await readInTransaction(tx, snapshot.ref);
          if (!currentSnapshot.exists()) return;
          const current = currentSnapshot.data() as Task;
          if (complete(current)) return;
          const statusChangedAt: TaskStatusTimes = {};
          const sources: Partial<Record<TaskStatus, string>> = {};
          for (const status of taskStatuses) {
            const stored = current.statusChangedAt?.[status];
            if (stored !== undefined) {
              statusChangedAt[status] = stored;
              continue;
            }
            const fallback =
              status === 'todo'
                ? current.createdAt
                : status === 'done'
                  ? (current.completedAt ?? null)
                  : null;
            const candidate = logs.get(status);
            statusChangedAt[status] = fallback;
            if (
              candidate &&
              candidate.occurredAt.valueOf() >= current.createdAt.valueOf() &&
              (!fallback || candidate.occurredAt.valueOf() > fallback.valueOf())
            ) {
              const proof = await readInTransaction(tx, repo.ref('activity_logs', candidate.id));
              const log = proof.data() as ActivityLog | undefined;
              if (
                !log ||
                log.entityId !== task.id ||
                log.type !== 'task_status_changed' ||
                log.toStatus !== status ||
                !log.occurredAt.isEqual(candidate.occurredAt)
              )
                throw new Error('Legacy task timestamps changed. Retry the upgrade.');
              statusChangedAt[status] = log.occurredAt;
              sources[status] = candidate.id;
            }
          }
          signal?.throwIfAborted();
          tx.update(snapshot.ref, {
            statusChangedAt,
            statusTimesVersion: 1,
            legacyStatusSources: sources,
            // Equality queries must also include old Tasks whose optional field was absent.
            archivedAt: current.archivedAt ?? null,
          });
        });
      } catch (error) {
        // Another client may have finished this upgrade before Rules evaluate
        // our stale transaction, including under an archived ancestor. Only a
        // committed version marker can turn that denial into an idempotent success.
        if (!(error instanceof FirebaseError) || error.code !== 'permission-denied') throw error;
        const latest = await readDocument(snapshot.ref);
        if (!latest.exists() || !complete(latest.data() as Task)) throw error;
      }
      completed++;
      progress({ completed, total });
    }
    if (page.size < 50) break;
    cursor = page.docs.at(-1);
  }
  signal?.throwIfAborted();
  const [afterTotal, afterMigrated] = await Promise.all([
    countQuery(query(tasks)),
    countQuery(query(tasks, where('statusTimesVersion', '==', 1))),
  ]);
  if (afterTotal !== afterMigrated)
    throw new Error('Some task timestamps still need upgrading. Retry to continue safely.');
  progress({ completed: afterTotal, total: afterTotal });
}
