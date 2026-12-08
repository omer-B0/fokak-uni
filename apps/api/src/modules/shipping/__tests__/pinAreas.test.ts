import { describe, expect, it } from 'vitest';
import { checkPinArea, inPinArea, pinAreaFor, pinSchema, type PinArea, type PinZone } from '@fokak/shared';

// THE STORED BOX GOVERNS, FOR EVERY ZONE (owner, 2026-12-08). The three boxes the owner gave, as a zone stores them;
// the rule (`pinAreaFor` + `inPinArea`) is the one the checkout map, the account address book and the server all run.
const OWNER_BOXES = {
  Giza: { west: 30.55, south: 29.55, east: 31.55, north: 30.4 },
  Cairo: { west: 31.15, south: 29.8, east: 31.85, north: 30.2 },
  Alexandria: { west: 29.4, south: 30.8, east: 30.25, north: 31.35 },
} satisfies Record<string, PinArea>;

const ZONES: PinZone[] = [
  { governorates: ['Cairo', 'Giza'], pinAreas: { Cairo: OWNER_BOXES.Cairo, Giza: OWNER_BOXES.Giza } },
  { governorates: ['Alexandria'], pinAreas: { Alexandria: OWNER_BOXES.Alexandria } },
];

// What the server decides for a pin sent on the wire: rounded to five decimals by the contract, then checked against
// the CHOSEN governorate's box.
const accepted = (governorate: string, latitude: number, longitude: number) => {
  const area = pinAreaFor(governorate, ZONES);
  return area !== null && inPinArea(pinSchema.parse({ latitude, longitude }), area);
};

const STEP = 0.00001; // the stored precision (numeric(7,5)/(8,5)): the smallest step past an edge a pin can take

describe.each(Object.entries(OWNER_BOXES))('the %s box', (governorate, box) => {
  const midLat = (box.south + box.north) / 2;
  const midLng = (box.west + box.east) / 2;

  it('a point inside is accepted', () => {
    expect(accepted(governorate, midLat, midLng)).toBe(true);
  });

  it('a point outside, beyond every side, is refused', () => {
    expect(accepted(governorate, midLat, box.west - 0.1)).toBe(false);
    expect(accepted(governorate, midLat, box.east + 0.1)).toBe(false);
    expect(accepted(governorate, box.south - 0.1, midLng)).toBe(false);
    expect(accepted(governorate, box.north + 0.1, midLng)).toBe(false);
  });

  it('a point exactly ON each edge is accepted (the edges belong to the box), and so is every corner', () => {
    expect(accepted(governorate, midLat, box.west), 'west edge').toBe(true);
    expect(accepted(governorate, midLat, box.east), 'east edge').toBe(true);
    expect(accepted(governorate, box.south, midLng), 'south edge').toBe(true);
    expect(accepted(governorate, box.north, midLng), 'north edge').toBe(true);
    for (const latitude of [box.south, box.north]) {
      for (const longitude of [box.west, box.east]) expect(accepted(governorate, latitude, longitude), `corner ${latitude},${longitude}`).toBe(true);
    }
  });

  it('one stored step (0.00001°, ~1 m) past each edge is refused', () => {
    expect(accepted(governorate, midLat, box.west - STEP), 'west').toBe(false);
    expect(accepted(governorate, midLat, box.east + STEP), 'east').toBe(false);
    expect(accepted(governorate, box.south - STEP, midLng), 'south').toBe(false);
    expect(accepted(governorate, box.north + STEP, midLng), 'north').toBe(false);
  });

  it('less than a stored step past an edge rounds ONTO the edge and is accepted — what the database would keep', () => {
    expect(accepted(governorate, midLat, box.east + STEP / 4)).toBe(true);
  });

  it('every known place in this governorate is inside the box', () => {
    const outside = checkPinArea(governorate, box).filter((place) => !place.inside).map((place) => place.name);
    expect(outside).toEqual([]);
  });
});

describe('the places the owner named (2026-12-08)', () => {
  it.each([
    ['Cairo', ['Heliopolis', 'Maadi', 'New Cairo', 'Madinaty', 'Shorouk']],
    ['Giza', ['Mohandessin', 'Dokki', 'Sheikh Zayed', '6th of October']],
  ] as const)('%s contains %j', (governorate, names) => {
    const results = checkPinArea(governorate, OWNER_BOXES[governorate]);
    for (const name of names) expect(results.find((place) => place.name === name), name).toEqual({ name, inside: true });
  });
});

describe('only a stored box offers a pin — nothing is built in for any governorate', () => {
  it('Giza with no saved box is offered no pin, exactly like Cairo or Alexandria', () => {
    const empty: PinZone[] = [{ governorates: ['Cairo', 'Giza'], pinAreas: null }, { governorates: ['Alexandria'], pinAreas: {} }];
    for (const governorate of ['Giza', 'Cairo', 'Alexandria']) expect(pinAreaFor(governorate, empty), governorate).toBeNull();
  });

  it('a governorate a zone does not deliver to is offered no pin, even if some zone holds a box under its name', () => {
    expect(pinAreaFor('Giza', [{ governorates: ['Cairo'], pinAreas: { Giza: OWNER_BOXES.Giza } }])).toBeNull();
  });

  it('a NEW zone with a box works with no code change', () => {
    const portSaid = { west: 32.2, south: 31.15, east: 32.4, north: 31.3 };
    const zones: PinZone[] = [...ZONES, { governorates: ['Port Said'], pinAreas: { 'Port Said': portSaid } }];
    expect(pinAreaFor('port said ', zones)).toEqual(portSaid);
    expect(inPinArea({ latitude: 31.26, longitude: 32.3 }, pinAreaFor('Port Said', zones)!)).toBe(true);
  });

  it('a pin is checked against the CHOSEN governorate: a Madinaty pin is fine for Cairo and refused for Giza', () => {
    expect(accepted('Cairo', 30.0917, 31.6381)).toBe(true);
    expect(accepted('Giza', 30.0917, 31.6381)).toBe(false);
  });
});
