import type { AnyEntity } from '@/domain/types';

export class ConflictError extends Error {
  constructor() {
    super(
      'This item changed in another window. Your input is kept. Close and reopen it to review the latest version before trying again.',
    );
  }
}

export function assertBaseline(current: AnyEntity, baseline: AnyEntity) {
  if (
    current.id !== baseline.id ||
    !current.updatedAt?.isEqual(baseline.updatedAt) ||
    current.status !== baseline.status ||
    ('storyId' in current && (!('storyId' in baseline) || current.storyId !== baseline.storyId))
  )
    throw new ConflictError();
}
