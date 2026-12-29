import type { Query } from 'firebase/firestore';
import type { Repository } from './repository';
import { countQuery } from './query-client';

// Overview can request fourteen chart counts plus two per project or Story
// at once. Leave room for foreground work and the live Firestore channel.
// A queue belongs to one mounted workspace. It never caches query results.
const limit = 4;
type Pool = { active: number; waiting: Set<() => void> };
const pools = new WeakMap<Repository, Pool>();

async function read(repo: Repository, query: Query, signal: AbortSignal) {
  signal.throwIfAborted();
  repo.assertCurrent();
  try {
    return await countQuery(query);
  } catch (error) {
    // One lost connection should not discard a complete set of totals.
    // Retry only the failed read, never an offline or unauthorized request.
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'unavailable'))
      throw error;
    signal.throwIfAborted();
    if (!navigator.onLine) throw error;
    await new Promise((resolve) => setTimeout(resolve, 100));
    signal.throwIfAborted();
    repo.assertCurrent();
    if (!navigator.onLine) throw error;
    return countQuery(query);
  }
}

export function dashboardCount(repo: Repository, query: Query, signal: AbortSignal) {
  let pool = pools.get(repo);
  if (!pool) {
    pool = { active: 0, waiting: new Set() };
    pools.set(repo, pool);
  }
  return enqueue(pool, () => read(repo, query, signal), signal);
}

function enqueue(pool: Pool, request: () => Promise<number>, signal: AbortSignal) {
  return new Promise<number>((resolve, reject) => {
    signal.throwIfAborted();
    function cancel() {
      pool.waiting.delete(start);
      reject(signal.reason);
    }
    function start() {
      signal.removeEventListener('abort', cancel);
      pool.active++;
      void request()
        .then(resolve, reject)
        .finally(() => {
          pool.active--;
          const next = pool.waiting.values().next().value;
          if (next) {
            pool.waiting.delete(next);
            next();
          }
        });
    }
    if (pool.active < limit) start();
    else {
      pool.waiting.add(start);
      signal.addEventListener('abort', cancel, { once: true });
    }
  });
}
