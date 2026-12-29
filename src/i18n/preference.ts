import type { Language } from './translate';

export const languageKey = 'iterday.language';

export function isLanguage(value: unknown): value is Language {
  return value === 'ja' || value === 'en';
}

export function rememberLanguage(language: Language) {
  try {
    localStorage.setItem(languageKey, language);
  } catch {
    // Storage may be disabled. In-memory changes still work in this tab.
  }
}

// Resolve once before constructing the router. A language link must preserve
// login redirects, workspace filters and anchors without triggering navigation.
export function initialLanguage(): Language {
  const url = new URL(location.href);
  const requested = url.searchParams.get('lang');
  if (isLanguage(requested)) {
    rememberLanguage(requested);
    url.searchParams.delete('lang');
    history.replaceState(history.state, '', url);
    return requested;
  }
  try {
    const saved = localStorage.getItem(languageKey);
    if (isLanguage(saved)) return saved;
  } catch {
    // Fall through to the primary browser language.
  }
  return /^ja(?:-|$)/i.test(navigator.language) ? 'ja' : 'en';
}
