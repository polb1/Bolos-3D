import { cryptoRand, weighted, type Rand } from './rng';

/** A field of horses with fixed decimal odds; the house margin is built into the odds. */
export interface Horse {
  name: string;
  color: string;
  /** Decimal odds: a winning bet returns stake × odds. */
  odds: number;
}

const NAMES = ['Relámpago', 'Canela', 'Tormenta', 'Bribón', 'Duquesa', 'Centella', 'Pimienta', 'Galerna', 'Zafiro', 'Trueno', 'Brisa', 'Cometa'];
const COLORS = ['#d8f24a', '#6ee8fa', '#ffd23f', '#ff7a8a', '#b48cff', '#7dffb0'];
export const MARGIN = 0.92; // ~8 % house edge

/** Builds a race: random strengths, odds derived from the true chances minus the margin. */
export function newRace(rand: Rand = cryptoRand, size = 6): { horses: Horse[]; chances: number[] } {
  const pool = [...NAMES];
  const strength = Array.from({ length: size }, () => 0.4 + rand() ** 1.6 * 2.6);
  const total = strength.reduce((a, b) => a + b, 0);
  const chances = strength.map((s) => s / total);
  const horses = chances.map((p, i) => {
    const name = pool.splice(Math.floor(rand() * pool.length), 1)[0];
    return { name, color: COLORS[i % COLORS.length], odds: Math.max(1.2, Math.round((MARGIN / p) * 10) / 10) };
  });
  return { horses, chances };
}

export const pickWinner = (chances: number[], rand: Rand = cryptoRand) => weighted(chances, rand);

/**
 * Progress curves for the animation (0..1 over the race) that respect the
 * already-decided winner: the winner crosses first, the rest finish in a
 * random order behind, with lead changes along the way.
 */
export function raceCurves(n: number, winner: number, rand: Rand = cryptoRand): Array<(t: number) => number> {
  const finish = Array.from({ length: n }, (_, i) => (i === winner ? 1 : 0.9 - rand() * 0.07));
  return finish.map((end, i) => {
    const wobbles = [0, 1, 2].map(() => ({ a: (rand() - 0.5) * 0.06, f: 1 + rand() * 3, p: rand() * 6 }));
    const late = i === winner ? 0.6 + rand() * 0.6 : 0.8 + rand() * 0.6; // winners often finish strong
    return (t: number) => {
      const base = end * Math.pow(t, late);
      const wob = wobbles.reduce((s, w) => s + w.a * Math.sin(t * Math.PI * w.f + w.p), 0) * Math.sin(Math.PI * t);
      return Math.max(0, Math.min(1, base + wob));
    };
  });
}
