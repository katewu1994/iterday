import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ErrorMessage } from '@/components/feedback';
import { nextTaskOrder } from '@/data/global-task-order';
import { useSpace } from '@/data/space-context';
import { useWorkspace } from '@/data/workspace-context';
import type { Story } from '@/domain/types';
import { errorMessage } from '@/domain/validation';
import { useT } from '@/i18n/language';
import { useUnsavedChanges } from '@/lib/use-unsaved-changes';

/** Add several To Do Tasks in a row without leaving the Board. */
export function QuickAdd({
  stories,
  storyId,
  disabled,
  onAdded,
  onExpand,
}: {
  stories: Story[];
  /** The filtered or only Story, when there is one. */
  storyId: string;
  disabled: boolean;
  onAdded: () => void;
  onExpand: (draft: { title: string; parentId?: string }) => void;
}) {
  const t = useT();
  const { repo } = useWorkspace();
  const { team } = useSpace();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Reuse one entity ID until this Task is saved, so a retry cannot duplicate it.
  const [operation, setOperation] = useState(() => repo.newId());
  const parent = storyId || (stories.some((s) => s.id === picked) ? picked : '');
  useUnsavedChanges(busy || (open && !!title.trim()));

  function close() {
    setOpen(false);
    setTitle('');
    setError(null);
    setOperation(repo.newId());
  }
  async function add() {
    if (busy) return;
    if (!title.trim()) return setError('Give this a title.');
    if (!parent) return setError('Choose a Story first.');
    setBusy(true);
    setError(null);
    try {
      await repo.createTask(
        {
          title,
          description: '',
          storyId: parent,
          priority: 'medium',
          dueDate: '',
          ...(team ? { assigneeUid: null } : {}),
        },
        await nextTaskOrder(repo),
        operation,
      );
      setTitle('');
      setOperation(repo.newId());
      onAdded();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  if (!open)
    return (
      <div className="quick-add">
        <button
          type="button"
          className="quick-add-open"
          aria-label={t('Add Task to To Do')}
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          <Plus size={16} aria-hidden="true" />
          {t('Add Task')}
        </button>
      </div>
    );
  return (
    <div className="quick-add">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
        onKeyDown={(event) => {
          // Escape also ends an IME composition; only a plain Escape closes.
          if (event.key === 'Escape' && !event.nativeEvent.isComposing && !busy) close();
        }}
      >
        <input
          autoFocus
          className="field-input"
          aria-label={t('Task title')}
          placeholder={t('Task title')}
          maxLength={240}
          readOnly={busy}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        {!storyId && (
          <select
            className="filter-select"
            aria-label={t('Story for the new Task')}
            value={parent}
            disabled={busy}
            onChange={(event) => setPicked(event.target.value)}
          >
            <option value="">{t('Choose a Story')}</option>
            {stories.map((story) => (
              <option key={story.id} value={story.id}>
                {story.title}
              </option>
            ))}
          </select>
        )}
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <div className="quick-add-actions">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              onExpand({ title: title.trim(), parentId: parent || undefined });
              close();
            }}
          >
            {t('More fields')}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={close}>
            {t('Close')}
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? t('Saving…') : t('Add')}
          </Button>
        </div>
      </form>
    </div>
  );
}
