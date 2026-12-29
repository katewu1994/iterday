import {
  limit,
  query,
  snapshotEqual,
  startAfter,
  type DocumentData,
  type Query,
  type QuerySnapshot,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { PAGE_SIZE } from './queries';
import { records, watchQuery } from './query-client';

export interface PageState<T> {
  items: T[];
  ready: boolean;
  loading: boolean;
  hasMore: boolean;
  error: string | null;
}
interface Source<T> {
  pages: T[][];
  stops: Unsubscribe[];
  cursor?: QueryDocumentSnapshot<DocumentData>;
  more: boolean;
  loading: boolean;
  ready: boolean;
}

// A live page is authoritative. Keep its listener and all other sources alive
// on edits. Only later pages reached through a changed cursor are obsolete.
export class PagedSubscription<T extends { id: string }> {
  private active = true;
  private generation = 0;
  private sources: Source<T>[] = [];
  private error: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(
    private queries: Query[],
    private compare: (a: T, b: T) => number,
    private publish: (state: PageState<T>) => void,
    private pageSize = PAGE_SIZE,
    private itemKey: (item: T) => string = (item) => item.id,
    // Only specify this when the source's entire mutable order key is
    // known. For every other query, any cursor document change invalidates.
    private cursorKey?: (item: T) => string | number | null,
  ) {}
  start() {
    this.refresh();
  }
  refresh = () => {
    if (!this.active) return;
    this.generation++;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.sources.forEach((source) => source.stops.splice(0).forEach((stop) => stop()));
    this.error = null;
    this.sources = this.queries.map(() => ({
      pages: [],
      stops: [],
      more: false,
      loading: true,
      ready: false,
    }));
    this.emit();
    this.queries.forEach((_q, index) => this.subscribe(index));
  };
  loadMore = () => {
    if (!this.active) return;
    this.sources.forEach((source, index) => {
      if (source.more && !source.loading) this.subscribe(index);
    });
  };
  close() {
    this.active = false;
    this.generation++;
    clearTimeout(this.timer);
    this.sources.forEach((source) => source.stops.splice(0).forEach((stop) => stop()));
  }
  private emit() {
    const loading = this.sources.some((source) => source.loading);
    if (loading && !this.timer)
      this.timer = setTimeout(() => {
        if (!this.active) return;
        this.error = 'Loading took too long. Check your connection and retry.';
        this.sources.forEach((source) => {
          source.loading = false;
        });
        this.emit();
      }, 10000);
    if (!loading) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    const items = new Map<string, T>();
    this.sources.forEach((source) =>
      source.pages.flat().forEach((item) => items.set(this.itemKey(item), item)),
    );
    this.publish({
      items: [...items.values()].sort(this.compare),
      ready: this.sources.every((source) => source.ready),
      loading: this.sources.some((source) => source.loading),
      hasMore: this.sources.some((source) => source.more),
      error: this.error,
    });
  }
  private subscribe(index: number) {
    const generation = this.generation;
    const source = this.sources[index];
    source.loading = true;
    this.emit();
    const page = source.pages.length;
    let previous: QuerySnapshot | undefined;
    // A boundary can move while a following page is still loading. Its old
    // callbacks must not populate a replacement subscription at the same index.
    const obsolete = () =>
      !this.active || generation !== this.generation || source.stops[page] !== stop;
    const stop = watchQuery(
      query(
        this.queries[index],
        ...(source.cursor ? [startAfter(source.cursor)] : []),
        limit(this.pageSize + 1),
      ),
      (snapshot) => {
        if (obsolete() || (previous && snapshotEqual(previous, snapshot))) return;
        const cursor = snapshot.docs[this.pageSize - 1];
        const prior = previous?.docs[this.pageSize - 1];
        previous = snapshot;
        const rows = records<T>(snapshot).slice(0, this.pageSize);
        const last = this.pageSize - 1;
        // Compare the path (including collection-group parents) and ordering
        // key. Changing a title on row 25 should not discard row 26.
        if (
          source.stops.length > page + 1 &&
          (snapshot.size <= this.pageSize ||
            !prior ||
            !cursor ||
            prior.ref.path !== cursor.ref.path ||
            (this.cursorKey
              ? this.cursorKey(source.pages[page][last]) !== this.cursorKey(rows[last])
              : !snapshotEqual(prior, cursor)))
        ) {
          source.stops.splice(page + 1).forEach((unsubscribe) => unsubscribe());
          source.pages.length = page + 1;
        }
        if (this.error === 'Loading took too long. Check your connection and retry.')
          this.error = null;
        source.pages[page] = rows;
        if (source.stops.length > page + 1) {
          this.emit();
          return;
        }
        source.cursor = cursor;
        source.more = snapshot.size > this.pageSize;
        source.ready = true;
        source.loading = false;
        this.emit();
      },
      (error) => {
        if (obsolete()) return;
        this.error = error.message;
        source.loading = false;
        this.emit();
      },
    );
    source.stops.push(stop);
  }
}
