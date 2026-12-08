// The words on the catalog's sticker bursts. APPROVED by the owner as final copy (2026-09-22), in both
// languages (they are Latin in Arabic too, deliberately; the brand mixes scripts). They are pinned verbatim
// in i18n/__tests__/approvedCopy.test.ts: to change one, get the new wording approved first.
export const STICKER_COPY = {
  approved: true,
  words: {
    yalla: 'YALLA!',
    fokak: 'FOKAK!',
    mmm: 'MMM!',
  },
} as const;

export type StickerWord = keyof typeof STICKER_COPY.words;
