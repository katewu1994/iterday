import {
  getCountFromServer,
  getDocFromServer,
  type DocumentReference,
  type Transaction,
  type DocumentSnapshot,
  snapshotEqual,
  getDocsFromServer,
  onSnapshot,
  type DocumentData,
  type Query,
  type QuerySnapshot,
} from 'firebase/firestore';

export const queryMetrics = {
  queries: 0,
  aggregates: 0,
  listeners: 0,
  documents: 0,
  direct: 0,
  transactionReads: 0,
  transactions: 0,
  reset() {
    this.queries = this.aggregates = this.listeners = this.documents = 0;
    this.direct = this.transactionReads = this.transactions = 0;
  },
};

// Counts SDK-delivered documents, not billed reads or index entries. Available
// only in local/test builds; no task contents or credentials are recorded.
if (typeof window !== 'undefined' && import.meta.env.MODE !== 'production')
  Object.assign(window, { __ITERDAY_QUERY_METRICS__: queryMetrics });

// Keep point reads and transaction attempts separate from query results.
// The counters contain no account, team or document identifiers.
export function readDocument(ref: DocumentReference) {
  queryMetrics.direct++;
  return getDocFromServer(ref);
}
// One server read per path, only inside the current transaction attempt.
// A retry always starts empty. Nothing is reused across users or commits.
const attempts = new WeakMap<Transaction, Map<string, Promise<DocumentSnapshot>>>();
export function beginReads(tx: Transaction) {
  queryMetrics.transactions++;
  attempts.set(tx, new Map());
}
export function readInTransaction(tx: Transaction, ref: DocumentReference) {
  const reads = attempts.get(tx);
  const existing = reads?.get(ref.path);
  if (existing) return existing;
  queryMetrics.transactionReads++;
  const request = tx.get(ref);
  reads?.set(ref.path, request);
  return request;
}
export async function readQuery(q: Query<DocumentData>) {
  queryMetrics.queries++;
  const snapshot = await getDocsFromServer(q);
  queryMetrics.documents += snapshot.size;
  return snapshot;
}

export async function countQuery(q: Query<DocumentData>) {
  queryMetrics.aggregates++;
  return (await getCountFromServer(q)).data().count;
}

export function watchQuery(
  q: Query<DocumentData>,
  next: (snapshot: QuerySnapshot<DocumentData>) => void,
  error: (error: Error) => void,
) {
  queryMetrics.listeners++;
  let prior: QuerySnapshot | undefined;
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
      if (import.meta.env.MODE !== 'production') {
        // The commit after a pending write may only change metadata. Compare
        // committed documents so local edits count just like a teammate's.
        if (prior) {
          const old = new Map(prior.docs.map((d) => [d.ref.path, d]));
          for (const item of snapshot.docs) {
            const previous = old.get(item.ref.path);
            if (!previous || !snapshotEqual(previous, item)) queryMetrics.documents++;
          }
        } else queryMetrics.documents += snapshot.size;
        prior = snapshot;
      }
      next(snapshot);
    },
    error,
  );
}

export function records<T>(snapshot: QuerySnapshot<DocumentData>): T[] {
  return snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }) as T);
}

// The repository identity is unique to one mounted account and workspace.
const changes = new WeakMap<object, Set<() => void>>();
export function notifyDataChanged(scope: object) {
  changes.get(scope)?.forEach((listener) => listener());
}
export function onDataChanged(scope: object, listener: () => void) {
  const subscriptions = changes.get(scope) ?? new Set<() => void>();
  subscriptions.add(listener);
  changes.set(scope, subscriptions);
  return () => {
    subscriptions.delete(listener);
  };
}
