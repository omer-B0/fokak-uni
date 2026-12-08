import Band from '../../components/ui/Band';
import { ButtonLink } from '../../components/ui/Button';
import { useFooterSeam } from '../../components/layout/footerSeam';
import Smiley from '../../components/ui/Smiley';
import { useLanguage } from '../../i18n/provider';

// Catch-all for any unmatched path (typo, stale bookmark, unknown deep
// link) — router.tsx's `path: '*'` route. Without this, an unmatched path
// fell through to React Router's own generic, unbranded default error
// page rather than anything belonging to this app. Not one of the mascot
// rig's allowed contexts, so this stays the plain Smiley punctuation mark,
// not a mascot.
export default function NotFoundPage() {
  const { t } = useLanguage();
  // The whole page is one yellow band, so the footer's wave is yellow bleeding into ink.
  useFooterSeam('yellow');

  return (
    <Band tone="yellow" inner="max-w-lg" className="min-h-[60vh]">
      <div className="flex min-h-[calc(60vh-8rem)] flex-col items-center justify-center gap-4 text-center">
        <Smiley face="#FDEBDB" features="#471E87" className="h-16 w-16" blink />
        <h1 className="font-brand text-3xl font-extrabold text-fokak-purple">{t('notFound.title')}</h1>
        {/* Small text: on a cream plate, never directly on the band. */}
        <p className="max-w-sm rounded-md bg-fokak-cream px-4 py-2 font-medium text-fokak-purple/80">{t('notFound.message')}</p>
        <ButtonLink to="/" sharp className="mt-2">
          {t('notFound.cta')}
        </ButtonLink>
      </div>
    </Band>
  );
}
