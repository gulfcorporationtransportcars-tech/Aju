/** Identifier and deterministic-randomness helpers. */

let counter = 0;

/** Unique id for a new record, e.g. `uid('trip')` → `trip_m3k9x2a1_7`. */
export function uid(prefix = 'id'): string {
  counter = (counter + 1) % 1_000_000;
  const time = Date.now().toString(36);
  const rand = Math.floor(Math.random() * 36 ** 4)
    .toString(36)
    .padStart(4, '0');
  return `${prefix}_${time}${rand}_${counter.toString(36)}`;
}

/** Random salt for credential hashing. */
export function randomSalt(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Deterministic pseudo-random generator (mulberry32) for seed data, so the
 * demo environment is identical on every machine.
 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Helpers bound to one seeded generator. */
export function seededTools(seed: number) {
  const rnd = seededRandom(seed);
  return {
    rnd,
    /** Integer in `[min, max]`. */
    int: (min: number, max: number) => Math.floor(rnd() * (max - min + 1)) + min,
    /** Float in `[min, max)`. */
    float: (min: number, max: number) => rnd() * (max - min) + min,
    pick: <T>(items: readonly T[]): T => items[Math.floor(rnd() * items.length)]!,
    chance: (p: number) => rnd() < p,
  };
}
