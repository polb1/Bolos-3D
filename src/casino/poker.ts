import type { Card, Suit } from './blackjack';
import { cryptoRand, randInt, type Rand } from './rng';

/**
 * No-limit Texas Hold'em. Pure state + functions so the same engine runs on
 * the server (online tables) and in the browser (solo table with bots).
 */

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SUITS: Suit[] = ['♠', '♥', '♦', '♣'];
export const rankValue = (r: string) => RANKS.indexOf(r) + 2;

export function newDeck(rand: Rand = cryptoRand): Card[] {
  const d: Card[] = [];
  for (const suit of SUITS) for (const rank of RANKS) d.push({ rank, suit });
  for (let i = d.length - 1; i > 0; i--) {
    const j = randInt(i + 1, rand);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

// ------------------------------------------------------------------ hand evaluation
export const CATEGORY = ['Carta alta', 'Pareja', 'Doble pareja', 'Trío', 'Escalera', 'Color', 'Full', 'Póker', 'Escalera de color'];

/** Score of a 5-card hand: [category, tie-breakers…], compared lexicographically. */
function score5(cards: Card[]): number[] {
  const vals = cards.map((c) => rankValue(c.rank)).sort((a, b) => b - a);
  const flush = cards.every((c) => c.suit === cards[0].suit);
  const uniq = [...new Set(vals)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (vals[0] - vals[4] === 4) straightHigh = vals[0];
    else if (vals.join() === '14,5,4,3,2') straightHigh = 5; // wheel
  }
  const counts = new Map<number, number>();
  for (const v of vals) counts.set(v, (counts.get(v) ?? 0) + 1);
  // Groups ordered by size, then by rank.
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const byGroups = groups.map((g) => g[0]);
  if (straightHigh && flush) return [8, straightHigh];
  if (groups[0][1] === 4) return [7, ...byGroups];
  if (groups[0][1] === 3 && groups[1][1] === 2) return [6, ...byGroups];
  if (flush) return [5, ...vals];
  if (straightHigh) return [4, straightHigh];
  if (groups[0][1] === 3) return [3, ...byGroups];
  if (groups[0][1] === 2 && groups[1][1] === 2) return [2, ...byGroups];
  if (groups[0][1] === 2) return [1, ...byGroups];
  return [0, ...vals];
}

export function compareScores(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

function combos5(cards: Card[]): Card[][] {
  const out: Card[][] = [];
  const pick = (start: number, acc: Card[]) => {
    if (acc.length === 5) return void out.push(acc);
    for (let i = start; i <= cards.length - (5 - acc.length); i++) pick(i + 1, [...acc, cards[i]]);
  };
  pick(0, []);
  return out;
}

/** Best 5-card score out of 5–7 cards. */
export function bestHand(cards: Card[]): { score: number[]; cards: Card[] } {
  let best = { score: [-1], cards: [] as Card[] };
  for (const five of combos5(cards)) {
    const sc = score5(five);
    if (compareScores(sc, best.score) > 0) best = { score: sc, cards: five };
  }
  return best;
}

export const handName = (score: number[]) => CATEGORY[score[0]];

// ------------------------------------------------------------------ table state
export type Street = 'espera' | 'preflop' | 'flop' | 'turn' | 'river' | 'fin';

export interface Seat {
  id: string;
  name: string;
  stack: number;
  /** Chips put in during the current betting round. */
  bet: number;
  /** Chips put in during the whole hand. */
  committed: number;
  hole: Card[];
  folded: boolean;
  allIn: boolean;
  acted: boolean;
  bot: boolean;
  /** Not dealt in (joined mid-hand or busted). */
  out: boolean;
  lastAction: string;
}

export interface Winner {
  id: string;
  amount: number;
  hand: string;
}

export interface PokerState {
  seats: Seat[];
  button: number;
  sb: number;
  bb: number;
  deck: Card[];
  board: Card[];
  street: Street;
  toAct: number;
  currentBet: number;
  minRaise: number;
  handNo: number;
  winners: Winner[];
  /** Hole cards shown at showdown. */
  shown: string[];
}

export function newTable(sb = 10, bb = 20): PokerState {
  return { seats: [], button: -1, sb, bb, deck: [], board: [], street: 'espera', toAct: -1, currentBet: 0, minRaise: bb, handNo: 0, winners: [], shown: [] };
}

export function addSeat(t: PokerState, id: string, name: string, stack: number, bot = false) {
  t.seats.push({ id, name, stack, bet: 0, committed: 0, hole: [], folded: true, allIn: false, acted: false, bot, out: t.street !== 'espera' && t.street !== 'fin', lastAction: '' });
}

/** Removes a seat; mid-hand the player folds first. Returns the chips they leave with. */
export function removeSeat(t: PokerState, id: string): number {
  const i = t.seats.findIndex((s) => s.id === id);
  if (i < 0) return 0;
  if (inHand(t) && !t.seats[i].folded) {
    if (t.toAct === i) act(t, i, { type: 'fold' });
    else t.seats[i].folded = true;
  }
  const stack = t.seats[i].stack;
  // Chips already in the pot stay there; keep a ghost seat until the hand ends.
  if (inHand(t)) {
    t.seats[i].out = true;
    t.seats[i].stack = 0;
    t.seats[i].id = `left:${t.seats[i].id}`;
    return stack;
  }
  t.seats.splice(i, 1);
  if (t.button >= i) t.button--;
  return stack;
}

export const inHand = (t: PokerState) => t.street !== 'espera' && t.street !== 'fin';
const live = (t: PokerState) => t.seats.filter((s) => !s.out && !s.folded);
const canAct = (s: Seat) => !s.out && !s.folded && !s.allIn;
const next = (t: PokerState, from: number, ok: (s: Seat) => boolean) => {
  for (let k = 1; k <= t.seats.length; k++) {
    const i = (from + k) % t.seats.length;
    if (ok(t.seats[i])) return i;
  }
  return -1;
};

export const pot = (t: PokerState) => t.seats.reduce((s, p) => s + p.committed, 0);

function post(t: PokerState, i: number, amount: number) {
  const s = t.seats[i];
  const a = Math.min(amount, s.stack);
  s.stack -= a;
  s.bet += a;
  s.committed += a;
  if (s.stack === 0) s.allIn = true;
}

/** Players with chips can start a hand. */
export const canStart = (t: PokerState) => !inHand(t) && t.seats.filter((s) => s.stack > 0 && !s.id.startsWith('left:')).length >= 2;

export function startHand(t: PokerState, rand: Rand = cryptoRand) {
  t.seats = t.seats.filter((s) => !s.id.startsWith('left:'));
  for (const s of t.seats) {
    Object.assign(s, { bet: 0, committed: 0, hole: [], folded: s.stack <= 0, allIn: false, acted: false, out: s.stack <= 0, lastAction: '' });
  }
  t.deck = newDeck(rand);
  t.board = [];
  t.winners = [];
  t.shown = [];
  t.handNo++;
  const dealt = (s: Seat) => !s.out;
  t.button = next(t, t.button < 0 ? -1 : t.button, dealt);
  const headsUp = t.seats.filter(dealt).length === 2;
  // Heads-up the button posts the small blind.
  const sbi = headsUp ? t.button : next(t, t.button, dealt);
  const bbi = next(t, sbi, dealt);
  for (let r = 0; r < 2; r++) for (const s of t.seats) if (dealt(s)) s.hole.push(t.deck.pop()!);
  post(t, sbi, t.sb);
  post(t, bbi, t.bb);
  t.seats[sbi].lastAction = 'Ciega pequeña';
  t.seats[bbi].lastAction = 'Ciega grande';
  t.currentBet = t.bb;
  t.minRaise = t.bb;
  t.street = 'preflop';
  t.toAct = next(t, bbi, canAct);
  if (t.toAct < 0 || roundDone(t)) advanceStreet(t);
}

export type Action = { type: 'fold' } | { type: 'check' } | { type: 'call' } | { type: 'raise'; to: number };

export interface Legal {
  fold: boolean;
  check: boolean;
  call: number; // amount to call (0 if check)
  minRaiseTo: number; // 0 if raising is impossible
  maxRaiseTo: number;
}

export function legal(t: PokerState, i: number): Legal {
  const s = t.seats[i];
  const toCall = Math.min(t.currentBet - s.bet, s.stack);
  const maxTo = s.bet + s.stack;
  const minTo = Math.min(t.currentBet + t.minRaise, maxTo);
  const canRaise = maxTo > t.currentBet;
  return { fold: toCall > 0, check: toCall === 0, call: toCall, minRaiseTo: canRaise ? minTo : 0, maxRaiseTo: canRaise ? maxTo : 0 };
}

function roundDone(t: PokerState): boolean {
  const players = live(t);
  if (players.length <= 1) return true;
  const actors = players.filter((s) => !s.allIn);
  if (actors.length === 0) return true;
  if (actors.length === 1 && actors[0].bet >= t.currentBet) return true;
  return actors.every((s) => s.acted && s.bet === t.currentBet);
}

/** Applies an action for seat `i` (must be the seat to act). Returns false if illegal. */
export function act(t: PokerState, i: number, a: Action): boolean {
  if (!inHand(t) || t.toAct !== i) return false;
  const s = t.seats[i];
  const l = legal(t, i);
  switch (a.type) {
    case 'fold':
      s.folded = true;
      s.lastAction = 'Se retira';
      break;
    case 'check':
      if (!l.check) return false;
      s.lastAction = 'Pasa';
      break;
    case 'call':
      if (l.call <= 0) return false;
      post(t, i, l.call);
      s.lastAction = s.allIn ? 'All-in' : 'Iguala';
      break;
    case 'raise': {
      if (!l.minRaiseTo) return false;
      const to = Math.max(l.minRaiseTo, Math.min(Math.floor(a.to), l.maxRaiseTo));
      const raiseBy = to - t.currentBet;
      post(t, i, to - s.bet);
      if (raiseBy >= t.minRaise) {
        t.minRaise = raiseBy;
        // A full raise reopens the action for everyone else.
        for (const o of t.seats) if (o !== s) o.acted = false;
      }
      t.currentBet = Math.max(t.currentBet, s.bet);
      s.lastAction = s.allIn ? 'All-in' : `Sube a ${to}`;
      break;
    }
  }
  s.acted = true;
  if (live(t).length === 1) return finishHand(t), true;
  if (roundDone(t)) advanceStreet(t);
  else t.toAct = next(t, i, canAct);
  return true;
}

function advanceStreet(t: PokerState) {
  for (;;) {
    if (live(t).length <= 1) return finishHand(t);
    for (const s of t.seats) {
      s.bet = 0;
      s.acted = false;
    }
    t.currentBet = 0;
    t.minRaise = t.bb;
    if (t.street === 'preflop') {
      t.board.push(t.deck.pop()!, t.deck.pop()!, t.deck.pop()!);
      t.street = 'flop';
    } else if (t.street === 'flop') {
      t.board.push(t.deck.pop()!);
      t.street = 'turn';
    } else if (t.street === 'turn') {
      t.board.push(t.deck.pop()!);
      t.street = 'river';
    } else return finishHand(t);
    const first = next(t, t.button, canAct);
    // Everyone (or all but one) is all-in: run the board out.
    if (first < 0 || live(t).filter((s) => !s.allIn).length <= 1) continue;
    t.toAct = first;
    return;
  }
}

/** Splits the pot into main/side pots and pays the best eligible hands. */
function finishHand(t: PokerState) {
  const contenders = live(t);
  const total: Record<string, number> = {};
  const best = new Map<Seat, number[]>();
  if (contenders.length > 1) for (const s of contenders) best.set(s, bestHand([...s.hole, ...t.board]).score);

  const levels = [...new Set(t.seats.map((s) => s.committed).filter((c) => c > 0))].sort((a, b) => a - b);
  let prev = 0;
  for (const level of levels) {
    const slice = t.seats.reduce((sum, s) => sum + Math.max(0, Math.min(s.committed, level) - prev), 0);
    const eligible = contenders.filter((s) => s.committed >= level);
    prev = level;
    if (!eligible.length || !slice) continue;
    let winners = eligible;
    if (eligible.length > 1) {
      const top = eligible.reduce((a, b) => (compareScores(best.get(b)!, best.get(a)!) > 0 ? b : a));
      winners = eligible.filter((s) => compareScores(best.get(s)!, best.get(top)!) === 0);
    }
    // Odd chips go to the first winner left of the button.
    const order = [...winners].sort((a, b) => ((t.seats.indexOf(a) - t.button + t.seats.length) % t.seats.length) - ((t.seats.indexOf(b) - t.button + t.seats.length) % t.seats.length));
    const share = Math.floor(slice / winners.length);
    order.forEach((w, k) => {
      const amount = share + (k < slice - share * winners.length ? 1 : 0);
      w.stack += amount;
      total[w.id] = (total[w.id] ?? 0) + amount;
    });
  }
  t.winners = Object.entries(total).map(([id, amount]) => {
    const s = t.seats.find((x) => x.id === id)!;
    return { id, amount, hand: best.has(s) ? handName(best.get(s)!) : 'Todos se retiran' };
  });
  t.shown = contenders.length > 1 ? contenders.map((s) => s.id) : [];
  t.street = 'fin';
  t.toAct = -1;
}

// ------------------------------------------------------------------ bots
/** Rough hand strength 0..1 from hole cards (preflop) or the made hand. */
function strength(t: PokerState, s: Seat): number {
  if (!t.board.length) {
    const [a, b] = s.hole.map((c) => rankValue(c.rank)).sort((x, y) => y - x);
    let v = (a + b) / 28;
    if (a === b) v += 0.35;
    if (s.hole[0].suit === s.hole[1].suit) v += 0.06;
    if (a - b === 1) v += 0.04;
    return Math.min(1, v);
  }
  const cat = bestHand([...s.hole, ...t.board]).score[0];
  return Math.min(1, 0.15 + cat * 0.17);
}

/** Simple, slightly random strategy so bots fill a table without being trivial. */
export function botAction(t: PokerState, i: number, rand: Rand = cryptoRand): Action {
  const s = t.seats[i];
  const l = legal(t, i);
  const st = strength(t, s) + (rand() - 0.5) * 0.2;
  const potOdds = l.call / Math.max(1, pot(t) + l.call);
  if (l.minRaiseTo && st > 0.78 && rand() < 0.7) {
    const target = t.currentBet + Math.max(t.minRaise, Math.round((pot(t) * (0.5 + rand() * 0.5)) / 10) * 10);
    return { type: 'raise', to: Math.min(l.maxRaiseTo, Math.max(l.minRaiseTo, target)) };
  }
  if (l.check) return { type: 'check' };
  if (st > potOdds + 0.25 || (l.call <= t.bb && st > 0.3)) return { type: 'call' };
  return { type: 'fold' };
}
