import { en, type Translate, type Language } from '@/i18n/translate';
import { plainDate } from '@/domain/calendar';
import type { Task, Story } from '@/domain/types';
import { addCalendarDays, daysBetween, type TaskPlan } from '@/domain/scheduling';
import { isCalendarDate } from '@/domain/validation';

export type Scale = 'days' | 'weeks';
export interface TimeAxis {
  start: string;
  end: string;
  width: number;
  unit: number;
  step: number;
  months: { label: string; width: number }[];
  ticks: { key: string; label: string; weekend: boolean; width: number }[];
}
const monthsShort = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
export function monthDay(key: string, t: Translate = en) {
  if (!isCalendarDate(key)) return t('Invalid date');
  const date = plainDate(key);
  if (t.lang === 'ja') return date.month + '月' + date.day + '日';
  return monthsShort[date.month - 1] + ' ' + date.day;
}
const weekdays = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const first = '0001-01-01',
  last = '9999-12-31';
export function shiftWindow(day: string, delta: number) {
  try {
    return addCalendarDays(day, delta);
  } catch {
    return delta < 0 ? first : last;
  }
}
// Keep DOM size independent of a project's calendar range. Anchors can
// jump directly to a task, today or a new window, even years away.
export function timeAxis(anchor: string, scale: Scale, lang: Language = 'en'): TimeAxis {
  const unit = scale === 'days' ? 38 : 14;
  const step = scale === 'days' ? 1 : 7;
  const days = scale === 'days' ? 140 : 364;
  const max = addCalendarDays(last, -days + 1);
  const center = shiftWindow(anchor, -days / 2);
  const date = center > max ? max : center;
  const start = shiftWindow(date, 1 - plainDate(date).dayOfWeek);
  // Include the final partial week even when the calendar ends mid-week.
  const length = date === max ? daysBetween(start, last) + 1 : days;
  const startDate = plainDate(start);
  const months: TimeAxis['months'] = [];
  const ticks: TimeAxis['ticks'] = [];
  for (let n = 0; n < length; n += step) {
    const width = unit * Math.min(step, length - n);
    const t = startDate.add({ days: n });
    const month = monthsShort[t.month - 1];
    const year = String(t.year).padStart(4, '0');
    const label = lang === 'ja' ? `${year}年${t.month}月` : month + ' ' + year;
    if (months.at(-1)?.label === label) months.at(-1)!.width += width;
    else months.push({ label, width });
    const title =
      lang === 'ja'
        ? step === 1
          ? `${t.day}(${'月火水木金土日'[t.dayOfWeek - 1]})`
          : `第${t.weekOfYear}週 · ${t.month}/${t.day}`
        : step === 1
          ? weekdays[t.dayOfWeek - 1] + ' ' + t.day
          : 'W' + String(t.weekOfYear).padStart(2, '0') + ' · ' + month + ' ' + t.day;
    ticks.push({ width, key: t.toString(), label: title, weekend: step === 1 && t.dayOfWeek > 5 });
  }
  return {
    start,
    end: addCalendarDays(start, length - 1),
    unit,
    step,
    width: length * unit,
    months,
    ticks,
  };
}
export function timePosition(axis: TimeAxis, date: string) {
  return daysBetween(axis.start, date) * axis.unit;
}
export function markerPosition(axis: TimeAxis, key?: string | null) {
  return key && isCalendarDate(key) && key >= axis.start && key <= axis.end
    ? timePosition(axis, key) + axis.unit / 2
    : null;
}
export function barRange(axis: TimeAxis, plan: Partial<TaskPlan>) {
  const { plannedStartDate: a, plannedFinishDate: b } = plan;
  if (
    !a ||
    !b ||
    a > axis.end ||
    b < axis.start ||
    a > b ||
    !isCalendarDate(a) ||
    !isCalendarDate(b)
  )
    return null;
  const start = Math.max(0, timePosition(axis, a));
  const end = Math.min(axis.width, timePosition(axis, b) + axis.unit);
  return {
    left: start + 2,
    width: Math.max(4, end - start - 4),
    cutStart: a < axis.start,
    cutEnd: b > axis.end,
  };
}

export function summaryRange(
  axis: TimeAxis,
  tasks: Task[],
  plans: Map<string, TaskPlan>,
  t: Translate = en,
) {
  let start: string | null = null,
    end: string | null = null;
  let done = 0,
    unscheduled = 0;
  for (const task of tasks) {
    if (task.status === 'done') done++;
    const plan = plans.get(task.id) ?? task;
    if (!plan.plannedStartDate || !plan.plannedFinishDate) {
      unscheduled++;
      continue;
    }
    if (!start || plan.plannedStartDate < start) start = plan.plannedStartDate;
    if (!end || plan.plannedFinishDate > end) end = plan.plannedFinishDate;
  }
  const span = barRange(axis, { plannedStartDate: start, plannedFinishDate: end });
  const dates = start && end ? start + ' – ' + end : t('No planned dates');
  const label =
    t('{done}/{total} done', { done, total: tasks.length }) +
    (unscheduled ? ' · ' + t('{count} unscheduled', { count: unscheduled }) : '');
  return { span, dates, label };
}
export const storyHeight = 46;
export const taskHeight = 82;
export type ChartRow = (
  { type: 'task'; task: Task } | { type: 'story'; story: Story; tasks: Task[] }
) & { y: number };
export function chartRows(stories: Story[], tasks: Task[], folded: Set<string>) {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    if (!groups.has(task.storyId)) groups.set(task.storyId, []);
    groups.get(task.storyId)!.push(task);
  }
  const rows: ChartRow[] = [];
  let y = 0;
  for (const story of stories) {
    const items = groups.get(story.id);
    if (!items) continue;
    rows.push({ type: 'story', y, story, tasks: items });
    y += storyHeight;
    if (folded.has(story.id)) continue;
    for (const task of items) {
      rows.push({ type: 'task', y, task });
      y += taskHeight;
    }
  }
  return { rows, height: y };
}

export interface Point {
  x: number;
  y: number;
}
export function connectorPath(from: Point, to: Point) {
  const { x, y } = from;
  const direction = to.y > y ? 1 : -1;
  if (to.x - x >= 24) {
    const cx = x + Math.min(18, (to.x - x) / 2);
    return `M${x},${y} H${cx - 4} q4,0 4,${4 * direction} V${to.y - 4 * direction} q0,${4 * direction} 4,${4 * direction} H${to.x}`;
  }
  // Adjacent and overlapping bars use the free space between rows.
  const between = y + direction * (taskHeight / 2 - 2);
  return `M${x},${y} h8 q4,0 4,${direction * 4} V${between - direction * 4} q0,${direction * 4} -4,${direction * 4} H${to.x - 8} q-4,0 -4,${direction * 4} V${to.y - direction * 4} q0,${direction * 4} 4,${direction * 4} H${to.x}`;
}
