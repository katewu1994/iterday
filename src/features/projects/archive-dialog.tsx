import { useT } from '@/i18n/language';
import { useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ErrorMessage } from '@/components/feedback';
import { useSpace } from '@/data/space-context';
import { useWorkspace } from '@/data/workspace-context';
import { errorMessage } from '@/domain/validation';
import {
  storyStatuses,
  statusLabels,
  type AnyEntity,
  type EntityKind,
  type Epic,
  type Story,
  type Task,
} from '@/domain/types';
export interface ArchiveTarget {
  kind: EntityKind;
  entity: AnyEntity;
  restore?: boolean;
}
export function ArchiveDialog({ target, onClose }: { target: ArchiveTarget; onClose: () => void }) {
  const t = useT();
  const { repo } = useWorkspace();
  const { team } = useSpace();
  const [operation] = useState(() => repo.newId());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const verb = target.restore ? t('Restore') : t('Archive');
  async function save() {
    setBusy(true);
    setError(null);
    try {
      if (target.kind === 'epic')
        await repo.archiveEpic(target.entity as Epic, !target.restore, operation);
      if (target.kind === 'task')
        await repo.archiveTask(target.entity as Task, !target.restore, operation);
      if (target.kind === 'story') {
        if (target.restore && !status) throw new Error('Choose a status to restore this Story.');
        await repo.setStoryStatus(
          target.entity as Story,
          target.restore ? (status as Story['status']) : 'archived',
          operation,
        );
      }
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={t(target.restore ? 'Restore {kind}?' : 'Archive {kind}?', { kind: t(target.kind) })}
      description={
        target.restore
          ? t('Restore the parent first. Individually archived children will stay archived.')
          : target.kind === 'epic'
            ? t(
                'Every Story must be Completed and every task Done, unless archived. The Epic will leave active views and you can restore it later.',
              )
            : t(
                'This item will leave active views. Its history stays available and you can restore it later.',
              )
      }
    >
      <p className="muted text-xs">{team?.name ?? t('Personal')}</p>
      <p className="archive-title">{target.entity.title}</p>
      {target.restore && target.kind === 'story' && (
        <div className="field">
          <label htmlFor="restore-status">{t('Restore to')}</label>
          <select
            id="restore-status"
            className="field-input"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">{t('Choose a status')}</option>
            {storyStatuses.map((s) => (
              <option key={s} value={s}>
                {t.label(statusLabels[s])}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <div className="form-actions">
        <Button type="button" data-safe-action variant="ghost" disabled={busy} onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          variant={target.restore ? 'default' : 'destructive'}
          disabled={busy}
          onClick={() => void save()}
        >
          {busy ? t('Saving…') : verb}
        </Button>
      </div>
    </Dialog>
  );
}
