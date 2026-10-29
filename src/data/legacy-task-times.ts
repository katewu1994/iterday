import { collection, getDocsFromServer } from 'firebase/firestore';
import { legacyTaskStatusTimes } from '@/domain/task-status-times';
import type { ActivityLog } from '@/domain/types';
import type { Repository } from './repository';

// Old logs are immutable under the current Rules. Read them once per workspace
// only if a legacy task needs them; never subscribe, backfill or write new logs.
export async function readLegacyTaskTimes(repo: Repository) {
  const snapshot = await getDocsFromServer(collection(repo.db, 'users', repo.uid, 'activity_logs'));
  return legacyTaskStatusTimes(snapshot.docs.map((doc) => doc.data() as ActivityLog));
}
