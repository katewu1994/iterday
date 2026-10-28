import { addDays, format, startOfDay, startOfISOWeek } from 'date-fns';
import { formatInTimeZone, fromZonedTime, toZonedTime } from 'date-fns-tz';
import { isCalendarDate } from './validation';
export const TIME_ZONE = 'Asia/Tokyo';
export const todayKey = (now = new Date()) => formatInTimeZone(now, TIME_ZONE, 'yyyy-MM-dd');
export function localDate(key: string) {
  if (!isCalendarDate(key)) throw new Error('Choose a valid date.');
  return toZonedTime(fromZonedTime(`${key}T12:00:00`, TIME_ZONE), TIME_ZONE);
}
export function shiftDate(key: string, days: number) {
  return format(addDays(localDate(key), days), 'yyyy-MM-dd');
}
export function period(type: 'daily' | 'weekly', key: string) {
  const local = localDate(key);
  const start = type === 'daily' ? startOfDay(local) : startOfISOWeek(local);
  const end = addDays(start, type === 'daily' ? 1 : 7);
  const periodKey = format(start, type === 'daily' ? 'yyyy-MM-dd' : "RRRR-'W'II");
  return {
    type,
    periodKey,
    id: `${type}_${periodKey}`,
    start: fromZonedTime(start, TIME_ZONE),
    end: fromZonedTime(end, TIME_ZONE),
    startKey: format(start, 'yyyy-MM-dd'),
    endKey: format(addDays(end, -1), 'yyyy-MM-dd'),
  };
}
export function displayDate(key: string, pattern = 'MMM d, yyyy') {
  if (!isCalendarDate(key)) return 'Invalid date';
  return format(localDate(key), pattern);
}
export function formatEventTime(date: Date) {
  return formatInTimeZone(date, TIME_ZONE, 'MMM d · HH:mm');
}
