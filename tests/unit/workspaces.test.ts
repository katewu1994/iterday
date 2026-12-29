import { taskFilters } from '@/data/queries';
import { expect, it, vi } from 'vitest';
import type { Firestore } from 'firebase/firestore';
import { workspaceSession } from '@/data/session';
import { notifyDataChanged, onDataChanged } from '@/data/query-client';
import { assignmentValue, teamPermissions } from '@/domain/workspaces';

it('drops stale callbacks when another identity or another mount owns the workspace', () => {
  let uid = 'demo-a';
  const create = () => workspaceSession({} as Firestore, uid, 'team', () => uid, vi.fn(), 'full');
  const old = create();
  expect(() => old.repo.assertCurrent()).toThrow();
  const close = old.mount();
  old.repo.assertCurrent();
  uid = 'demo-b';
  expect(() => old.repo.assertCurrent()).toThrow();
  close();
  uid = 'demo-a';
  const fresh = create();
  const unmount = fresh.mount();
  expect(() => old.repo.assertCurrent()).toThrow();
  const observe = vi.fn();
  const stop = onDataChanged(fresh.repo, observe);
  notifyDataChanged(old.repo);
  expect(observe).not.toHaveBeenCalled();
  notifyDataChanged(fresh.repo);
  stop();
  unmount();
  notifyDataChanged(fresh.repo);
  expect(observe).toHaveBeenCalledTimes(1);
});
it('keeps team roles independent from assignment and allows leaving a read-only team', () => {
  expect(teamPermissions('admin', false)).toMatchObject({
    manage: true,
    delete: false,
    transfer: false,
    archive: false,
    assign: true,
  });
  expect(teamPermissions('member', true)).toMatchObject({
    leave: true,
    manage: false,
    assign: false,
    edit: false,
  });
  expect(teamPermissions('owner', true)).toMatchObject({
    leave: false,
    archive: true,
    delete: false,
    transfer: false,
  });
  expect(teamPermissions('member', false, 'read-only')).toMatchObject({
    edit: true,
    assign: false,
  });
  expect(assignmentValue('me', 'mine')).toBe('me');
  expect(assignmentValue('me', 'unassigned')).toBeNull();
  expect(assignmentValue('me', 'all')).toBeUndefined();
});

it('reserves the Firestore query budget when combining parent, status, assignee and due date filters', () => {
  const ids = Array.from({ length: 60 }, (_, i) => 'story-' + i);
  expect(taskFilters([...ids, ...ids])).toHaveLength(2);
  expect(taskFilters([], 'doing')).toEqual([]);
  expect(taskFilters(ids, 'doing')).toHaveLength(2);
  expect(taskFilters(ids.slice(0, 24), 'doing', 1)).toHaveLength(1);
  expect(taskFilters(ids.slice(0, 25), 'doing', 1)).toHaveLength(2);
  expect(taskFilters(ids, 'doing', 1)).toHaveLength(3);
  expect(taskFilters(ids.slice(0, 19), 'todo', 2)).toHaveLength(1);
  expect(taskFilters(ids, 'todo', 2)).toHaveLength(4);
});
