import { whatsappLink } from '@fokak/shared';
import { useLanguage } from '../../i18n/provider';
import { usePublicSettings } from '../../lib/usePublicSettings';

// Framed as "questions about your order?" on both order-status pages
// (confirmation + lookup) per the project's design notes §8. Reads the number from the
// settings table (contact.whatsapp) — renders nothing if it isn't
// configured, rather than showing a dead link.
export default function WhatsAppContact() {
  const { t } = useLanguage();
  const state = usePublicSettings();

  if (state.status !== 'ready' || !state.settings.whatsappNumber) return null;


  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-fokak-purple bg-fokak-cream shadow-[4px_4px_0_#241F3A] rtl:shadow-[-4px_4px_0_#241F3A] px-5 py-4">
      <span className="font-semibold latin:font-bold text-fokak-purple">{t('orderStatus.whatsappQuestion')}</span>
      <a
        href={whatsappLink(state.settings.whatsappNumber)}
        target="_blank"
        rel="noopener noreferrer"
        className="rounded-full bg-fokak-purple px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-fokak-purple/90"
      >
        {t('orderStatus.whatsappCta')}
      </a>
    </div>
  );
}
