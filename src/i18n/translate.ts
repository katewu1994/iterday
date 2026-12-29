import type { japanese } from './ja';

export type Language = 'en' | 'ja';
export type Message = keyof typeof japanese;
export type PlainMessage = Exclude<Message, `${string}{${string}}${string}`>;
type Fields<S extends string> = S extends `${string}{${infer Field}}${infer Rest}`
  ? Field | Fields<Rest>
  : never;
type Values<K extends Message> = [Fields<K>] extends [never]
  ? []
  : [values: Record<Fields<K>, string | number>];

export function createTranslator(
  lang: Language,
  catalog?: typeof japanese,
  formatMessage?: (text: string) => string,
) {
  function translate<K extends Message>(key: K, ...args: Values<K>): string {
    const template = catalog?.[key] ?? key;
    const values = args[0] as Record<string, string | number> | undefined;
    // Substitute once. User input can contain braces, dollar signs, or HTML.
    return values
      ? template.replace(/\{(\w+)\}/g, (_, field: string) => String(values[field]))
      : template;
  }

  // For domain labels (status, priority, etc.), never arbitrary record fields.
  function label(text: string): string {
    return catalog && Object.hasOwn(catalog, text) ? catalog[text as Message] : text;
  }
  return Object.assign(translate, {
    lang,
    label,
    message(text?: string | null): string {
      if (!text) return '';
      if (catalog && Object.hasOwn(catalog, text)) return catalog[text as Message];
      return formatMessage?.(text) ?? text;
    },
  });
}

export const en = createTranslator('en');
export type Translate = typeof en;

export async function loadJapanese(): Promise<Translate | null> {
  // Failed chunk requests must not prevent login or tear down the current form.
  try {
    return (await import('./japanese')).ja;
  } catch {
    return null;
  }
}
