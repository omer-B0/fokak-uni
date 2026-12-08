import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../i18n/provider';
import { isProductPath, langFromSearch, searchWithLang } from './langParam';

// On a product's address, `?lang=` always says the language on screen (lib/langParam.ts): added when missing (an old
// link, a typed address), changed when the visitor switches language. REPLACES the entry — never a new history step, so
// "back" still closes the quick view — and keeps the location's state (the quick view's "came from the menu") and hash.
export function useLangInProductUrl(): void {
  const { language } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!isProductPath(location.pathname) || langFromSearch(location.search) === language) return;
    navigate(
      { pathname: location.pathname, search: searchWithLang(location.search, language), hash: location.hash },
      { replace: true, state: location.state, preventScrollReset: true },
    );
  }, [language, location.pathname, location.search, location.hash, location.state, navigate]);
}
