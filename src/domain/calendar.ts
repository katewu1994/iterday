import type { Temporal as Calendar } from 'temporal-polyfill';

// Do not attach an instant to a day selected in a calendar. A Tokyo date can
// even be absent from the device's local calendar after a time zone change.
const native = (globalThis as typeof globalThis & { Temporal?: typeof Calendar }).Temporal;
export const Temporal = native?.PlainDate ? native : (await import('temporal-polyfill')).Temporal;

export function plainDate(value: string) {
  if (typeof value !== 'string' || value.startsWith('0000-') || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error('Choose a valid calendar date.');
  return Temporal.PlainDate.from(value);
}
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    plainDate(value);
    return true;
  } catch {
    return false;
  }
}
export function dateKey(value: Calendar.PlainDate) {
  if (value.year < 1 || value.year > 9999)
    throw new Error('The schedule is outside the supported date range.');
  return value.toString();
}
