import { useLanguage } from './provider';

export function useDirection(): 'ltr' | 'rtl' {
  const { language } = useLanguage();
  return language === 'ar' ? 'rtl' : 'ltr';
}
