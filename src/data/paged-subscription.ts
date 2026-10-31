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
  cursor?: QueryDocumentSnapshot<DocumentData>;
  more: boolean;
  loading: boolean;
  ready: boolean;
}

// Every source uses document cursors. A committed change invalidates subsequent
// cursors, so reload the first page instead of silently leaving gaps/duplicates.
export class PagedSubscription<T extends { id: string }> {
  private active = true;
  private generation = 0;
  private stops: Unsubscribe[] = [];
  private sources: Source<T>[] = [];
  private error: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(
    private queries: Query[],
    private compare: (a: T, b: T) => number,
    private publish: (state: PageState<T>) => void,
    private pageSize = PAGE_SIZE,
  ) {}
  start() {
    this.refresh();
  }
  refresh = () => {
    if (!this.active) return;
    this.generation++;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.stops.splice(0).forEach((stop) => stop());
    this.error = null;
    this.sources = this.queries.map(() => ({
      pages: [],
      more: false,
      loading: true,
      ready: false,
    }));
    this.emit();
    this.queries.forEach((_q, index) => this.subscribe(index));
  };
  loadMore = () => {
    this.sources.forEach((source, index) => {
      if (source.more && !source.loading) this.subscribe(index);
    });
  };
  close() {
    this.active = false;
    this.generation++;
    clearTimeout(this.timer);
    this.stops.splice(0).forEach((stop) => stop());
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
      source.pages.flat().forEach((item) => items.set(item.id, item)),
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
    this.stops.push(
      watchQuery(
        query(
          this.queries[index],
          ...(source.cursor ? [startAfter(source.cursor)] : []),
          limit(this.pageSize + 1),
        ),
        (snapshot) => {
          if (!this.active || generation !== this.generation) return;
          if (previous) {
            // Compare committed snapshots: pending-write callbacks were intentionally
            // ignored, so a later metadata-only commit can still contain changed data.
            if (!snapshotEqual(previous, snapshot)) this.refresh();
            return;
          }
          previous = snapshot;
          if (this.error === 'Loading took too long. Check your connection and retry.')
            this.error = null;
          source.pages[page] = records<T>(snapshot).slice(0, this.pageSize);
          source.cursor = snapshot.docs[this.pageSize - 1] ?? snapshot.docs.at(-1);
          source.more = snapshot.size > this.pageSize;
          source.ready = true;
          source.loading = false;
          this.emit();
        },
        (error) => {
          if (!this.active || generation !== this.generation) return;
          this.error = error.message;
          source.loading = false;
          this.emit();
        },
      ),
    );
  }
}
