/** Random source for casino games: crypto-strength by default, injectable for tests. */
export type Rand = () => number;

export const cryptoRand: Rand = () => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
};

export const randInt = (n: number, rand: Rand = cryptoRand) => Math.floor(rand() * n);

/** Picks an index with probability proportional to its weight. */
export function weighted(weights: number[], rand: Rand = cryptoRand): number {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}

/** Deterministic generator for tests (mulberry32). */
export function seeded(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
