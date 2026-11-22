import { useEffect, useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import Button from '@mui/material/Button';
import { faRotateRight, faTrashCan } from '@fortawesome/free-solid-svg-icons';
import { Icon } from '@/components/icon';
import { Input } from '@/components/ui/input';
import { ErrorMessage } from '@/components/feedback';
import { useWorkspace } from '@/data/workspace-context';
import {
  deleteEntities,
  deletionCounts,
  prepareDeletion,
  type DeletionPlan,
  type DeletionRead,
  type DeletionTarget,
} from '@/data/entity-deletion';
import { errorMessage } from '@/domain/validation';

export function DeleteDialog({
  target,
  onClose,
  onDeleted = onClose,
}: {
  target: DeletionTarget;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const { repo } = useWorkspace();
  const [plan, setPlan] = useState<DeletionPlan | null>(null);
  const [loading, setLoading] = useState<'checking' | 'slow' | 'finished'>('checking');
  const [pending, setPending] = useState<DeletionRead[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => setLoading('slow'), 10000);
    void prepareDeletion(repo, target, (reads) => {
      if (active) setPending(reads);
    })
      .then((value) => {
        if (active) setPlan(value);
      })
      .catch((failure: unknown) => {
        if (active) setError(errorMessage(failure));
      })
      .finally(() => {
        clearTimeout(timer);
        if (active) setLoading('finished');
      });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [repo, target, attempt]);
  async function remove() {
    if (!plan || confirmation !== 'DELETE' || busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteEntities(repo, plan);
      onDeleted();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  const counts = plan && deletionCounts(plan);
  const name = target.kind === 'epic' ? 'Epic' : target.kind === 'story' ? 'Story' : 'Task';
  return (
    <Dialog
      open
      title={`Delete ${name} permanently?`}
      description="This cannot be undone. Task status timestamps will be deleted. Saved Reviews will be kept."
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <p className="archive-title">{target.entity.title}</p>
      {loading !== 'finished' && (
        <p className="muted" role="status">
          {loading === 'slow'
            ? `Still checking ${pending.join(' and ') || 'items'}. You can keep waiting or retry.`
            : 'Checking items to delete…'}
        </p>
      )}
      {counts && (
        <div className="delete-scope" aria-label="Items to permanently delete">
          <p>This will permanently delete:</p>
          <ul>
            {counts.epic > 0 && <li>{counts.epic} Epic</li>}
            {counts.story > 0 && (
              <li>
                {counts.story} {counts.story === 1 ? 'Story' : 'Stories'}
              </li>
            )}
            {counts.task > 0 && (
              <li>
                {counts.task} {counts.task === 1 ? 'Task' : 'Tasks'}
              </li>
            )}
          </ul>
        </div>
      )}
      {plan && (
        <div className="field">
          <label htmlFor="delete-confirmation">Type DELETE to confirm</label>
          <Input
            id="delete-confirmation"
            autoComplete="off"
            spellCheck={false}
            value={confirmation}
            disabled={busy}
            onChange={(event) => setConfirmation(event.target.value)}
          />
        </div>
      )}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {loading !== 'checking' && !plan && (
        <Button
          variant="outlined"
          startIcon={<Icon icon={faRotateRight} />}
          onClick={() => {
            setLoading('checking');
            setError(null);
            setAttempt((value) => value + 1);
          }}
        >
          Retry loading
        </Button>
      )}
      <div className="form-actions">
        <Button variant="text" disabled={busy} onClick={onClose} data-autofocus="">
          Cancel
        </Button>
        <Button
          color="error"
          startIcon={<Icon icon={faTrashCan} />}
          disabled={loading !== 'finished' || !plan || confirmation !== 'DELETE' || busy}
          onClick={() => void remove()}
        >
          {busy ? 'Deleting…' : 'Delete permanently'}
        </Button>
      </div>
    </Dialog>
  );
}
