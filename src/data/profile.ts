import { doc, serverTimestamp, type Firestore } from 'firebase/firestore';
import { username, type Profile } from '@/domain/profile';
import { documentIdPart } from '@/domain/workspaces';
import { readInTransaction } from './query-client';
import { ConflictError, runTransaction, type Repository } from './repository';

// Only the owner can read the override and its write receipt.
export function profileRef(db: Firestore, uid: string) {
  return doc(db, 'users', documentIdPart(uid), 'settings', 'profile');
}

// A teammate can get this single field by UID, never the private settings document.
export function teamNameRef(db: Firestore, uid: string) {
  return doc(db, 'teamNames', documentIdPart(uid));
}

// An existing account may predate the name-only document, or its Google
// address may have changed. Always re-read the override before publishing.
export async function syncTeamName(repo: Repository) {
  const ref = teamNameRef(repo.db, repo.uid);
  await runTransaction(repo, async (tx) => {
    const [profile, shared] = await Promise.all([
      readInTransaction(tx, profileRef(repo.db, repo.uid)),
      readInTransaction(tx, ref),
    ]);
    const username = profile.data()?.username ?? repo.defaultName;
    if (shared.data()?.username !== username) tx.set(ref, { username });
  });
}

export async function saveUsername(
  repo: Repository,
  previous: Profile | null,
  value: string | null,
  op = repo.newId(),
) {
  const ref = profileRef(repo.db, repo.uid);
  const display = teamNameRef(repo.db, repo.uid);
  const name = value === null ? null : username.parse(value);
  const effective = name ?? repo.defaultName;
  const receipt = await runTransaction(repo, async (tx) => {
    const snapshot = await readInTransaction(tx, ref);
    const current = snapshot.exists() ? (snapshot.data() as Profile) : null;
    const retry = current?.lastOperationId === op;
    if (retry && current.username !== name) throw new ConflictError();
    if (
      !retry &&
      (current
        ? !previous ||
          !current.updatedAt.isEqual(previous.updatedAt) ||
          current.lastOperationId !== previous.lastOperationId
        : previous)
    )
      throw new ConflictError();
    if ((current?.username ?? null) === name) {
      if (!current) return null;
      // A receipt written before team display names were introduced is still valid.
      const shared = await readInTransaction(tx, display);
      if (shared.data()?.username !== effective) tx.set(display, { username: effective });
      return current.lastOperationId;
    }
    tx.set(ref, {
      username: name,
      createdAt: current?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastOperationId: op,
    });
    tx.set(display, { username: effective });
    return op;
  });
  if (!receipt) return null;
  // The listener may still show the pre-save version. Confirm the committed
  // timestamp and receipt before accepting the next edit.
  return runTransaction(repo, async (tx) => {
    const [privateDoc, sharedDoc] = await Promise.all([
      readInTransaction(tx, ref),
      readInTransaction(tx, display),
    ]);
    const saved = privateDoc.data() as Profile | undefined;
    if (
      saved?.lastOperationId !== receipt ||
      saved.username !== name ||
      sharedDoc.data()?.username !== effective
    )
      throw new ConflictError();
    return saved;
  });
}
