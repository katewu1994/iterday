import { useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import Button from '@mui/material/Button';
import { faBoxArchive, faRotateLeft } from '@fortawesome/free-solid-svg-icons';
import { Select } from '@/components/ui/input';
import { Icon } from '@/components/icon';
import { ErrorMessage } from '@/components/feedback';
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
  const { repo } = useWorkspace();
  const [operation] = useState(() => repo.newId());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const verb = target.restore ? 'Restore' : 'Archive';
  async function save() {
    setBusy(true);
    setError(null);
    try {
      if (target.kind === 'epic') await repo.archiveEpic(target.entity as Epic, !target.restore);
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
      title={`${verb} ${target.kind}?`}
      description={
        target.restore
          ? 'Restore the parent first. Individually archived children will stay archived.'
          : target.kind === 'epic'
            ? 'Every Story must be Completed and every task Done, unless archived. The Epic will leave active views and you can restore it later.'
            : 'This item will leave active views. Its history stays available and you can restore it later.'
      }
    >
      <p className="archive-title">{target.entity.title}</p>
      {target.restore && target.kind === 'story' && (
        <div className="field">
          <label htmlFor="restore-status">Restore to</label>
          <Select id="restore-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Choose a status</option>
            {storyStatuses.map((s) => (
              <option key={s} value={s}>
                {statusLabels[s]}
              </option>
            ))}
          </Select>
        </div>
      )}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <div className="form-actions">
        <Button variant="text" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button
          color={target.restore ? 'primary' : 'error'}
          disabled={busy}
          startIcon={<Icon icon={target.restore ? faRotateLeft : faBoxArchive} />}
          onClick={() => void save()}
        >
          {busy ? 'Saving…' : verb}
        </Button>
      </div>
    </Dialog>
  );
}
