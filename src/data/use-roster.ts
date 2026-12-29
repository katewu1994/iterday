import { useEffect, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import type { RosterMember, TeamMember } from '@/domain/workspaces';
import { linkLegacyNames } from './access';
import { syncTeamName, teamNameRef } from './profile';
import { queryMetrics } from './query-client';
import type { Repository } from './repository';
import { useServerDocument } from './use-server-document';

type Names = {
  repo: Repository;
  members: TeamMember[];
  names: Map<string, string>;
  failed: boolean;
};

// One name listener per teammate in the open workspace, shared by every
// assignee control, card and member row. Membership still comes from the roster.
export function useRoster(repo: Repository, members: TeamMember[], username: string | null) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Names>();
  const [syncFailure, setSyncFailure] = useState<number>();
  const own = useServerDocument<{ username: string }>(
    repo.teamId ? teamNameRef(repo.db, repo.uid) : null,
    attempt,
  );
  useEffect(() => {
    if (!repo.teamId || !username || !own.ready || own.error || own.value?.username === username)
      return;
    let active = true;
    void syncTeamName(repo).catch(() => {
      if (active) setSyncFailure(attempt);
    });
    return () => {
      active = false;
    };
  }, [repo, username, own.ready, own.error, own.value, attempt]);

  useEffect(() => {
    if (!repo.teamId) return;
    let active = true;
    const names = new Map<string, string>();
    const failed = new Set<string>();
    const myRow = members.find((member) => member.uid === repo.uid);
    const legacy = myRow && Object.hasOwn(myRow, 'nickname');
    function publish() {
      if (active) setState({ repo, members, names: new Map(names), failed: failed.size > 0 });
    }
    const stops = members
      .filter((member) => member.uid !== repo.uid)
      .map((member) => {
        const { uid } = member;
        const fail = () => {
          names.delete(uid);
          failed.add(uid);
          publish();
        };
        function listen(repair: boolean): () => void {
          queryMetrics.listeners++;
          return onSnapshot(
            teamNameRef(repo.db, uid),
            { includeMetadataChanges: true },
            (snapshot) => {
              if (!active || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)
                return;
              queryMetrics.direct++;
              const name = snapshot.data()?.username;
              if (typeof name === 'string') names.set(uid, name);
              else names.delete(uid);
              failed.delete(uid);
              publish();
            },
            (error) => {
              if (!active) return;
              if (repair && error.code === 'permission-denied') {
                void linkLegacyNames(repo, uid).then(() => {
                  if (active) stop = listen(false);
                }, fail);
              } else fail();
            },
          );
        }
        let stop = listen(!!legacy || Object.hasOwn(member, 'nickname'));
        return () => stop();
      });
    return () => {
      active = false;
      stops.forEach((stop) => stop());
    };
  }, [repo, members, attempt]);

  const current = state?.repo === repo && state.members === members ? state : undefined;
  const roster: RosterMember[] = members.map((member) => ({
    ...member,
    username: member.uid === repo.uid ? (username ?? undefined) : current?.names.get(member.uid),
  }));
  return {
    roster,
    error: !!own.error || syncFailure === attempt || current?.failed,
    retry: () => setAttempt((n) => n + 1),
  };
}
