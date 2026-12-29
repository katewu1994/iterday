import { useT } from '@/i18n/language';
import { useEffect, useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ErrorMessage } from '@/components/feedback';
import { DependencyList } from './dependency-list';
import { useSpace } from '@/data/space-context';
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
  const t = useT();
  const { repo } = useWorkspace();
  const { team } = useSpace();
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
  const name =
    target.kind === 'epic' ? t('Epic') : target.kind === 'story' ? t('Story') : t('Task');
  return (
    <Dialog
      open
      title={t('Delete {kind} permanently?', { kind: name })}
      description={t(
        'This cannot be undone. Task status timestamps will be deleted. Saved Reviews will be kept.',
      )}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <p className="muted text-xs">{team?.name ?? t('Personal')}</p>
      <p className="archive-title">{target.entity.title}</p>
      {loading !== 'finished' && (
        <p className="muted" role="status">
          {loading === 'slow' && pending.length
            ? t('Still checking {items}. You can keep waiting or retry.', {
                items: new Intl.ListFormat(t.lang).format(pending.map((read) => t(read))),
              })
            : t('Checking items to delete…')}
        </p>
      )}
      {counts && (
        <div className="delete-scope" aria-label={t('Items to permanently delete')}>
          <p>{t('This will permanently delete:')}</p>
          <ul>
            {counts.epic > 0 && <li>{t('{count} Epic', { count: counts.epic })}</li>}
            {counts.story > 0 && (
              <li>
                {t(counts.story === 1 ? '{count} Story' : '{count} Stories', {
                  count: counts.story,
                })}
              </li>
            )}
            {counts.task > 0 && (
              <li>
                {t(counts.task === 1 ? '{count} Task' : '{count} Tasks', { count: counts.task })}
              </li>
            )}
            {!!plan?.dependencies.length && (
              <li>{t('{count} dependencies', { count: plan.dependencies.length })}</li>
            )}
          </ul>
          {plan && plan.dependencies.length > 0 && (
            <DependencyList title={t('Links to remove')} links={plan.dependencies} />
          )}
          <p className="muted">
            {t(
              'Saved baselines keep the original titles and dates. They cannot restore deleted items.',
            )}
          </p>
        </div>
      )}
      {plan && (
        <div className="field">
          <label htmlFor="delete-confirmation">{t('Type DELETE to confirm')}</label>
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
          variant="outline"
          onClick={() => {
            setLoading('checking');
            setError(null);
            setAttempt((value) => value + 1);
          }}
        >
          {t('Retry loading')}
        </Button>
      )}
      <div className="form-actions">
        <Button type="button" data-safe-action variant="ghost" disabled={busy} onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          variant="destructive"
          disabled={loading !== 'finished' || !plan || confirmation !== 'DELETE' || busy}
          onClick={() => void remove()}
        >
          {busy ? t('Deleting…') : t('Delete permanently')}
        </Button>
      </div>
    </Dialog>
  );
}
