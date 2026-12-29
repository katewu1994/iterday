import { useT } from '@/i18n/language';
import { useId } from 'react';
import { Input } from '@/components/ui/input';
import { workdayCount, workdayFinish, normalizePlan, type TaskPlan } from '@/domain/scheduling';
import { errorMessage, isCalendarDate } from '@/domain/validation';

interface PlanProps {
  value: TaskPlan;
  onChange: (next: TaskPlan) => void;
  linked?: boolean;
  lockedStart?: boolean;
  disabled?: boolean;
}
export function checkPlan(value: TaskPlan) {
  try {
    return { normalized: normalizePlan(value), error: '' };
  } catch (e) {
    return { normalized: null, error: errorMessage(e) };
  }
}
export function PlanFields({ value, onChange, linked, lockedStart, disabled }: PlanProps) {
  const t = useT();
  const auto = value.scheduleMode === 'auto';
  const { plannedStartDate: start, plannedFinishDate: finish, durationWorkdays: duration } = value;
  function update(change: Partial<TaskPlan>) {
    const next = { ...value, ...change };
    const editingStart = 'plannedStartDate' in change;
    if (editingStart && !next.plannedStartDate) next.plannedFinishDate = null;
    if (next.scheduleMode === 'auto') {
      const a = next.plannedStartDate,
        b = next.plannedFinishDate;
      if (linked && editingStart) next.startNoEarlierThan = a;
      if ('durationWorkdays' in change || editingStart) {
        if (a && next.durationWorkdays) {
          try {
            next.plannedFinishDate = workdayFinish(a, next.durationWorkdays);
          } catch {
            next.plannedFinishDate = null;
          }
        } else if (!next.durationWorkdays) next.plannedFinishDate = null;
      } else if (a && b && a <= b && isCalendarDate(a) && isCalendarDate(b)) {
        try {
          next.durationWorkdays = workdayCount(a, b);
        } catch {
          next.durationWorkdays = null;
        }
      } else if ('plannedFinishDate' in change && !b) next.durationWorkdays = null;
    } else {
      next.startNoEarlierThan = null;
      next.durationWorkdays = null;
    }
    onChange(next);
  }
  const modeId = useId();
  const errorId = useId();
  const { normalized: aligned, error } = checkPlan(value);
  const realigned =
    aligned?.plannedStartDate &&
    (aligned.plannedStartDate !== start || aligned.plannedFinishDate !== finish);
  const needsStart = (!!finish && !start) || (!!start && !isCalendarDate(start));
  const invalidDuration =
    duration !== null && (!Number.isInteger(duration) || duration < 1 || duration > 100000);
  const problem = needsStart
    ? 'start'
    : invalidDuration
      ? 'duration'
      : value.startNoEarlierThan && !isCalendarDate(value.startNoEarlierThan)
        ? 'earliest'
        : 'finish';
  function feedback(field: string) {
    return error && field === problem ? { 'aria-invalid': true, 'aria-describedby': errorId } : {};
  }
  return (
    <fieldset disabled={disabled} className="plan-fields">
      <div className="field">
        <label htmlFor={modeId}>{t('Schedule mode')}</label>
        <select
          className="field-input"
          id={modeId}
          value={value.scheduleMode}
          onChange={(e) => update({ scheduleMode: e.target.value as TaskPlan['scheduleMode'] })}
        >
          <option value="auto">{t('Auto')}</option>
          <option value="manual">{t('Manual')}</option>
        </select>
        <p className="field-hint">
          {auto
            ? t('Mon–Fri · JST. Weekends move to the next workday.')
            : t('These dates stay fixed when predecessors change.')}
        </p>
      </div>
      <div className="form-grid">
        <label className="field">
          {t('Planned start')}
          <Input
            {...feedback('start')}
            type="date"
            required={!!finish}
            min="0001-01-01"
            max="9999-12-31"
            value={start ?? ''}
            disabled={lockedStart}
            onChange={(e) => update({ plannedStartDate: e.target.value || null })}
          />
        </label>
        <label className="field">
          {t('Planned finish')}
          <Input
            {...feedback('finish')}
            type="date"
            required={!!start && (!auto || duration === null)}
            value={finish ?? ''}
            min={start ?? '0001-01-01'}
            max="9999-12-31"
            onChange={(e) => update({ plannedFinishDate: e.target.value || null })}
          />
        </label>
      </div>
      {auto && (
        <div className="form-grid">
          <label className="field">
            {t('Duration (workdays)')}
            <Input
              {...feedback('duration')}
              type="number"
              min={1}
              max={100000}
              step={1}
              inputMode="numeric"
              value={duration ?? ''}
              onChange={(e) =>
                update({ durationWorkdays: e.target.value ? e.target.valueAsNumber : null })
              }
            />
          </label>
          <label className="field">
            {t('Start no earlier than')}
            <Input
              {...feedback('earliest')}
              type="date"
              min="0001-01-01"
              max="9999-12-31"
              disabled={lockedStart}
              value={value.startNoEarlierThan ?? ''}
              onChange={(e) => update({ startNoEarlierThan: e.target.value || null })}
            />
          </label>
        </div>
      )}
      {auto && linked && !lockedStart && (
        <p className="field-hint">
          {t(
            'Editing the start adds a constraint. Clear the earliest date to follow predecessors as soon as possible.',
          )}
        </p>
      )}
      {error ? (
        <p className="field-error" id={errorId} role="alert">
          {t.message(error)}
        </p>
      ) : (
        realigned && (
          <p className="field-hint" role="status">
            {t('Working dates ·')} {aligned.plannedStartDate} – {aligned.plannedFinishDate}
          </p>
        )
      )}
    </fieldset>
  );
}
