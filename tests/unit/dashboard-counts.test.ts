import type { Query } from 'firebase/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dashboardCount } from '@/data/dashboard-counts';
import { countQuery } from '@/data/query-client';
import type { Repository } from '@/data/repository';

vi.mock('@/data/query-client', () => ({ countQuery: vi.fn() }));

const count = vi.mocked(countQuery);
const scope = () => ({ assertCurrent: vi.fn() }) as unknown as Repository;
const query = () => ({}) as Query;
const unavailable = { code: 'unavailable' };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  count.mockReset();
});

describe('dashboard aggregation scheduling', () => {
  it('bounds concurrent reads per workspace and retires obsolete work before dispatch', async () => {
    const repo = scope();
    const active = new AbortController();
    const stale = new AbortController();
    const queries = Array.from({ length: 9 }, query);
    const releases: ((value: number) => void)[] = [];
    count.mockImplementation(() => new Promise((resolve) => releases.push(resolve)));
    const running = queries.slice(0, 4).map((q) => dashboardCount(repo, q, active.signal));
    const cancelled = [4, 6].map((i) => dashboardCount(repo, queries[i], stale.signal));
    const waiting = [5, 7].map((i) => dashboardCount(repo, queries[i], active.signal));
    expect(count).toHaveBeenCalledTimes(4);
    count.mockResolvedValueOnce(8);
    expect(await dashboardCount(scope(), queries[8], active.signal)).toBe(8);
    expect(count).toHaveBeenCalledTimes(5);
    const cancelledResults = Promise.allSettled(cancelled);
    stale.abort();
    expect(await cancelledResults).toEqual(
      Array(2).fill({ status: 'rejected', reason: stale.signal.reason }),
    );
    count.mockResolvedValueOnce(5).mockResolvedValueOnce(7);
    releases.forEach((release, i) => release(i));
    expect(await Promise.all([...running, ...waiting])).toEqual([0, 1, 2, 3, 5, 7]);
    expect(count.mock.calls.map(([q]) => queries.indexOf(q))).toEqual([0, 1, 2, 3, 8, 5, 7]);
  });

  it('retries only the interrupted read once and never replays successful totals', async () => {
    vi.useFakeTimers();
    const repo = scope();
    const { signal } = new AbortController();
    const first = query();
    const second = query();
    count.mockRejectedValueOnce(unavailable).mockResolvedValueOnce(4).mockResolvedValueOnce(3);
    const result = Promise.all([first, second].map((q) => dashboardCount(repo, q, signal)));
    await vi.advanceTimersByTimeAsync(99);
    expect(count).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toEqual([3, 4]);
    expect(count.mock.calls[2][0]).toBe(first);

    count.mockRejectedValue(unavailable);
    const failed = expect(dashboardCount(repo, first, signal)).rejects.toBe(unavailable);
    await vi.runAllTimersAsync();
    await failed;
    expect(count).toHaveBeenCalledTimes(5);
  });

  it('surfaces denied and offline reads without retrying', async () => {
    const repo = scope();
    const { signal } = new AbortController();
    const denied = { code: 'permission-denied' };
    count.mockRejectedValueOnce(denied).mockRejectedValueOnce(unavailable);
    await expect(dashboardCount(repo, query(), signal)).rejects.toBe(denied);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await expect(dashboardCount(repo, query(), signal)).rejects.toBe(unavailable);
    expect(count).toHaveBeenCalledTimes(2);
  });

  it('checks cancellation, connectivity and workspace access again before retrying', async () => {
    vi.useFakeTimers();
    count.mockRejectedValue(unavailable);
    const controller = new AbortController();
    const { signal } = new AbortController();
    const suspended = scope();
    const aborted = expect(
      dashboardCount(scope(), query(), controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
    const revoked = expect(dashboardCount(suspended, query(), signal)).rejects.toThrow(
      'No longer active',
    );
    const offline = expect(dashboardCount(scope(), query(), signal)).rejects.toBe(unavailable);
    await vi.advanceTimersByTimeAsync(50);
    controller.abort();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    vi.mocked(suspended.assertCurrent).mockImplementation(() => {
      throw new Error('No longer active');
    });
    await vi.runAllTimersAsync();
    await Promise.all([aborted, revoked, offline]);
    expect(count).toHaveBeenCalledTimes(3);
  });
});
