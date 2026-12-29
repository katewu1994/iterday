import { describe, expect, it } from 'vitest';
import { displayDate, period, shiftDate, todayKey } from '@/domain/dates';
describe('JST calendar and ISO week-year', () => {
  it.each([
    ['2021-01-01', '2020-W53', '2020-12-28', '2021-01-03'],
    ['2024-12-30', '2025-W01', '2024-12-30', '2025-01-05'],
    ['2026-10-25', '2026-W43', '2026-10-19', '2026-10-25'],
  ])('maps %s to the correct Monday-start ISO week', (date, key, start, end) => {
    const range = period('weekly', date);
    expect(range.periodKey).toBe(key);
    expect(range.id).toBe(`weekly_${key}`);
    expect(range.startKey).toBe(start);
    expect(range.endKey).toBe(end);
    expect(range.end.valueOf() - range.start.valueOf()).toBe(7 * 86400000);
  });
  it('crosses midnight and leap-day by calendar dates', () => {
    expect(todayKey(new Date('2026-10-21T14:59:59.999Z'))).toBe('2026-10-21');
    expect(todayKey(new Date('2026-10-21T15:00:00Z'))).toBe('2026-10-22');
    expect(shiftDate('2028-02-28', 1)).toBe('2028-02-29');
    expect(shiftDate('2028-02-29', 1)).toBe('2028-03-01');
  });
  it('uses fixed daily IDs and rejects invalid dates', () => {
    expect(period('daily', '2026-10-21').id).toBe('daily_2026-10-21');
    expect(() => period('weekly', '2026-02-30')).toThrow();
  });
  it('renders malformed stored dates without crashing while keeping period inputs strict', () => {
    for (const date of ['2026-10-32', '2026-02-29', '1900-02-29', '2026-99-99', '']) {
      expect(displayDate(date)).toBe('Invalid date');
      expect(() => period('daily', date)).toThrow();
    }
    expect(displayDate('2000-02-29', 'MM-dd')).toBe('02-29');
    expect(displayDate('2028-02-29', 'MM-dd')).toBe('02-29');
  });
});

it('binds review boundaries to Tokyo even on devices with a different daylight saving calendar', () => {
  const range = period('weekly', '2027-03-14');
  expect(range.start.toISOString()).toBe('2027-03-07T15:00:00.000Z');
  expect(range.end.toISOString()).toBe('2027-03-14T15:00:00.000Z');
  expect(period('daily', '2011-12-30').id).toBe('daily_2011-12-30');
  expect(period('daily', '2011-12-30').start.toISOString()).toBe('2011-12-29T15:00:00.000Z');
  expect(shiftDate('2011-12-29', 1)).toBe('2011-12-30');
});
