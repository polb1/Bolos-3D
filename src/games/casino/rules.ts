/**
 * Casino rules as pure functions (shared by the room server and the offline client):
 * cards and poker hands, blackjack totals, roulette payouts, slot reels and the horse race.
 * Play money only.
 */
import type { Rng } from '../../utils/random.ts';

// ------------------------------------------------------------------ cards
/** A card is 0…51: rank = c % 13 (0 = 2 … 12 = ace), suit = c / 13 (♠ ♥ ♦ ♣). */
export type Card = number;
export const rankOf = (c: Card) => (c % 13) + 2;
export const suitOf = (c: Card) => Math.floor(c / 13);
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const SUITS = ['♠', '♥', '♦', '♣'];
export const cardName = (c: Card) => RANKS[c % 13] + SUITS[suitOf(c)];

/** `decks` shuffled decks (Fisher–Yates). */
export function shoe(rng: Rng, decks = 1): Card[] {
  const s: Card[] = [];
  for (let d = 0; d < decks; d++) for (let c = 0; c < 52; c++) s.push(c);
  for (let i = s.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [s[i], s[j]] = [s[j], s[i]];
  }
  return s;
}

// ------------------------------------------------------------------ blackjack
/** Best blackjack total (aces 11 while it does not bust) and whether an ace still counts 11. */
export function bjTotal(cards: Card[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    const r = rankOf(c);
    total += r === 14 ? 11 : Math.min(r, 10);
    if (r === 14) aces++;
  }
  while (total > 21 && aces) (total -= 10), aces--;
  return { total, soft: aces > 0 };
}
export const isBlackjack = (cards: Card[]) => cards.length === 2 && bjTotal(cards).total === 21;

// ------------------------------------------------------------------ poker
export const HAND_NAMES = ['Carta alta', 'Pareja', 'Doble pareja', 'Trío', 'Escalera', 'Color', 'Full', 'Póker', 'Escalera de color'];

/** Score of exactly five cards: higher is better; category = Math.floor(score / 15 ** 5). */
function score5(cards: Card[]): number {
  const rs = cards.map(rankOf).sort((a, b) => b - a);
  const flush = cards.every((c) => suitOf(c) === suitOf(cards[0]));
  const uniq = [...new Set(rs)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (rs[0] - rs[4] === 4) straightHigh = rs[0];
    else if (rs[0] === 14 && rs[1] === 5) straightHigh = 5; // wheel A-2-3-4-5
  }
  // Group by count, then rank: [[count, rank], …] most important first.
  const groups = uniq.map((r) => [rs.filter((x) => x === r).length, r]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const counts = groups.map((g) => g[0]).join('');
  const cat = straightHigh && flush ? 8 : counts === '41' ? 7 : counts === '32' ? 6 : flush ? 5 : straightHigh ? 4 : counts === '311' ? 3 : counts === '221' ? 2 : counts === '2111' ? 1 : 0;
  const ties = straightHigh ? [straightHigh] : groups.map((g) => g[1]);
  return ties.reduce((v, r, i) => v + r * 15 ** (4 - i), cat * 15 ** 5);
}

/** Best five of 5…7 cards. */
export function bestHand(cards: Card[]): number {
  let best = 0;
  const n = cards.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++) {
      const five = cards.filter((_, i) => i !== a && i !== b);
      if (n === 7) best = Math.max(best, score5(five));
      else if (n === 6) {
        best = Math.max(best, score5(cards.filter((_, i) => i !== a)));
        break;
      }
    }
  return n === 5 ? score5(cards) : best;
}
export const handName = (score: number) => HAND_NAMES[Math.floor(score / 15 ** 5)];

// ------------------------------------------------------------------ roulette (single zero, European)
export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
/** Wheel order clockwise from 0 (for drawing and the ball's landing angle). */
export const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
export type RKind = 'num' | 'red' | 'black' | 'odd' | 'even' | 'low' | 'high' | 'dozen' | 'col';
export const R_KINDS: RKind[] = ['num', 'red', 'black', 'odd', 'even', 'low', 'high', 'dozen', 'col'];

