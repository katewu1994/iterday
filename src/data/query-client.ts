import {
  getCountFromServer,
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
  reset() {
    this.queries = this.aggregates = this.listeners = this.documents = 0;
  },
};

// Counts SDK-delivered documents, not billed reads or index entries. Available
// only in local/test builds; no task contents or credentials are recorded.
if (typeof window !== 'undefined' && import.meta.env.MODE !== 'production')
  Object.assign(window, { __ITERDAY_QUERY_METRICS__: queryMetrics });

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
  let received = false;
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
      queryMetrics.documents += received
        ? snapshot.docChanges().filter((change) => change.type !== 'removed').length
        : snapshot.size;
      received = true;
      next(snapshot);
    },
    error,
  );
}

export function records<T>(snapshot: QuerySnapshot<DocumentData>): T[] {
  return snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }) as T);
}

const changes = new Set<() => void>();
export function notifyDataChanged() {
  changes.forEach((listener) => listener());
}
export function onDataChanged(listener: () => void) {
  changes.add(listener);
  return () => {
    changes.delete(listener);
  };
}
