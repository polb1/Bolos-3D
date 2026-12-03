import { cryptoRand, randInt, type Rand } from './rng';

/** European single-zero roulette. */
export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];
const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export type Color = 'rojo' | 'negro' | 'verde';
export const colorOf = (n: number): Color => (n === 0 ? 'verde' : REDS.has(n) ? 'rojo' : 'negro');

export type BetKind =
  | { kind: 'pleno'; n: number }
  | { kind: 'color'; color: 'rojo' | 'negro' }
  | { kind: 'paridad'; even: boolean }
  | { kind: 'mitad'; low: boolean }
  | { kind: 'docena'; d: 1 | 2 | 3 }
  | { kind: 'columna'; c: 1 | 2 | 3 };

export interface RouletteBet {
  bet: BetKind;
  amount: number;
}

export const betKey = (b: BetKind) => JSON.stringify(b);

/** Payout multiplier (winnings, not counting the stake returned). */
export function payoutRatio(b: BetKind): number {
  switch (b.kind) {
    case 'pleno':
      return 35;
    case 'docena':
    case 'columna':
      return 2;
    default:
      return 1;
  }
}

export function wins(b: BetKind, n: number): boolean {
  if (n === 0) return b.kind === 'pleno' && b.n === 0;
  switch (b.kind) {
    case 'pleno':
      return b.n === n;
    case 'color':
      return colorOf(n) === b.color;
    case 'paridad':
      return (n % 2 === 0) === b.even;
    case 'mitad':
      return n <= 18 === b.low;
    case 'docena':
      return Math.ceil(n / 12) === b.d;
    case 'columna':
      return ((n - 1) % 3) + 1 === b.c;
  }
}

/** Total returned to the player for the spin (stake + winnings of winning bets). */
export function settle(bets: RouletteBet[], n: number): number {
  return bets.reduce((sum, { bet, amount }) => sum + (wins(bet, n) ? amount * (payoutRatio(bet) + 1) : 0), 0);
}

export const spin = (rand: Rand = cryptoRand) => randInt(37, rand);
