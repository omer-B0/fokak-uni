import { useState } from 'react';
import Card from '../../components/ui/Card';
import { useLanguage } from '../../i18n/provider';
import { trackingUrl } from '../../lib/trackingLink';

// THE TRACKING LINK, given once (owner, 2026-10-25). The order's lookup token is the guest's only key to their order:
// the counting order number opens nothing on its own. Nothing is emailed or texted, so this card on the confirmation
// page is where the customer gets it — say plainly that it is the way back, and make it one tap to copy.
export default function TrackingLinkCard({ token }: { token: string }) {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);
  const url = trackingUrl(token);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // A browser that refuses the clipboard still shows the link to select by hand.
    }
  }

  return (
    <Card data-tracking-link className="mb-6 border-2 border-fokak-purple">
      <h2 className="mb-1 font-display text-lg font-extrabold text-fokak-purple">{t('orderStatus.track.linkTitle')}</h2>
      <p className="mb-3 text-sm font-semibold latin:font-medium text-fokak-purple/80">{t('orderStatus.track.linkHint')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <a href={url} dir="ltr" className="link-pop min-w-0 flex-1 break-all rounded-md bg-fokak-cream px-3 py-2 font-mono text-sm text-fokak-purple underline [--link-hover:#471E87]">
          {url}
        </a>
        <button
          type="button"
          onClick={copy}
          className="rounded-full bg-fokak-purple px-4 py-2 text-sm font-bold text-white hover:bg-fokak-purple-hover"
        >
          <span aria-live="polite">{copied ? t('orderStatus.track.copied') : t('orderStatus.track.copy')}</span>
        </button>
      </div>
    </Card>
  );
}
