import { readInTransaction } from './query-client';
import {
  arrayRemove,
  arrayUnion,
  collection,
  collectionGroup,
  doc,
  documentId,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  where,
  type Firestore,
  type Transaction,
} from 'firebase/firestore';
import {
  accountId,
  documentIdPart,
  teamName,
  teamRole,
  type AccountAccess,
  type AccountStatus,
  type Team,
  type TeamMember,
} from '@/domain/workspaces';
import { ConflictError, Repository, runTransaction } from './repository';
import { profileRef, teamNameRef } from './profile';

export function accessRef(db: Firestore, uid: string) {
  return doc(db, 'accountAccess', accountId.parse(uid));
}
export function teamRef(db: Firestore, teamId: string) {
  return doc(db, 'teams', documentIdPart(teamId));
}
export function memberRef(db: Firestore, teamId: string, uid: string) {
  return doc(teamRef(db, teamId), 'teamMembers', accountId.parse(uid));
}

// Only Rules read the membership index. An atomic transform links exactly one
// team without disclosing the target's other memberships to the manager.
function indexMembership(
  tx: Transaction,
  db: Firestore,
  teamId: string,
  uid: string,
  joining: boolean,
) {
  tx.set(
    doc(db, 'teamNameAccess', accountId.parse(uid)),
    { teamId, teams: joining ? arrayUnion(teamId) : arrayRemove(teamId) },
    { merge: true },
  );
}

// Pre-username teams lack the lookup index. Recheck both direct memberships
// before repairing just the missing links. Preserve the original member rows.
export async function linkLegacyNames(repo: Repository, peer: string) {
  const id = repo.teamId;
  if (!id) throw new ConflictError();
  return runTransaction(repo, async (tx) => {
    const records = await Promise.all(
      [repo.uid, peer].map((uid) => repo.read<TeamMember>(tx, memberRef(repo.db, id, uid))),
    );
    if (records.some((row) => row.teamId !== id)) throw new ConflictError();
    for (const row of records) {
      if (Object.hasOwn(row, 'nickname')) indexMembership(tx, repo.db, id, row.uid, true);
    }
  });
}
export const accountsQuery = (db: Firestore) =>
  query(
    collection(db, 'accountAccess'),
    orderBy('updatedAt', 'desc'),
    orderBy(documentId(), 'desc'),
  );
export const rosterQuery = (db: Firestore, teamId: string) =>
  query(collection(teamRef(db, teamId), 'teamMembers'), orderBy('joinedAt'), orderBy(documentId()));
export const membershipsQuery = (db: Firestore, uid: string) =>
  query(
    collectionGroup(db, 'teamMembers'),
    where('uid', '==', uid),
    orderBy('joinedAt', 'desc'),
    orderBy(documentId(), 'desc'),
  );

export function accountExpired(account: AccountAccess) {
  return account.status === 'invited' && account.expiresAt.toMillis() <= Date.now();
}
export type AccountAction = 'invite' | 'revoke' | 'accept' | 'suspend' | 'resume';
const nextStatus: Record<AccountAction, AccountStatus> = {
  invite: 'invited',
  revoke: 'revoked',
  accept: 'active',
  suspend: 'suspended',
  resume: 'active',
};

