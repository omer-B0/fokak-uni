import { useId } from 'react';

// A FOKAK dip pot with the sauce in it — drawn to look like something you would want to dip into
// (owner, 2026-09-27: "the puddles don't look like sauce worth craving … gloss, depth, a real drip;
// consider drawing them in a sauce cup").
//
// · A PORTION CUP, NOT A DRINKING GLASS (2026-10-02). Small, squat and clearly tapered: the top is half as
//   wide again as the base, and the cup is two thirds as tall as its top is wide (CUP_H = ⅔ × 2·RIM_RX).
//   Plain and transparent — an outline, a glass tint, a rolled lip, one specular streak. Nothing printed.
// · THE SAUCE IS THICK. Its top is a soft, uneven DOME (domePath), never a flat waterline ellipse — a flat
//   ellipse made it read as a drink in a glass. Low and broad with off-centre bumps, never a peaked spiral
//   (that read as the poop emoji).
// · ONE FORM (owner, 2026-10-05): NO FRY. The cup is heaped a little above its rim and the sauce runs over
//   the front lip in THREE RUNS OF DIFFERENT LENGTHS, each ending in a bead. The 'dipped' form and its
//   switch (SAUCE_POT_FORM) are gone; do not bring a fry back into the pot.
// · ONE OPEN VESSEL (owner, 2026-10-05): the cup's outline is stroked as an OPEN path — walls and base only.
//   It used to stroke the closed fill path, whose closing segment is a straight line across the mouth at
//   rim height, drawn twice (halo + ink): a bar through the opening that split the cup in two.
//
// One drawing, recoloured per sauce: `colour` is the sauce's own base colour (lib/sauceArt.ts's
// SAUCE_POT), and every shade — the drips included — is derived from it. Decorative: aria-hidden.
function mix(hex: string, target: string, amount: number): string {
  const a = hex.match(/[0-9a-f]{2}/gi)!.map((h) => parseInt(h, 16));
  const b = target.match(/[0-9a-f]{2}/gi)!.map((h) => parseInt(h, 16));
  return `#${a.map((v, i) => Math.round(v + (b[i]! - v) * amount).toString(16).padStart(2, '0')).join('')}`;
}

// THE CUP, in the 200×200 box. A portion cup: rim 132 wide, 88 tall (⅔ of the width), base 88 wide.
const RIM_Y = 80;
const RIM_RX = 66;
const RIM_RY = 15;
const CUP_H = Math.round(((2 * RIM_RX) * 2) / 3);
const BASE_Y = RIM_Y + CUP_H;
const BASE_RX = 44;
/** The portion cup's proportions, for the test that holds it squat and tapered. */
export const POT_GEOMETRY = { rimWidth: 2 * RIM_RX, baseWidth: 2 * BASE_RX, height: CUP_H };
// Heaped: the surface sits at the rim and the dome rises above it.
const FILL = 0.94;
const DOME = 8;

const wallRx = (y: number) => RIM_RX - (RIM_RX - BASE_RX) * ((y - RIM_Y) / (BASE_Y - RIM_Y));
// Straight tapered walls, a softly rounded base. CLOSED, for the glass fill and the clip only.
const CUP = `M${100 - RIM_RX} ${RIM_Y} L${100 - BASE_RX} ${BASE_Y - 6} C${100 - BASE_RX + 6} ${BASE_Y + 5} ${100 + BASE_RX - 6} ${BASE_Y + 5} ${100 + BASE_RX} ${BASE_Y - 6} L${100 + RIM_RX} ${RIM_Y} Z`;
// The same outline OPEN — no closing segment across the mouth. This is the one that is stroked.
const CUP_OUTLINE = CUP.replace(/ Z$/, '');
const RIM_BACK = `M${100 - RIM_RX} ${RIM_Y} A${RIM_RX} ${RIM_RY} 0 0 1 ${100 + RIM_RX} ${RIM_Y}`;
const RIM_FRONT = `M${100 - RIM_RX} ${RIM_Y} A${RIM_RX} ${RIM_RY} 0 0 0 ${100 + RIM_RX} ${RIM_Y}`;

