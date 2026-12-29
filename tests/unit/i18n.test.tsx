import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ErrorMessage } from '@/components/feedback';
import { displayDate, displayWeekRange, formatEventTime, period } from '@/domain/dates';
import { statusLabels, epicTagColorLabels } from '@/domain/types';
import { timeAxis } from '@/features/planning/timeline-model';
import { japanese } from '@/i18n/ja';
import { LanguagePicker, LanguageProvider, useT } from '@/i18n/language';
import { initialLanguage, languageKey } from '@/i18n/preference';
import { en } from '@/i18n/translate';
import { ja } from '@/i18n/japanese';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.removeItem(languageKey);
  history.replaceState(null, '', '/');
  document.documentElement.lang = 'en';
});

describe('interface language', () => {
  it('uses a supported explicit link, then a saved preference, then the browser language', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('ja-JP');
    expect(initialLanguage()).toBe('ja');
    expect(localStorage.getItem(languageKey)).toBeNull();
    localStorage.setItem(languageKey, 'en');
    history.replaceState({ idx: 3 }, '', '/t/team/board?story=two&lang=ja&epic=one#detail');
    expect(initialLanguage()).toBe('ja');
    expect(location.pathname + location.search + location.hash).toBe(
      '/t/team/board?story=two&epic=one#detail',
    );
    expect(history.state).toEqual({ idx: 3 });
    expect(localStorage.getItem(languageKey)).toBe('ja');
    history.replaceState(null, '', '/login?lang=en');
    expect(initialLanguage()).toBe('en');
    expect(initialLanguage()).toBe('en');
    history.replaceState(null, '', '/login?lang=invalid');
    expect(initialLanguage()).toBe('en');
    expect(location.search).toBe('?lang=invalid');
    localStorage.setItem(languageKey, 'ja-unknown');
    expect(initialLanguage()).toBe('ja');
  });

  it.each(['zh-CN', 'ko', 'fr', 'en-US', 'jaaa'])('keeps English for %s', (locale) => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue(locale);
    expect(initialLanguage()).toBe('en');
  });

  function Sample() {
    const t = useT();
    return (
      <>
        <LanguagePicker />
        <h1>{t('Projects')}</h1>
        <input aria-label={t('Title')} />
        <ErrorMessage>Give this a title.</ErrorMessage>
      </>
    );
  }

  it('keeps the current form, translates visible errors and reflects changes in another tab', async () => {
    render(
      <LanguageProvider initial={en}>
        <Sample />
      </LanguageProvider>,
    );
    const input = screen.getByLabelText('Title');
    fireEvent.change(input, { target: { value: 'Done' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), {
      target: { value: 'ja' },
    });
    await screen.findByRole('heading', { name: 'プロジェクト' });
    expect(document.documentElement).toHaveAttribute('lang', 'ja');
    expect(screen.getByRole('heading')).toHaveTextContent('プロジェクト');
    expect(screen.getByRole('alert')).toHaveTextContent('タイトルを入力してください。');
    expect(screen.getByLabelText('タイトル')).toBe(input);
    expect(input).toHaveValue('Done');
    expect(localStorage.getItem(languageKey)).toBe('ja');
    act(() =>
      window.dispatchEvent(new StorageEvent('storage', { key: languageKey, newValue: 'en' })),
    );
    expect(screen.getByRole('heading')).toHaveTextContent('Projects');
    expect(screen.getByRole('alert')).toHaveTextContent('Give this a title.');
    expect(input).toHaveValue('Done');
  });

  it('allows English immediately and ignores the delayed Japanese startup response', async () => {
    let finish!: (result: typeof ja) => void;
    const download = new Promise<typeof ja>((resolve) => {
      finish = resolve;
    });
    render(
      <LanguageProvider initial={download}>
        <Sample />
      </LanguageProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('日本語を読み込んでいます');
    expect(document.documentElement.lang).toBe('ja');
    fireEvent.click(screen.getByRole('button', { name: 'Continue in English' }));
    const input = screen.getByLabelText('Title');
    fireEvent.change(input, { target: { value: '日本語のプロジェクト' } });
    await act(async () => {
      finish(ja);
      await download;
    });
    expect(screen.getByLabelText('Title')).toBe(input);
    expect(input).toHaveValue('日本語のプロジェクト');
    expect(localStorage.getItem(languageKey)).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('continues in memory if local storage is blocked', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('ja');
    const blocked = () => {
      throw new DOMException('Denied', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    expect(initialLanguage()).toBe('ja');
    render(
      <LanguageProvider initial={ja}>
        <Sample />
      </LanguageProvider>,
    );
    fireEvent.change(screen.getByRole('combobox', { name: '表示言語' }), {
      target: { value: 'en' },
    });
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByRole('heading')).toHaveTextContent('Projects');
  });
});

describe('Japanese catalog', () => {
  it('retains every interpolation and translates all domain labels', () => {
    const fields = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const [key, value] of Object.entries(japanese)) {
      expect(fields(value), key).toEqual(fields(key));
      expect(value.trim(), key).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
    }
    for (const label of [...Object.values(statusLabels), ...Object.values(epicTagColorLabels)]) {
      expect(ja.label(label)).not.toBe(label);
      expect(en.label(label)).toBe(label);
    }
  });

  it('reorders placeholders without translating data or replacing nested tokens', () => {
    const from = 'Done {to} $& 日本語';
    const to = '<mark>Overview</mark>';
    expect(ja('Dependency from {from} to {to}', { from, to })).toBe(
      `「${from}」から「${to}」への依存関係`,
    );
    expect(ja('{done} Done / {total} visible tasks', { done: 2, total: 7 })).toBe(
      '表示中の7件のうち2件完了',
    );
    expect(en('Workspaces · {name}', { name: from })).toBe('Workspaces · ' + from);
    expect(ja.label('constructor')).toBe('constructor');
  });

  it('translates failures, retaining task names, exact dates, and service counts', () => {
    const archive =
      'Finish this Epic before archiving it: 1 task is not Done and 2 Stories are not Completed. Complete or archive them first.';
    expect(ja.message(archive)).toContain('タスク1件とストーリー2件');
    expect(en.message(archive)).toBe(archive);
    expect(ja.message('Circular dependency: Done → タスク → Done.')).toContain(
      'Done → タスク → Done',
    );
    expect(ja.message('Predecessor requires a start on or after 2027-03-05')).toContain(
      '2027-03-05以降',
    );
    expect(ja.message('2 calendar days past the deadline')).toBe('期限を2日超過');
    expect(ja.message('Schedule updated for 5 task(s). Review 2 scheduling warning(s).')).toMatch(
      /5件.*2件/,
    );
    expect(ja.message('Firebase: Error (auth/popup-blocked).')).toContain('ポップアップ');
    expect(ja.message('Unknown service diagnostic')).toBe('Unknown service diagnostic');
  });
});

it('uses Tokyo dates, ISO weeks and Monday-start axes in both languages', () => {
  expect(displayDate('2027-01-01', 'EEEE, MMMM d, yyyy', 'ja')).toBe('2027年1月1日（金）');
  expect(displayDate('2027-01-01', 'EEE', 'ja')).toBe('金');
  expect(displayDate('2027-02-29', 'MMM d', 'ja')).toBe('無効な日付');
  expect(displayDate('2027-01-01', 'MM/dd', 'ja')).toBe('01/01');
  expect(displayDate('2027-01-01', 'yyyy-MM-dd', 'ja')).toBe('2027-01-01');
  expect(formatEventTime(new Date('2026-12-31T15:01:00Z'), 'ja')).toBe('1月1日 00:01');
  const week = period('weekly', '2027-01-01');
  expect(week.periodKey).toBe('2026-W53');
  expect(displayWeekRange(week.startKey, week.endKey, 'ja')).toBe('2026年12月28日～2027年1月3日');
  const days = timeAxis('2027-01-01', 'days', 'ja');
  const english = timeAxis('2027-01-01', 'days');
  expect(days.ticks.map((t) => t.key)).toEqual(english.ticks.map((t) => t.key));
  expect(days.ticks.find((t) => t.key === '2027-01-01')?.label).toBe('1(金)');
  expect(days.months.map((m) => m.label)).toContain('2027年1月');
  const weeks = timeAxis('2027-01-01', 'weeks', 'ja');
  expect(weeks.ticks.find((t) => t.key === week.startKey)?.label).toBe('第53週 · 12/28');
});
