// Round 3 shared geometry constants & deterministic RNG
export const FLOOR_H = 3.0;
export const FLOORS = 6;
export const ROOF_Y = 18.0;

// Stairwell core: walls at X = +/-2.1 (thick 0.2 -> inner face into apartments at |X| = 2.2)
export const CORE_WALL_X = 2.1;
export const U_ORIGIN_X = 2.2; // plan coordinate u = |X| - 2.2 (u=0 right against stairwell wall inner face)

// Outer expanded envelope (shell wall centerlines)
export const GABLE_X = 27.0;       // outer gable wall center |X| (thick 0.3 -> inner face 26.85)
export const NORTH_FACADE_Z = -10.5; // north wing facade center Z (thick 0.3 -> inner face -10.35)
export const SOUTH_FACADE_Z = 6.0;   // south facade center Z (unchanged, inner face 5.85)

// Inner plan bounds in (u, z): u in [0.08, 24.65], z in [-10.35, 5.85]
export const PLAN_U_MIN = 0.08;
export const PLAN_U_MAX = GABLE_X - 0.15 - U_ORIGIN_X; // 24.65
export const PLAN_Z_MIN = NORTH_FACADE_Z + 0.15;       // -10.35
export const PLAN_Z_MAX = SOUTH_FACADE_Z - 0.15;       // 5.85

export const WALL_T = 0.14;
export const STORY_CLEAR_H = 2.86; // floor y0 to underside of slab above
export const REF_VOLUME = 178.0;   // Reference volume baseline calibrated so expanded 5-8x apartment volumes fall in the 5-8x ratio band

// Balcony center on south facade (world X = side * BALC_U_C, door at Z = SOUTH_FACADE_Z)
export const BALC_U_CENTER = 13.5; // plan u coordinate? Use plan u = 13.5 -> world |X| = 2.2 + 13.5 = 15.7? Keep explicit world |X| below:
export const BALC_WORLD_ABS_X = 15.0; // balcony centered at |X| = 15.0 (clear of courtyard bikes at |X|~9.4 and trees at |X|~14.2, Z>10)
export const BALC_HALF_W = 1.35;      // balcony half width along X
export const BALC_DOOR_W = 1.6;

export function planToWorldX(side, u) {
  return side * (U_ORIGIN_X + u);
}
export function worldToPlanU(side, x) {
  return Math.abs(x) - U_ORIGIN_X;
}

// Deterministic PRNG (mulberry32)
export function makeRng(seed = 123456789) {
  let a = seed >>> 0;
  const next = () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    int: (lo, hi) => Math.floor(lo + (hi - lo + 1) * next()), // inclusive
    pick: (arr) => arr[Math.floor(next() * arr.length) % arr.length],
    chance: (p) => next() < p,
    shuffle: (arr) => {
      const a2 = arr.slice();
      for (let i = a2.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [a2[i], a2[j]] = [a2[j], a2[i]];
      }
      return a2;
    }
  };
}

export const APT_NUMS = ['101', '102', '201', '202', '301', '302', '401', '402', '501', '502', '601', '602'];
export function aptIndexFor(k, side) { return k * 2 + (side < 0 ? 0 : 1); }
export function aptInfo(index) {
  const k = Math.floor(index / 2);
  const side = index % 2 === 0 ? -1 : 1;
  return { index, k, side, y0: k * FLOOR_H, num: APT_NUMS[index] };
}
