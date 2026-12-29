import { useT } from '@/i18n/language';
import { Tag } from 'lucide-react';
import type { Epic } from '@/domain/types';

export function EpicTag({
  epic,
  onEdit,
}: {
  epic: Pick<Epic, 'title' | 'tagColor'>;
  onEdit?: () => void;
}) {
  const t = useT();
  const content = (
    <>
      <Tag size={11} aria-hidden="true" />
      <span>{epic.title}</span>
    </>
  );
  const color = epic.tagColor ?? 'neutral';
  return onEdit ? (
    <button
      type="button"
      className="epic-tag"
      data-color={color}
      aria-label={t('Edit Epic tag: {title}', { title: epic.title })}
      title={t('Edit Epic tag')}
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
