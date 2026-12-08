import data from './patternCrops.json';

// Which part of the brand artwork each window shows. The crops are CHOSEN, not random: see
// scripts/choose-pattern-crops.mjs (and the header of patternCrops.json). Re-run it when the artwork or the
// window shapes change; `--check` fails if this file has gone stale.
export interface Crop {
  /** The crop's top-left corner, in artwork (viewBox) units. */
  x: number;
  y: number;
  /** The crop's WIDTH in artwork units; its height follows the box's aspect ratio. */
  size: number;
}

export type CropHost = 'teal' | 'purple' | 'cream'; // not orange: it never hosts a pattern window (2026-11-30)

export const ARTWORK = data.artwork;

const windows = data.crops.windows as Record<string, Record<string, Crop[]>>;

/** The chosen crop for a window shape on a host colour; `variant` picks among the runners-up, wrapping. */
export function windowCrop(shape: string, host: CropHost, variant = 0): Crop {
  const list = windows[shape]?.[host];
  if (!list || list.length === 0) throw new Error(`no chosen crop for ${shape} on ${host}`);
  return list[variant % list.length]!;
}

export function heroCoinCrop(variant = 0): Crop {
  const list = data.crops.hero.coin as Crop[];
  return list[variant % list.length]!;
}

export function heroLogoCrop(language: 'en' | 'ar', variant = 0): Crop {
  const list = data.crops.hero.logo[language] as Crop[];
  return list[variant % list.length]!;
}

/** Every crop, for tests: each must fit inside the artwork (a crop that ran off the edge would wrap). */
export function allCrops(): Array<{ key: string; crop: Crop; aspect: number }> {
  const out: Array<{ key: string; crop: Crop; aspect: number }> = [];
  for (const [shape, hosts] of Object.entries(windows)) {
    for (const [host, list] of Object.entries(hosts)) list.forEach((crop, i) => out.push({ key: `${shape}.${host}.${i}`, crop, aspect: 1 }));
  }
  (data.crops.hero.coin as Crop[]).forEach((crop, i) => out.push({ key: `hero.coin.${i}`, crop, aspect: 1 }));
  return out;
}
