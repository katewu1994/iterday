import { useT } from '@/i18n/language';
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Check, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { ErrorMessage, Loading } from '@/components/feedback';
import { useWorkspace } from '@/data/workspace-context';
import { useSpace } from '@/data/space-context';
import type { EpicGraph } from '@/domain/scheduling';
import { baselineItems } from '@/domain/baselines';
import { errorMessage } from '@/domain/validation';
import { readEpicGraph } from '@/data/epic-graph';
import { useRequest } from '@/data/use-planning';
import { saveBaseline, baselineSchema, MAX_BASELINE_TASKS } from '@/data/baselines';
import { useUnsavedChanges } from '@/lib/use-unsaved-changes';

export function BaselineDialog({
  epicId,
  onClose,
  onSaved,
  initialGraph,
}: {
  epicId: string;
  initialGraph?: EpicGraph;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const t = useT();
  const { repo } = useWorkspace();
  const { team, permissions } = useSpace();
  const [id] = useState(() => repo.newId());
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { isDirty, isSubmitting, errors },
  } = useForm<z.infer<typeof baselineSchema>>({
    resolver: zodResolver(baselineSchema),
    defaultValues: { name: '', reason: '' },
  });
  useUnsavedChanges(!saved && (isDirty || isSubmitting));
  // Freeze the complete committed chart at open. Do not let another edit
  // silently alter this preview. The transaction verifies all rows again.
  const [snapshot, setSnapshot] = useState(() =>
    initialGraph?.scope === repo.key && initialGraph.epic.id === epicId ? initialGraph : null,
  );
  const load = useCallback(() => readEpicGraph(repo, epicId, false), [repo, epicId]);
  const source = useRequest(snapshot ? null : load);
  const graph = snapshot ?? source.value;
  const rows = graph ? baselineItems(graph) : [];
  const limit =
    !permissions.manage || repo.planningMode !== 'full'
      ? t('You don’t have permission to save a baseline.')
      : graph?.epic.status === 'archived'
        ? t('Restore the Epic first.')
        : graph && !rows.length
          ? t('Add at least one visible task before saving a baseline.')
          : rows.length > MAX_BASELINE_TASKS
            ? t('This Epic exceeds the limit of {count} tasks per version.', {
                count: MAX_BASELINE_TASKS,
              })
            : '';
  async function save(input: z.infer<typeof baselineSchema>) {
    if (!graph || limit || isSubmitting) return;
    setError('');
    try {
      await saveBaseline(repo, graph, input, id);
      setSaved(true);
      onSaved?.(id);
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isSubmitting) onClose();
      }}
      title={saved ? t('Baseline saved') : t('Save baseline')}
      description={
        saved
          ? t('This version is read only.')
          : t(
              'Capture the current plan for this entire Epic, including Done tasks. Filters do not change the scope.',
            )
      }
    >
      {saved ? (
        <div className="stack">
          <p role="status" className="row">
            <Check size={18} /> {t('{count} tasks saved.', { count: rows.length })}
          </p>
          <div className="form-actions">
            <Button variant="outline" onClick={onClose}>
              {t('Close')}
            </Button>
            <Button asChild>
              <Link
                onClick={onClose}
                to={repo.base + '/baselines/' + encodeURIComponent(epicId) + '?base=' + id}
              >
                {t('Compare')}
              </Link>
            </Button>
          </div>
        </div>
      ) : (
        <form noValidate onSubmit={handleSubmit(save)}>
          <div className="capture-summary">
            {source.loading ? (
              <Loading label={t('Checking the full Epic…')} />
            ) : source.error ? (
              <ErrorMessage>{source.error}</ErrorMessage>
            ) : (
              graph && (
                <>
                  <h3>
                    {team?.name ?? t('Personal')} · {graph.epic.title}
                  </h3>
                  <p>
                    {t(
                      '{included} included · {unscheduled} unscheduled · {archived} archived tasks excluded',
                      {
                        included: rows.length,
                        unscheduled: rows.filter((task) => !task.plannedStartDate).length,
                        archived: graph.tasks.length - rows.length,
                      },
                    )}
                  </p>
                </>
              )
            )}
            {(source.error || error) && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setError('');
                  setSnapshot(null);
                  source.retry();
                }}
              >
                <RefreshCw /> {t('Refresh preview')}
              </Button>
            )}
          </div>
          <label className="field">
            {t('Version name')}
            <Input {...register('name')} required maxLength={80} autoComplete="off" />
            {errors.name && (
              <span role="alert" className="field-error">
                {t.message(errors.name.message)}
              </span>
            )}
          </label>
          <label className="field">
            {t('Reason (optional)')}
            <Textarea rows={2} {...register('reason')} maxLength={1000} />
            {errors.reason && (
              <span role="alert" className="field-error">
                {t.message(errors.reason.message)}
              </span>
            )}
          </label>
          <p className="muted text-xs">
            {t(
              'Saved versions retain task and Story titles and planned dates, even after deletion.',
            )}{' '}
            {team
              ? t('All team members can read this version.')
              : t('Only you can read this version.')}
          </p>
          {(limit || error) && <ErrorMessage>{limit || error}</ErrorMessage>}
          <div className="form-actions">
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={isSubmitting || !graph || !!limit}>
              {isSubmitting ? t('Saving…') : t('Save baseline')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
