import { useEffect, useState } from 'react';
import type { LegalPage as LegalPageData, LegalPageId } from '@fokak/shared';
import ErrorState from '../../components/ui/ErrorState';
import { useLanguage, type TranslationKey } from '../../i18n/provider';
import { apiGet } from '../../lib/apiClient';

type LegalPageState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; data: LegalPageData };

const TITLE_KEYS: Record<LegalPageId, TranslationKey> = {
  terms: 'legal.terms.title',
  refund: 'legal.refund.title',
  privacy: 'legal.privacy.title',
  delivery: 'legal.delivery.title',
};

// Content is plain text (settings.value strings, entered as JSON via the
// generic admin settings editor — see the project's design notes §5) — whitespace-pre-wrap
// preserves the line breaks an admin types rather than needing real
// markdown/HTML rendering.
export default function LegalPage({ page }: { page: LegalPageId }) {
  const { language, t } = useLanguage();
  const [state, setState] = useState<LegalPageState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    apiGet<LegalPageData>(`/legal/${page}`)
      .then((data) => {
        if (!cancelled) setState({ status: 'ready', data });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [page]);

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="mb-4 font-brand text-4xl font-extrabold leading-[0.95] tracking-tight text-fokak-purple sm:text-5xl">
        {t(TITLE_KEYS[page])}
      </h1>
      <p className="mb-6 rounded-xl bg-fokak-yellow/30 px-4 py-3 text-sm font-semibold latin:font-bold text-fokak-purple">
        {t('legal.placeholderNotice')}
      </p>
      {state.status === 'loading' && <p className="text-fokak-purple/70">{t('legal.loading')}</p>}
      {state.status === 'error' && <ErrorState message={t('legal.error')} />}
      {state.status === 'ready' && (
        <div className="whitespace-pre-wrap text-sm latin:font-medium leading-relaxed text-fokak-purple/90">
          {language === 'ar' ? state.data.contentAr : state.data.contentEn}
        </div>
      )}
    </div>
  );
}
