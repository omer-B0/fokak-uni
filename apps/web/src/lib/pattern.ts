// THE ONE PLACE the brand pattern file is named. Swapping the artwork is a one-line change: point this at
// the new file (any aspect ratio — the image is drawn with `background-size: cover`, so nothing else
// depends on its dimensions). A test fails if any other source file names it.
//
// The file is the ORIGINAL VECTOR of the artwork, cleaned, not a raster derivative. As exported it had a
// 24 KB C2PA metadata block, a full-size white rectangle behind the artwork, and a 1024x1024 canvas with
// the artwork inset from it. It now has none of those: 199 paths, 85,872 bytes (about 33 KB gzipped), and
// a viewBox cropped to the artwork's exact bounds inset by 1 unit per side (the outline wobbles by up to
// 0.8 units, and an exact crop leaves a faint translucent hairline that reads as a pale fringe on cream).
// `lib/__tests__/patternAsset.test.ts` keeps the metadata, the white background and the uncropped canvas
// from coming back, and ties the artwork's colours to the palette tokens.
//
// Why a vector and not a build-time raster (measured on the real catalog, 8 bands, 4 windowed, headless
// Chromium with software raster, 3 runs each, at 1x and 2x device pixels): scrolling was identical (mean
// frame 16.6 ms for both, p95 about 17 ms, both vsync-limited), raster work overlapped within run-to-run
// spread, and the 2048px webp added about 55 ms of image decoding and was 4x larger over the wire (136 KB vs
// 33 KB gzipped) while being soft on a 2x screen. Only Chromium was measured; Safari and Firefox were not.
//
// Provenance: AI-generated (Recraft); its commercial licence is being confirmed. See docs/open-items.md.
export const PATTERN_SRC = '/patterns/fokak-pattern.svg';
