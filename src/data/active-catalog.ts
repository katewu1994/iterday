import { visibleStories } from '@/domain/selectors';
import type { Workspace } from '@/domain/types';
import type { Repository } from './repository';

// Session-local hints only. A mounted, server-confirmed catalog can identify
// likely parent paths for parallel reads, never replace a transactional read.
const catalogs = new WeakMap<Repository, ReadonlyMap<string, string>>();
export function activeCatalog(repo: Repository) {
  return catalogs.get(repo);
}
export function registerCatalog(repo: Repository, data: Workspace) {
  const parents = new Map(visibleStories(data).map((story) => [story.id, story.epicId]));
  catalogs.set(repo, parents);
  return () => {
    if (catalogs.get(repo) === parents) catalogs.delete(repo);
  };
}
