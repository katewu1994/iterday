import { formatInTimeZone } from 'date-fns-tz';
import { isCalendarDate, plainDate, Temporal } from './calendar';

export const TIME_ZONE = 'Asia/Tokyo';
export const todayKey = (now = new Date()) =>
  Temporal.Instant.fromEpochMilliseconds(now.getTime())
    .toZonedDateTimeISO(TIME_ZONE)
    .toPlainDate()
    .toString();

export function shiftDate(key: string, days: number) {
  return plainDate(key).add({ days }).toString();
}
export function period(type: 'daily' | 'weekly', key: string) {
  const day = plainDate(key);
  const start = type === 'daily' ? day : day.subtract({ days: day.dayOfWeek - 1 });
  const end = start.add({ days: type === 'daily' ? 1 : 7 });
  const periodKey =
    type === 'daily'
      ? key
      : String(start.yearOfWeek).padStart(4, '0') +
        '-W' +
        String(start.weekOfYear).padStart(2, '0');
  return {
    type,
    periodKey,
    id: `${type}_${periodKey}`,
    start: new Date(start.toZonedDateTime(TIME_ZONE).epochMilliseconds),
    end: new Date(end.toZonedDateTime(TIME_ZONE).epochMilliseconds),
    startKey: start.toString(),
    endKey: end.subtract({ days: 1 }).toString(),
  };
}
export function displayDate(key: string, pattern = 'MMM d, yyyy', lang: 'en' | 'ja' = 'en') {
  if (!isCalendarDate(key)) return lang === 'ja' ? '無効な日付' : 'Invalid date';
  const day = plainDate(key);
  if (lang === 'ja' && (pattern.includes('MMM') || pattern.includes('EEE'))) {
    const weekday = '月火水木金土日'[day.dayOfWeek - 1];
    if (pattern === 'EEE') return weekday;
    const year = pattern.includes('yyyy') ? day.year + '年' : '';
    const name = pattern.includes('EEE') ? `（${weekday}）` : '';
    return `${year}${day.month}月${day.day}日${name}`;
  }
  const noon = day.toZonedDateTime({ timeZone: TIME_ZONE, plainTime: '12:00' });
  return formatInTimeZone(new Date(noon.epochMilliseconds), TIME_ZONE, pattern);
}
export function formatEventTime(date: Date, lang: 'en' | 'ja' = 'en') {
  return formatInTimeZone(date, TIME_ZONE, lang === 'ja' ? 'M月d日 HH:mm' : 'MMM d · HH:mm');
}

export function displayWeekRange(start: string, end: string, lang: 'en' | 'ja') {
  const short = 'MMM d';
  const long = 'MMM d, yyyy';
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return lang === 'ja'
    ? displayDate(start, long, lang) + '～' + displayDate(end, sameYear ? short : long, lang)
    : displayDate(start, sameYear ? short : long) + ' – ' + displayDate(end, long);
}
