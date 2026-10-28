import { useEffect, useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ErrorMessage } from '@/components/feedback';
import { useWorkspace } from '@/data/workspace-context';
import {
  deleteEntities,
  deletionCounts,
  prepareDeletion,
  type DeletionPlan,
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
  const [operation] = useState(() => repo.newId());
  const [plan, setPlan] = useState<DeletionPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void prepareDeletion(repo, target)
      .then((value) => {
        if (active) setPlan(value);
      })
      .catch((failure: unknown) => {
        if (active) setError(errorMessage(failure));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [repo, target, attempt]);
  async function remove() {
    if (!plan || confirmation !== 'DELETE' || busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteEntities(repo, plan, operation);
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
      description="This cannot be undone. Activity History and saved Reviews will be kept."
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <p className="archive-title">{target.entity.title}</p>
      {loading && (
        <p className="muted" role="status">
          Checking items to delete…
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
      {!loading && !plan && (
        <Button
          variant="outline"
          onClick={() => {
            setLoading(true);
            setError(null);
            setAttempt((value) => value + 1);
          }}
        >
          Retry loading
        </Button>
      )}
      <div className="form-actions">
        <Button variant="ghost" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="destructive"
          disabled={loading || !plan || confirmation !== 'DELETE' || busy}
          onClick={() => void remove()}
        >
          {busy ? 'Deleting…' : 'Delete permanently'}
        </Button>
      </div>
    </Dialog>
  );
}
