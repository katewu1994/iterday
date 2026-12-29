import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ChevronDown, Languages, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { en, loadJapanese, type Language, type Translate } from './translate';
import { isLanguage, languageKey, rememberLanguage } from './preference';

const TranslationContext = createContext(en);
const SelectionContext = createContext<{
  choose: (language: Language) => void;
  pending: boolean;
  failed: boolean;
}>({ choose: () => {}, pending: false, failed: false });

export function useT() {
  return useContext(TranslationContext);
}

export function LanguageProvider({
  initial,
  children,
}: {
  initial: Translate | Promise<Translate | null>;
  children: ReactNode;
}) {
  const [{ t, pending, failed }, setState] = useState({
    t: typeof initial === 'function' ? initial : null,
    pending: false,
    failed: false,
  });
  const request = useRef(0);
  // Start the download once, before mounting. An explicit language choice
  // (even from another tab) wins over a late first response.
  useEffect(() => {
    if (typeof initial === 'function') return;
    let active = true;
    void initial.then((next) => {
      if (active && request.current === 0)
        setState({ t: next ?? en, pending: false, failed: next === null });
    });
    return () => {
      active = false;
    };
  }, [initial]);

  const choose = useCallback(async (language: Language, persist = true) => {
    // An English choice in another tab may supersede an in-flight request.
    const id = ++request.current;
    if (language === 'ja') setState((state) => ({ ...state, pending: true, failed: false }));
    const next = language === 'en' ? en : await loadJapanese();
    if (id !== request.current) return;
    if (next && persist) rememberLanguage(language);
    setState({ t: next ?? en, pending: false, failed: next === null });
  }, []);

  useLayoutEffect(() => {
    document.documentElement.lang = t?.lang ?? 'ja';
    if (!t) return;
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute('content', t('Personal and team projects, schedules, and reviews.'));
  }, [t]);

  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === languageKey && isLanguage(event.newValue))
        void choose(event.newValue, false);
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [choose]);

  if (!t)
    return (
      <main className="auth-page" lang="ja">
        <p role="status" className="flex items-center gap-2">
          <LoaderCircle className="animate-spin" size={18} aria-hidden="true" />
          日本語を読み込んでいます…
        </p>
        <Button lang="en" variant="outline" onClick={() => void choose('en')}>
          Continue in English
        </Button>
      </main>
    );

  return (
    <SelectionContext.Provider value={{ choose, pending, failed }}>
      <TranslationContext.Provider value={t}>{children}</TranslationContext.Provider>
    </SelectionContext.Provider>
  );
}

export function LanguageError() {
  const { failed } = useContext(SelectionContext);
  return failed ? (
    <p lang="ja" className="language-error" role="alert">
      日本語を読み込めませんでした。接続を確認してページを再読み込みしてください。
    </p>
  ) : null;
}

export function LanguagePicker({ showLabel = false }: { showLabel?: boolean }) {
  const t = useT();
  const id = useId();
  const { choose, pending } = useContext(SelectionContext);
  return (
    <>
      <label className="language-picker" htmlFor={id}>
        <span className={showLabel ? undefined : 'sr-only'}>{t('Language')}</span>
        <span className="language-control">
          {pending ? (
            <LoaderCircle className="animate-spin" aria-hidden="true" size={17} />
          ) : (
            <Languages aria-hidden="true" size={17} />
          )}
          <select
            id={id}
            name="language"
            aria-busy={pending}
            value={pending ? 'ja' : t.lang}
            onChange={(event) => {
              const value = event.currentTarget.value;
              if (isLanguage(value)) choose(value);
            }}
          >
            <option lang="en" value="en">
              English
            </option>
            <option lang="ja" value="ja">
              日本語
            </option>
          </select>
          <ChevronDown aria-hidden="true" size={16} />
        </span>
      </label>
      <LanguageError />
    </>
  );
}