/** Catmull-Rom through the points, as cubic Béziers — a smooth, uneven line from a few hand-placed points. */
function smooth(points: Array<[number, number]>): string {
  let d = '';
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]!.toFixed(1)} ${c1[1]!.toFixed(1)} ${c2[0]!.toFixed(1)} ${c2[1]!.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

/** The thick sauce's top: the front half of the surface ellipse below, an uneven dome above. */
function domePath(levelY: number, rx: number, ry: number, rise: number): string {
  const top = levelY - ry;
  const crest: Array<[number, number]> = [
    [100 + rx, levelY],
    [100 + rx * 0.72, top - rise * 0.45],
    [100 + rx * 0.3, top - rise * 0.8],
    [100 - rx * 0.05, top - rise * 0.62],
    [100 - rx * 0.4, top - rise],
    [100 - rx * 0.78, top - rise * 0.4],
    [100 - rx, levelY],
  ];
  return `M${100 - rx} ${levelY} A${rx} ${ry} 0 0 0 ${100 + rx} ${levelY}${smooth(crest)} Z`;
}

// THE DRIPS: three runs over the front lip. `at` is where across the front (−1 left edge … 1 right edge),
// `length` how far down the cup's height it runs, `width` its thickness in the 200 box. Different lengths on
// purpose — equal runs read as a pattern, not sauce. Thick enough to read on a phone: the narrowest run is
// still ~5px wide at 390px, where the pot is ~90–150px across.
export const DRIPS: ReadonlyArray<{ at: number; length: number; width: number }> = [
  { at: -0.46, length: 0.62, width: 15 },
  { at: 0.06, length: 0.24, width: 13 },
  { at: 0.5, length: 0.42, width: 14 },
];

// Where the salt flakes lie on the dome: across (−1…1 of the surface's half-width), up (0 front edge … 1 crest), turn.
// Fixed, never random — the same pot on every visit.
const SALT_FLAKES: ReadonlyArray<readonly [number, number, number]> = [
  [-0.55, 0.35, 20],
  [-0.2, 0.75, -35],
  [0.18, 0.5, 60],
  [0.5, 0.3, -10],
  [0.02, 0.15, 35],
  [-0.38, 0.05, -60],
];

/** One run: a shoulder spilling over the lip, a neck, a straight fall down the front face, a round bead. */
function dripPath(
  at: number,
  length: number,
  width: number,
): { d: string; outline: string; x: (y: number) => number; top: number; end: number } {
  // Down the FRONT face the run keeps its share of the face's width, so it leans in with the taper.
  const x = (y: number) => 100 + at * wallRx(y);
  const lip = RIM_Y + RIM_RY * Math.sqrt(1 - at * at);
  const top = lip - 7;
  const end = RIM_Y + CUP_H * length;
  const half = width / 2;
  const bead = half * 1.3;
  const shoulder = width * 1.35;
  const neckY = lip + 6;
  const d = [
    `M${(x(top) - shoulder).toFixed(1)} ${top.toFixed(1)}`,
    `C${(x(top) - half).toFixed(1)} ${(top + 2).toFixed(1)} ${(x(neckY) - half).toFixed(1)} ${(neckY - 3).toFixed(1)} ${(x(neckY) - half).toFixed(1)} ${neckY.toFixed(1)}`,
    `L${(x(end) - half).toFixed(1)} ${(end - bead * 0.6).toFixed(1)}`,
    `C${(x(end) - bead).toFixed(1)} ${(end + bead * 0.2).toFixed(1)} ${(x(end) - bead * 0.8).toFixed(1)} ${(end + bead).toFixed(1)} ${x(end).toFixed(1)} ${(end + bead).toFixed(1)}`,
    `C${(x(end) + bead * 0.8).toFixed(1)} ${(end + bead).toFixed(1)} ${(x(end) + bead).toFixed(1)} ${(end + bead * 0.2).toFixed(1)} ${(x(end) + half).toFixed(1)} ${(end - bead * 0.6).toFixed(1)}`,
    `L${(x(neckY) + half).toFixed(1)} ${neckY.toFixed(1)}`,
    `C${(x(neckY) + half).toFixed(1)} ${(neckY - 3).toFixed(1)} ${(x(top) + half).toFixed(1)} ${(top + 2).toFixed(1)} ${(x(top) + shoulder).toFixed(1)} ${top.toFixed(1)}`,
  ].join(' ');
  // Filled CLOSED, stroked OPEN: the closing edge runs across the top of the run, over the sauce, and stroked
  // it drew a bar along the rim — the same seam the cup outline had.
  return { d: `${d} Z`, outline: d, x, top, end };
}

export default function SauceCup({
  colour,
  swirl,
  flakes,
  mirror = false,
  className = '',
}: {
  colour: string;
  /** A second colour folded through the surface — Kinder's milky filling. */
  swirl?: string;
  /** Sea-salt flakes scattered on the dome, in this colour — salted caramel. */
  flakes?: string;
  mirror?: boolean;
  className?: string;
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  // Highlights are mixed toward a WARM light, not white: on dark chocolate a white mix goes grey and
  // metallic, which reads as paint, not food. The specular streaks are the brand cream for the same reason.
  const light = mix(colour, '#FFD9AE', 0.35);
  const lighter = mix(colour, '#FFE7C9', 0.62);
  const dark = mix(colour, '#241F3A', 0.35);
  const darker = mix(colour, '#241F3A', 0.55);
  const ink = '#241F3A';
  const gloss = '#FDEBDB';

  const levelY = BASE_Y - (BASE_Y - RIM_Y) * FILL;
  const levelRx = wallRx(levelY) - 2;
  const levelRy = RIM_RY * (levelRx / RIM_RX);
  const rise = DOME;
  const crestY = levelY - levelRy - rise;
  const drips = DRIPS.map((drip) => dripPath(drip.at, drip.length, drip.width));

  return (
    <svg viewBox="0 0 200 200" aria-hidden="true" focusable="false" className={`overflow-visible ${className}`} style={mirror ? { transform: 'scaleX(-1)' } : undefined}>
      <defs>
        {/* The surface, lit from the top-left and falling off to a dark edge — that falloff is the depth. */}
        <radialGradient id={`pool${id}`} cx="34%" cy="22%" r="85%">
          <stop offset="0" stopColor={lighter} />
          <stop offset="0.35" stopColor={light} />
          <stop offset="0.72" stopColor={colour} />
          <stop offset="1" stopColor={dark} />
        </radialGradient>
        {/* The sauce BELOW the surface, seen through the wall: its own colour is what you see. */}
        <linearGradient id={`body${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={colour} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        {/* A run of sauce, lit from its left edge: round, not flat. */}
        <linearGradient id={`run${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={light} />
          <stop offset="0.45" stopColor={colour} />
          <stop offset="1" stopColor={darker} />
        </linearGradient>
        <clipPath id={`cup${id}`}>
          <path d={CUP} />
        </clipPath>
      </defs>

      {/* The pot sits high in its box: the scatter's tag overlaps the bottom of it. */}
      <g transform="translate(0 -14)">
        {/* Shadow on the table. */}
        <ellipse cx="100" cy={BASE_Y + 6} rx={BASE_RX + 16} ry="7" fill={ink} opacity="0.22" />

        {/* THE CUP — a glass tint only. Nothing printed on it. */}
        <path d={CUP} fill="#FFFFFF" opacity="0.16" />
        <path d={RIM_BACK} fill="none" stroke={gloss} strokeWidth="9" opacity="0.5" />
        <path d={RIM_BACK} fill="none" stroke={ink} strokeWidth="5" />

        {/* THE SAUCE, below the surface, clipped to the cup. */}
        <g clipPath={`url(#cup${id})`}>
          <rect x="20" y={levelY} width="160" height={BASE_Y + 12 - levelY} fill={`url(#body${id})`} />
          {/* Seen THROUGH the wall: a faint glass layer over it, so the runs outside read as in front. */}
          <rect x="20" y={levelY} width="160" height={BASE_Y + 12 - levelY} fill="#FDEBDB" opacity="0.14" />
        </g>

        {/* THE THICK TOP: a soft uneven dome, not a flat waterline. */}
        <path d={domePath(levelY, levelRx, levelRy, rise)} fill={`url(#pool${id})`} data-sauce-dome />
        <path
          d={`M${100 + levelRx} ${levelY}${smooth([
            [100 + levelRx, levelY],
            [100 + levelRx * 0.72, levelY - levelRy - rise * 0.45],
            [100 + levelRx * 0.3, levelY - levelRy - rise * 0.8],
            [100 - levelRx * 0.05, levelY - levelRy - rise * 0.62],
            [100 - levelRx * 0.4, crestY],
            [100 - levelRx * 0.78, levelY - levelRy - rise * 0.4],
            [100 - levelRx, levelY],
          ])}`}
          fill="none"
          stroke={dark}
          strokeWidth="2.5"
          opacity="0.6"
        />
        {/* A fold in the thick sauce, a shade darker — the ridge a spoon leaves. */}
        <path
          d={`M${100 - levelRx * 0.55} ${levelY - levelRy * 0.2} C${100 - levelRx * 0.3} ${levelY - levelRy * 0.9 - rise * 0.4} ${100 + levelRx * 0.15} ${levelY - levelRy * 0.6 - rise * 0.5} ${100 + levelRx * 0.45} ${levelY - levelRy * 0.1}`}
          fill="none"
          stroke={dark}
          strokeWidth="3"
          strokeLinecap="round"
          opacity="0.45"
        />

        {/* THE SWIRL (Kinder): a ribbon of the second colour folded FLAT through the surface — marbled,
            never a raised mound. Mapped onto this surface's ellipse, lifted onto the dome. */}
        {swirl && (
          <g transform={`translate(${(100 - 100 * (levelRx / RIM_RX)).toFixed(2)} ${(levelY - rise * 0.55 - 84 * (levelRy / RIM_RY)).toFixed(2)}) scale(${(levelRx / RIM_RX).toFixed(3)} ${(levelRy / RIM_RY).toFixed(3)})`}>
            <path
              d="M48 86 C54 76 70 71 86 74 C98 76 100 83 92 86 C84 89 70 88 66 84 C76 82 86 81 84 78 C74 75 58 79 48 86 Z"
              fill={swirl}
              stroke={mix(colour, '#241F3A', 0.2)}
              strokeWidth="1.5"
            />
            <path
              d="M104 80 C112 72 134 72 146 78 C156 83 150 92 138 91 C126 90 118 86 124 83 C132 81 142 84 144 82 C138 77 118 76 104 80 Z"
              fill={swirl}
              stroke={mix(colour, '#241F3A', 0.2)}
              strokeWidth="1.5"
            />
          </g>
        )}

        {/* SEA-SALT FLAKES (salted caramel): small, irregular, flat crystals lying on the dome — a warm off-white
            with a thin darker edge so they read on the golden sauce and at phone size (each ~7 units wide). */}
        {flakes && (
          <g data-salt-flakes>
            {SALT_FLAKES.map(([fx, fy, turn], index) => {
              const cx = 100 + levelRx * fx;
              const cy = levelY - levelRy * fy - rise * fy * 0.9;
              return (
                <path
                  key={index}
                  d="M-4 -1.5 L-1 -3.5 L3.5 -2.5 L4.5 1 L1 3 L-3 2.5 Z"
                  transform={`translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${turn})`}
                  fill={flakes}
                  stroke={dark}
                  strokeWidth="0.9"
                  strokeLinejoin="round"
                />
              );
            })}
          </g>
        )}

        {/* THE CUP'S OWN LINES, over the sauce — the walls and base (OPEN: nothing across the mouth) and the
            front of the rim. EACH IS DRAWN TWICE: a wider cream halo, then the ink line. The Sauces band is
            INK, so an ink outline alone made the cup vanish there; on cream it is the halo that disappears. */}
        <path d={CUP_OUTLINE} fill="none" stroke={gloss} strokeWidth="9" strokeLinejoin="round" strokeLinecap="round" opacity="0.5" data-cup-outline />
        <path d={RIM_FRONT} fill="none" stroke={gloss} strokeWidth="11" opacity="0.5" />
        <path d={CUP_OUTLINE} fill="none" stroke={ink} strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" data-cup-outline />
        <path d={RIM_FRONT} fill="none" stroke={ink} strokeWidth="6" />
        {/* The ONE mark on the cup: a specular streak down the wall, so it reads as plastic, not a hole. */}
        <path d={`M${100 - RIM_RX + 12} ${RIM_Y + 16} L${100 - BASE_RX + 9} ${BASE_Y - 14}`} stroke={gloss} strokeWidth="5" strokeLinecap="round" opacity="0.4" fill="none" />

        {/* THE DRIPS: over the front lip and down the outside, in the sauce's own colour. A cream halo
            under each ink outline, like the cup's, so a dark run still reads on the ink band. */}
        <g data-drips>
          {drips.map((drip, index) => (
            <g key={index} data-drip>
              <path d={drip.outline} fill="none" stroke={gloss} strokeWidth="8" strokeLinejoin="round" strokeLinecap="round" opacity="0.5" />
              <path d={drip.d} fill={`url(#run${id})`} />
              <path d={drip.outline} fill="none" stroke={ink} strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" />
              <path
                d={`M${(drip.x(drip.top + 12) - 2).toFixed(1)} ${(drip.top + 12).toFixed(1)} L${(drip.x(drip.end - 6) - 2).toFixed(1)} ${(drip.end - 6).toFixed(1)}`}
                stroke={gloss}
                strokeWidth="2.5"
                strokeLinecap="round"
                opacity="0.7"
                fill="none"
              />
            </g>
          ))}
        </g>

        {/* THE GLOSS on the sauce: what makes it look wet. Warm, never pure white. */}
        <path
          d={`M${100 - levelRx * 0.72} ${levelY - levelRy * 0.3 - rise * 0.3} C${100 - levelRx * 0.6} ${crestY + 4} ${100 - levelRx * 0.35} ${crestY + 1} ${100 - levelRx * 0.12} ${crestY + 3}`}
          fill="none"
          stroke={gloss}
          strokeWidth="5"
          strokeLinecap="round"
          opacity="0.75"
        />
        <circle cx={100 + levelRx * 0.32} cy={levelY - levelRy - rise * 0.55} r="2.8" fill={gloss} opacity="0.7" />
      </g>
    </svg>
  );
}