export async function changeAccount(
  repo: Repository,
  uid: string,
  previous: AccountAccess | null,
  action: AccountAction,
  op = repo.newId(),
) {
  const ref = accessRef(repo.db, uid);
  const status = nextStatus[action];
  const expiresAt = Timestamp.fromMillis(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await runTransaction(repo, async (tx) => {
    const snap = await readInTransaction(tx, ref);
    const current = snap.exists() ? (snap.data() as AccountAccess) : null;
    if (current?.lastOperationId === op) {
      if (
        current.status !== status ||
        current.uid !== uid ||
        current.invitationId !== (action === 'invite' ? op : previous?.invitationId)
      )
        throw new ConflictError();
      return;
    }
    if (
      current
        ? !previous || previous.uid !== uid || !current.updatedAt.isEqual(previous.updatedAt)
        : previous
    )
      throw new ConflictError();
    if (action === 'invite') {
      if (current && !['invited', 'revoked'].includes(current.status))
        throw new Error('This account is already enrolled.');
      tx.set(ref, {
        uid: ref.id,
        status,
        invitationId: op,
        expiresAt,
        createdAt: current?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastOperationId: op,
      });
      return;
    }
    if (
      !current ||
      (action === 'accept' &&
        (uid !== repo.uid ||
          accountExpired(current) ||
          current.invitationId !== previous?.invitationId))
    )
      throw new Error('This invitation is unavailable. Ask for a new invitation.');
    const expected =
      action === 'suspend' ? 'active' : action === 'resume' ? 'suspended' : 'invited';
    if (current.status !== expected) throw new ConflictError();
    tx.update(ref, { status, updatedAt: serverTimestamp(), lastOperationId: op });
    if (action === 'accept') tx.set(teamNameRef(repo.db, uid), { username: repo.defaultName });
  });
}

function member(teamId: string, uid: string) {
  return {
    teamId,
    uid,
    role: 'member',
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}
export async function createTeam(repo: Repository, title: string, id = repo.newId()) {
  const name = teamName.parse(title);
  const ref = teamRef(repo.db, id);
  const creator = memberRef(repo.db, id, repo.uid);
  await runTransaction(repo, async (tx) => {
    const snap = await readInTransaction(tx, ref);
    if (snap.exists()) {
      const existing = snap.data() as Team;
      const owner = (await readInTransaction(tx, creator)).data();
      if (
        existing.lastOperationId !== id ||
        existing.ownerUid !== repo.uid ||
        existing.name !== name ||
        owner?.uid !== repo.uid ||
        owner.teamId !== id ||
        owner.role !== 'member'
      )
        throw new ConflictError();
      return;
    }
    const profile = await readInTransaction(tx, profileRef(repo.db, repo.uid));
    tx.set(teamNameRef(repo.db, repo.uid), {
      username: profile.data()?.username ?? repo.defaultName,
    });
    tx.set(ref, {
      id,
      name,
      ownerUid: repo.uid,
      archived: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastOperationId: id,
    });
    tx.set(creator, member(id, repo.uid));
    indexMembership(tx, repo.db, id, repo.uid, true);
  });
  return id;
}

export type TeamChange =
  | { type: 'rename'; name: string }
  | { type: 'archive'; archived: boolean }
  | { type: 'add'; uid: string }
  | { type: 'role'; uid: string; role: TeamMember['role'] }
  | { type: 'remove' | 'transfer'; uid: string };

function applied(team: Team, target: TeamMember | undefined, action: TeamChange) {
  switch (action.type) {
    case 'archive':
      return team.archived === action.archived;
    case 'rename':
      return team.name === action.name.trim();
    case 'add':
      return target?.uid === action.uid && target.teamId === team.id && target.role === 'member';
    case 'role':
      return target?.role === action.role;
    case 'transfer':
      return team.ownerUid === action.uid && target?.role === 'member';
    case 'remove':
      return !target;
  }
}

export async function changeTeam(
  repo: Repository,
  baseline: Team,
  action: TeamChange,
  op = repo.newId(),
) {
  const { db, uid } = repo;
  const id = baseline.id;
  if (repo.teamId !== id) throw new ConflictError();
  const ref = teamRef(db, id);
  const targetRef = 'uid' in action ? memberRef(db, id, action.uid) : undefined;
  return runTransaction(repo, async (tx) => {
    const [current, actor, targetSnapshot] = await Promise.all([
      repo.read<Team>(tx, ref),
      repo.read<TeamMember>(tx, memberRef(db, id, uid)),
      targetRef ? readInTransaction(tx, targetRef) : undefined,
    ]);
    const target = targetSnapshot?.data() as TeamMember | undefined;
    if (current.lastOperationId === op) {
      if (!applied(current, target, action)) throw new ConflictError();
      return 'saved' as const;
    }
    const role = teamRole(current, actor);
    if (action.type === 'add' && target && role !== 'member' && !current.archived)
      return 'already-member' as const;
    if (!current.updatedAt.isEqual(baseline.updatedAt)) throw new ConflictError();
    const leaving = action.type === 'remove' && action.uid === uid;
    if (current.archived && action.type !== 'archive' && !leaving)
      throw new Error('Restore the team first.');
    const changes: Partial<Pick<Team, 'name' | 'archived' | 'ownerUid'>> = {};
    const denied = () => {
      throw new Error('Your current team role does not allow this change.');
    };
    switch (action.type) {
      case 'rename':
        if (role === 'member') denied();
        changes.name = teamName.parse(action.name);
        break;
      case 'archive':
        if (role !== 'owner') denied();
        changes.archived = action.archived;
        break;
      case 'add':
        if (role === 'member' || target) denied();
        tx.set(targetRef!, member(id, action.uid));
        indexMembership(tx, db, id, action.uid, true);
        break;
      case 'role':
        if (!target || role !== 'owner' || action.uid === current.ownerUid) denied();
        tx.update(targetRef!, { role: action.role, updatedAt: serverTimestamp() });
        break;
      case 'transfer':
        if (!target || role !== 'owner' || action.uid === uid) denied();
        changes.ownerUid = action.uid;
        // The owner is identified only by the team document. The previous
        // owner's membership is always stored with the ordinary member role.
        if (target?.role === 'admin')
          tx.update(targetRef!, { role: 'member', updatedAt: serverTimestamp() });
        break;
      case 'remove':
        if (action.uid === current.ownerUid) throw new Error('Transfer ownership before leaving.');
        if (
          !target ||
          (!leaving && (role === 'member' || (role === 'admin' && target.role === 'admin')))
        )
          denied();
        tx.delete(targetRef!);
        indexMembership(tx, db, id, action.uid, false);
        break;
      default:
        denied();
    }
    tx.update(ref, { ...changes, lastOperationId: op, updatedAt: serverTimestamp() });
    return 'saved' as const;
  });
}

export const assignedToQuery = (repo: Repository, uid: string) =>
  query(
    repo.collection('tasks'),
    where('assigneeUid', '==', accountId.parse(uid)),
    orderBy(documentId()),
  );
export const journalQuery = (repo: Repository, teamId?: string) => {
  if (repo.teamId) throw new Error('Open Personal to view private history.');
  const target = teamId
    ? collection(repo.ref('teamJournals', teamId), 'reviews')
    : repo.collection('teamJournals');
  return query(target, orderBy('updatedAt', 'desc'), orderBy(documentId(), 'desc'));
};
