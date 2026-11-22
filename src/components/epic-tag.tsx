import { faTag } from '@fortawesome/free-solid-svg-icons';
import type { Epic } from '@/domain/types';
import { Icon } from './icon';

export function EpicTag({
  epic,
  onEdit,
}: {
  epic: Pick<Epic, 'title' | 'tagColor'>;
  onEdit?: () => void;
}) {
  const content = (
    <>
      <Icon icon={faTag} className="epic-tag-icon" />
      <span>{epic.title}</span>
    </>
  );
  const color = epic.tagColor ?? 'neutral';
  return onEdit ? (
    <button
      type="button"
      className="epic-tag"
      data-color={color}
      aria-label={`Edit Epic tag: ${epic.title}`}
      title="Edit Epic tag"
      onPointerDown={(event) => event.stopPropagation()}
      onTouchStart={(event) => event.stopPropagation()}
      onClick={onEdit}
    >
      {content}
    </button>
  ) : (
    <span className="epic-tag" data-color={color}>
      {content}
    </span>
  );
}
