// THE ONE PLACE a WhatsApp number becomes a wa.me link (2026-10-05).
//
// `contact.whatsapp` is typed into the admin by hand, "in any human format". The three links (footer, Contact,
// the order page) each stripped non-digits and used the rest as-is, so an Egyptian number typed the local way —
// `01011010197` — became `wa.me/01011010197`, which WhatsApp cannot open: wa.me needs the country code. A local
// mobile number (11 digits, leading 0) is now given Egypt's +20; anything else is used as typed.
export function whatsappDigits(number: string): string {
  const digits = number.replace(/\D/g, '');
  if (/^01\d{9}$/.test(digits)) return `20${digits.slice(1)}`;
  if (digits.startsWith('00')) return digits.slice(2);
  return digits;
}

export function whatsappLink(number: string, text?: string): string {
  // An optional message, pre-filled in the chat (WhatsApp's `text` parameter), e.g. the order number a customer needs
  // help with. Encoded here, once, so no caller builds a wa.me query by hand.
  const base = `https://wa.me/${whatsappDigits(number)}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}
