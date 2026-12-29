import type { Firestore } from 'firebase/firestore';
import type { PlanningMode } from '@/lib/config';
import { Repository, type ScheduleNotice } from './repository';

// The route owns one session. After unmount, an old async callback can no
// longer submit a write, even if the same account opens the same URL again.
export function workspaceSession(
  db: Firestore,
  uid: string,
  teamId: string | null,
  currentUid: () => string | undefined,
  onNotice: (notice: ScheduleNotice) => void,
  mode: PlanningMode,
  defaultName = uid,
) {
  let mounted = false;
  const repo = new Repository(
    db,
    uid,
    teamId,
    () => mounted && currentUid() === uid,
    onNotice,
    mode,
    defaultName,
  );
  function mount() {
    mounted = true;
    return () => {
      mounted = false;
    };
  }
  return { repo, mount };
}
