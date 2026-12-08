import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import ar from './ar.json';
import en from './en.json';
import { langFromSearch } from '../lib/langParam';

export type Language = 'en' | 'ar';
export type TranslationKey = keyof typeof en;

const dictionaries: Record<Language, Record<string, string>> = { en, ar };

type LanguageContextValue = {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: keyof typeof en) => string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

const STORAGE_KEY = 'fokak.language';
/** This visit's language from a link, when the visitor already has a saved choice (sessionStorage — gone with the tab). */
const VISIT_KEY = 'fokak.languageThisVisit';

// THE TOGGLE SETS THE PREFERENCE; A LINK SETS THE VISIT (owner, 2026-12-06). A shared product link carries `?lang=`
// (lib/langParam.ts) and the site opens in it — but it must never overwrite a language the visitor CHOSE:
//   - no saved choice yet → the link's language is saved, as if chosen;
//   - a saved choice → the link's language holds for THIS VISIT only (sessionStorage), and the saved choice is untouched;
//   - the toggle (setLanguage) saves the preference and ends any link-set visit language.
// Nothing else saves: a first visit's default English is not a choice (before 2026-12-06 it was saved on every load, so
// a visitor from before then counts as having chosen what they saw — the cautious reading). Read in this order: the
// link, this visit, the saved choice, English. The inline <head> script in index.html reads the same three in the same
// order, so the first paint already matches. Every storage access is guarded: a blocked store is simply no memory.
const read = (store: () => Storage, key: string): Language | null => {
  try {
    const value = store().getItem(key);
    return value === 'ar' || value === 'en' ? value : null;
  } catch {
    return null;
  }
};
const write = (store: () => Storage, key: string, value: Language | null) => {
  try {
    if (value === null) store().removeItem(key);
    else store().setItem(key, value);
  } catch {
    // blocked storage: the language still applies for this page
  }
};
const local = () => window.localStorage;
const session = () => window.sessionStorage;

function initialLanguage(): Language {
  if (typeof window === 'undefined') return 'en';
  const fromLink = langFromSearch(window.location.search);
  if (fromLink) {
    const saved = read(local, STORAGE_KEY);
    // Idempotent (React may run this twice): a link matching the saved choice needs no visit language.
    if (saved === null) write(local, STORAGE_KEY, fromLink);
    else if (saved !== fromLink) write(session, VISIT_KEY, fromLink);
    else write(session, VISIT_KEY, null);
    return fromLink;
  }
  return read(session, VISIT_KEY) ?? read(local, STORAGE_KEY) ?? 'en';
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(initialLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
  }, [language]);

  // The toggle: an explicit choice — saved, and it ends a link-set visit language.
  const setLanguage = useCallback((next: Language) => {
    write(local, STORAGE_KEY, next);
    write(session, VISIT_KEY, null);
    setLanguageState(next);
  }, []);

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      setLanguage,
      t: (key) => dictionaries[language][key] ?? String(key),
    }),
    [language, setLanguage],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}
