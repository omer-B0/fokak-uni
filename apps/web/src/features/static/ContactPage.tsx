import { Link } from 'react-router-dom';
import { useFooterSeam } from '../../components/layout/footerSeam';
import Band from '../../components/ui/Band';
import PageHero, { StickerPanel } from '../../components/ui/PageHero';
import { useEffect, useState } from 'react';
import { whatsappLink, type PublicSettings } from '@fokak/shared';
import { apiGet } from '../../lib/apiClient';
import { useLanguage } from '../../i18n/provider';

// "Contact" — the other page the handoff's navigation spec calls for.
//
// The WhatsApp number comes from public settings rather than being written
// into this page, so it stays a single source of truth with the footer's
// copy of it: the real number is still a placeholder pending the business,
// and having it in two places would guarantee one of them stays wrong.
//
// If settings won't load, the page still renders its text and the
// order-tracking link. A contact page that 500s is worse than a contact
// page missing one button.
export default function ContactPage() {
  const { t } = useLanguage();
  // The page ends on this band, so the footer's drip is drawn in its colour (no cream strip between).
  useFooterSeam('yellow');
  const [settings, setSettings] = useState<PublicSettings | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiGet<PublicSettings>('/settings/public')
      .then((data) => {
        if (!cancelled) setSettings(data);
      })
      .catch(() => {
        // Supplementary — see the note above.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const whatsapp = settings?.whatsappNumber ?? null;

  return (
    <>
      <PageHero tone="teal" next="yellow" title={t('contact.title')} />
      <Band tone="yellow" inner="max-w-2xl">
      <StickerPanel className="space-y-5">
      <p className="text-lg font-semibold latin:font-medium leading-relaxed text-fokak-purple/80">
        {t('contact.body')}
      </p>
      <div className="space-y-4">
        {whatsapp && (
          <a
            href={whatsappLink(whatsapp)}
            target="_blank"
            rel="noreferrer"
            className="inline-block rounded-full border-2 border-fokak-purple bg-fokak-yellow px-5 py-3 font-display font-extrabold text-fokak-purple"
          >
            {t('contact.whatsapp')}
          </a>
        )}
        <p>
          <Link to="/orders/lookup" className="link-pop inline-block font-bold text-fokak-purple [--link-hover:#471E87]">
            {t('contact.orderHelp')}
          </Link>
        </p>
      </div>
      </StickerPanel>
      </Band>
    </>
  );
}