/** What a roulette bet returns on `result` (stake included), 0 if it loses. */
export function roulettePay(kind: RKind, n: number, amount: number, result: number): number {
  const z = result === 0;
  const win =
    kind === 'num' ? n === result
    : kind === 'red' ? RED.has(result)
    : kind === 'black' ? !z && !RED.has(result)
    : kind === 'odd' ? !z && result % 2 === 1
    : kind === 'even' ? !z && result % 2 === 0
    : kind === 'low' ? result >= 1 && result <= 18
    : kind === 'high' ? result >= 19
    : kind === 'dozen' ? !z && Math.floor((result - 1) / 12) === n
    : !z && (result - 1) % 3 === n;
  const odds = kind === 'num' ? 35 : kind === 'dozen' || kind === 'col' ? 2 : 1;
  return win ? amount * (odds + 1) : 0;
}

// ------------------------------------------------------------------ slots
export const SYMBOLS = ['🍒', '🍋', '🍊', '🔔', '⭐', '7', '💎'];
const WEIGHTS = [8, 7, 6, 4, 3, 2, 1];
/** Pay (× bet) for three alike; two cherries pay 2× (about 97 % comes back over time). */
const THREE = [10, 15, 20, 40, 60, 120, 250];

export function spinReels(rng: Rng): number[] {
  const total = WEIGHTS.reduce((a, b) => a + b, 0);
  return [0, 1, 2].map(() => {
    let r = rng() * total;
    return WEIGHTS.findIndex((w) => (r -= w) < 0);
  });
}
export function slotPay(reels: number[], bet: number): number {
  if (reels[0] === reels[1] && reels[1] === reels[2]) return bet * THREE[reels[0]];
  const cherries = reels.filter((r) => r === 0).length;
  return cherries === 2 ? bet * 2 : 0;
}

// ------------------------------------------------------------------ horses (our own, invented)
export const HORSES = [
  { name: 'Relámpago Gitano', color: '#c0392b', p: 0.28 },
  { name: 'Duquesa de Hierro', color: '#2e6fb0', p: 0.22 },
  { name: 'Viento de Albacete', color: '#e0b030', p: 0.17 },
  { name: 'Bombón Salvaje', color: '#8e44ad', p: 0.14 },
  { name: 'Capitán Garbanzo', color: '#27ae60', p: 0.11 },
  { name: 'Tormenta Torpe', color: '#e67e22', p: 0.08 },
];
/** Decimal odds paid on a winning ticket (stake included): fair price less a 10 % house cut. */
export const horseOdds = (i: number) => Math.round((0.9 / HORSES[i].p) * 10) / 10;
export const RACE_TIME = 14; // s, roughly when the winner crosses the line

/** Finish order drawn from each horse's chance (the race animation then shows it). */
export function raceOrder(rng: Rng): number[] {
  const left = HORSES.map((_, i) => i);
  const order: number[] = [];
  while (left.length) {
    const tot = left.reduce((a, i) => a + HORSES[i].p, 0);
    let r = rng() * tot;
    const k = left.findIndex((i) => (r -= HORSES[i].p) < 0);
    order.push(left.splice(k < 0 ? left.length - 1 : k, 1)[0]);
  }
  return order;
}

/** Share of the track (0…1) horse `h` has run `t` s after the off; finishing order matches `order`. */
export function horseAt(seed: number, order: number[], h: number, t: number): number {
  const place = order.indexOf(h);
  const T = RACE_TIME + place * 0.45 + ((seed >> (h * 3)) & 7) * 0.02;
  if (t >= T) return 1;
  const u = Math.max(0, t / T);
  // Surges along the way, damped to nothing at the start and at the finish.
  const ph = ((seed >> (h * 4)) & 15) / 2.5;
  const surge = Math.sin(u * Math.PI * 3 + ph) * 0.035 * Math.sin(u * Math.PI);
  return Math.min(1, Math.max(0, u + surge));
}
