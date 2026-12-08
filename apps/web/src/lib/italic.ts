// ARABIC TAKES NO ITALIC — ENFORCED HERE, not just written down (owner, 2026-11-26).
//
// Neither Cairo nor Baloo Bhaijaan 2 has an italic, so `font-style: italic` on Arabic makes the browser SHEAR a
// cursive, joined script — it reads as a rendering fault, not emphasis (docs/brand.md). Latin keeps its real
// Montserrat italic exactly as before. Every line that is italic in English takes its class from here, so the rule is
// one place; `italicUnlessArabic.test.tsx` renders the taglines in both languages.
export function italicUnlessArabic(language: 'en' | 'ar'): string {
  return language === 'ar' ? 'not-italic' : 'italic';
}
