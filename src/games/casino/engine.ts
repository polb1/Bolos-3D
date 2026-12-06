/**
 * The casino's tables, run by whoever holds the truth: the room server for everyone online,
 * or the browser itself offline. Pure logic with an injected clock (`now` in ms) so it is
 * testable. Wallets are play money: everyone starts with START_CHIPS and can top up at zero.
 *
 * Shared tables (everyone in the room sits at the same ones): roulette, horse races,
 * blackjack (5 seats against the bank) and Texas Hold'em poker (6 seats, bots fill gaps).
 * Slots are per player.
 */
import { createRng, type Rng } from '../../utils/random.ts';
import { bestHand, bjTotal, handName, HORSES, horseOdds, isBlackjack, rankOf, raceOrder, R_KINDS, RED, roulettePay, shoe, slotPay, spinReels, suitOf, RACE_TIME, type Card, type RKind } from './rules.ts';

export const START_CHIPS = 2000;
const MAX_CHIPS = 1e9;
const MAX_BET = 1e6;
export const ROULETTE_T = { bets: 20000, spin: 8000, pay: 5000 };
export const HORSE_T = { bets: 25000, race: (RACE_TIME + 4) * 1000, pay: 6000 };
const BJ_SEATS = 5;
const PK_SEATS = 6;
export const BLINDS = [10, 20] as const;
const BOT_NAMES = ['Lola', 'Paco', 'Mari Carmen', 'Toni', 'Rocío', 'Julián'];

export type CasinoAction =
  | { a: 'join'; name: string; chips: number }
  | { a: 'leave' }
  | { a: 'regen' }
  | { a: 'rbet'; kind: RKind; n: number; amount: number }
  | { a: 'hbet'; horse: number; amount: number }
  | { a: 'slot'; bet: number }
  | { a: 'bjsit' }
  | { a: 'bjleave' }
  | { a: 'bjbet'; amount: number }
  | { a: 'bj'; move: 'hit' | 'stand' | 'double' }
  | { a: 'psit' }
  | { a: 'pleave' }
  | { a: 'p'; move: 'fold' | 'check' | 'call' | 'raise'; amount: number };

/** A whole number within [lo, hi], or null (out of range is rejected, not clamped). */
const int = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null);

/** Validates an action from the network; null if malformed. */
export function parseAction(v: unknown, cleanName: (s: unknown) => string): CasinoAction | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const amount = int(o.amount, 1, MAX_BET);
  switch (o.a) {
    case 'join':
      return { a: 'join', name: cleanName(o.name), chips: typeof o.chips === 'number' && o.chips >= 0 ? Math.min(MAX_CHIPS, Math.floor(o.chips)) : START_CHIPS };
    case 'leave':
    case 'regen':
    case 'bjsit':
    case 'bjleave':
    case 'psit':
    case 'pleave':
      return { a: o.a };
    case 'rbet': {
      const n = int(o.n, 0, 36);
      return R_KINDS.includes(o.kind as RKind) && n !== null && amount ? { a: 'rbet', kind: o.kind as RKind, n, amount } : null;
    }
    case 'hbet': {
      const horse = int(o.horse, 0, HORSES.length - 1);
      return horse !== null && amount ? { a: 'hbet', horse, amount } : null;
    }
    case 'slot': {
      const bet = int(o.bet, 1, MAX_BET);
      return bet ? { a: 'slot', bet } : null;
    }
    case 'bjbet':
      return amount ? { a: 'bjbet', amount } : null;
    case 'bj':
      return o.move === 'hit' || o.move === 'stand' || o.move === 'double' ? { a: 'bj', move: o.move } : null;
    case 'p':
      return o.move === 'fold' || o.move === 'check' || o.move === 'call' || o.move === 'raise' ? { a: 'p', move: o.move, amount: int(o.amount, 0, MAX_CHIPS) ?? 0 } : null;
  }
  return null;
}

// ------------------------------------------------------------------ view types (what a client sees)
export interface Bet {
  id: string;
  name: string;
  amount: number;
}
export interface RouletteView {
  phase: 'bets' | 'spin' | 'pay';
  left: number;
  result: number | null;
  history: number[];
  bets: Array<Bet & { kind: RKind; n: number; win?: number }>;
  say: string;
}
export interface HorseView {
  phase: 'bets' | 'race' | 'pay';
  left: number;
  seed: number;
  /** Finish order, known once the gates open. */
  order: number[] | null;
  bets: Array<Bet & { horse: number; win?: number }>;
  history: number[];
  say: string;
}
export interface BjSeat {
  id: string;
  name: string;
  bet: number;
  cards: Card[];
  done: boolean;
  result?: 'win' | 'lose' | 'push' | 'bj' | 'bust';
  win?: number;
}
export interface BjView {
  phase: 'bets' | 'play' | 'pay';
  left: number;
  seats: Array<BjSeat | null>;
  /** -1 = face-down card. */
  dealer: Card[];
  turn: number;
  say: string;
}
export interface PkSeat {
  id: string;
  name: string;
  bot: boolean;
  stack: number;
  bet: number;
  total: number;
  folded: boolean;
  allin: boolean;
  /** -1 = face-down card. */
  cards: Card[];
  last: string;
  win?: number;
  hand?: string;
}
export interface PokerView {
  phase: 'wait' | 'hand' | 'show';
  left: number;
  street: number;
  board: Card[];
  pot: number;
  button: number;
  turn: number;
  curBet: number;
  minRaise: number;
  seats: Array<PkSeat | null>;
  say: string;
}
export interface CasinoView {
  me: { id: string; chips: number };
  people: string[];
  roulette: RouletteView;
  horses: HorseView;
  bj: BjView;
  poker: PokerView;
  slot: { reels: number[]; win: number; n: number } | null;
}

interface PkInternal extends PkSeat {
  acted: boolean;
  gone: boolean;
}

export class Casino {
  readonly players = new Map<string, { name: string; chips: number }>();
  /** Something changed since the last views were sent. */
  dirty = true;
  private readonly rng: Rng;
  private r: Omit<RouletteView, 'left'> & { until: number };
  private h: Omit<HorseView, 'left'> & { until: number };
  private bj: Omit<BjView, 'left' | 'seats'> & { until: number; seats: Array<BjSeat | null>; shoe: Card[] };
  private pk: Omit<PokerView, 'left' | 'seats' | 'pot'> & { until: number; seats: Array<PkInternal | null>; deck: Card[] };
  private slots = new Map<string, { reels: number[]; win: number; n: number }>();

  constructor(now: number, seed?: number) {
    this.rng = createRng(seed);
    this.r = { phase: 'bets', until: now + ROULETTE_T.bets, result: null, history: [], bets: [], say: 'Hagan sus apuestas' };
    this.h = { phase: 'bets', until: now + HORSE_T.bets, seed: 0, order: null, bets: [], history: [], say: 'Apuestas abiertas para la próxima carrera' };
    this.bj = { phase: 'bets', until: Infinity, seats: Array(BJ_SEATS).fill(null), dealer: [], turn: -1, say: 'Siéntese y haga su apuesta', shoe: [] };
    this.pk = { phase: 'wait', until: Infinity, street: 0, board: [], button: 0, turn: -1, curBet: 0, minRaise: BLINDS[1], seats: Array(PK_SEATS).fill(null), say: 'Mesa libre: siéntese para jugar', deck: [] };
  }

  // ------------------------------------------------------------------ wallet
  private take(id: string, amount: number) {
    const p = this.players.get(id);
    if (!p || amount < 1 || p.chips < amount) return false;
    p.chips -= amount;
    return true;
  }
  private give(id: string, amount: number) {
    const p = this.players.get(id);
    if (p && amount > 0) p.chips = Math.min(MAX_CHIPS, p.chips + amount);
  }

  act(id: string, a: CasinoAction, now: number) {
    if (a.a === 'join') {
      const p = this.players.get(id);
      if (p) p.name = a.name;
      else this.players.set(id, { name: a.name, chips: a.chips });
      this.dirty = true;
      return;
    }
    const p = this.players.get(id);
    if (!p) return;
    this.dirty = true;
    switch (a.a) {
      case 'leave':
        this.bjLeave(id, now);
        this.pkLeave(id, now);
        this.players.delete(id);
        this.slots.delete(id);
        break;
      case 'regen':
        if (p.chips < 10) p.chips = START_CHIPS;
        break;
      case 'rbet':
        if (this.r.phase === 'bets' && this.take(id, a.amount)) {
          const same = this.r.bets.find((b) => b.id === id && b.kind === a.kind && b.n === a.n);
          if (same) same.amount += a.amount;
          else this.r.bets.push({ id, name: p.name, kind: a.kind, n: a.kind === 'num' || a.kind === 'dozen' || a.kind === 'col' ? a.n : 0, amount: a.amount });
        }
        break;
      case 'hbet':
        if (this.h.phase === 'bets' && this.take(id, a.amount)) {
          const same = this.h.bets.find((b) => b.id === id && b.horse === a.horse);
          if (same) same.amount += a.amount;
          else this.h.bets.push({ id, name: p.name, horse: a.horse, amount: a.amount });
        }
        break;
      case 'slot':
        if (this.take(id, a.bet)) {
          const reels = spinReels(this.rng);
          const win = slotPay(reels, a.bet);
          this.give(id, win);
          this.slots.set(id, { reels, win, n: (this.slots.get(id)?.n ?? 0) + 1 });
        }
        break;
      case 'bjsit':
        this.bjSit(id, p.name);
        break;
      case 'bjleave':
        this.bjLeave(id, now);
        break;
      case 'bjbet':
        this.bjBet(id, a.amount, now);
        break;
      case 'bj':
        this.bjMove(id, a.move, now);
        break;
      case 'psit':
        this.pkSit(id, p.name, now);
        break;
      case 'pleave':
        this.pkLeave(id, now);
        break;
      case 'p': {
        const i = this.pk.seats.findIndex((s) => s?.id === id);
        if (i >= 0 && i === this.pk.turn && this.pk.phase === 'hand') this.pkAct(i, a.move, a.amount, now);
        break;
      }
    }
  }

  tick(now: number) {
    // Roulette: bets → spin (result drawn as the ball goes) → pay.
    if (now >= this.r.until) {
      this.dirty = true;
      if (this.r.phase === 'bets') {
        this.r.result = Math.floor(this.rng() * 37);
        Object.assign(this.r, { phase: 'spin', until: now + ROULETTE_T.spin, say: 'No va más' });
      } else if (this.r.phase === 'spin') {
        const n = this.r.result!;
        for (const b of this.r.bets) {
          b.win = roulettePay(b.kind, b.n, b.amount, n);
          this.give(b.id, b.win);
        }
        this.r.history = [n, ...this.r.history].slice(0, 12);
        Object.assign(this.r, { phase: 'pay', until: now + ROULETTE_T.pay, say: `${n} ${n === 0 ? 'verde' : RED.has(n) ? 'rojo' : 'negro'}${n ? (n % 2 ? ', impar' : ', par') : ''}` });
      } else Object.assign(this.r, { phase: 'bets', until: now + ROULETTE_T.bets, result: null, bets: [], say: 'Hagan sus apuestas' });
    }
    // Horses: bets → race → pay.
    if (now >= this.h.until) {
      this.dirty = true;
      if (this.h.phase === 'bets') {
        Object.assign(this.h, { phase: 'race', until: now + HORSE_T.race, seed: Math.floor(this.rng() * 2 ** 30), order: raceOrder(this.rng), say: '¡Y salen!' });
      } else if (this.h.phase === 'race') {
        const w = this.h.order![0];
        for (const b of this.h.bets) {
          b.win = b.horse === w ? Math.round(b.amount * horseOdds(w)) : 0;
          this.give(b.id, b.win);
        }
        this.h.history = [w, ...this.h.history].slice(0, 8);
        Object.assign(this.h, { phase: 'pay', until: now + HORSE_T.pay, say: `¡Gana ${HORSES[w].name}! Paga ${horseOdds(w)} por 1` });
      } else Object.assign(this.h, { phase: 'bets', until: now + HORSE_T.bets, order: null, bets: [], say: 'Apuestas abiertas para la próxima carrera' });
    }
    if (now >= this.bj.until) {
      this.dirty = true;
      if (this.bj.phase === 'bets') this.bjDeal(now);
      else if (this.bj.phase === 'play') this.bjMove(this.bj.seats[this.bj.turn]?.id ?? '', 'stand', now);
      else this.bjReset();
    }
    if (now >= this.pk.until) {
      this.dirty = true;
      if (this.pk.phase === 'hand') {
        const s = this.pk.seats[this.pk.turn];
        if (s?.bot) this.pkBot(this.pk.turn, now);
        else this.pkAct(this.pk.turn, s && s.bet >= this.pk.curBet ? 'check' : 'fold', 0, now);
      } else this.pkStart(now);
    }
  }

  // ------------------------------------------------------------------ blackjack
  private draw() {
    if (this.bj.shoe.length < 15) this.bj.shoe = shoe(this.rng, 6);
    return this.bj.shoe.pop()!;
  }
  private bjSit(id: string, name: string) {
    if (this.bj.seats.some((s) => s?.id === id)) return;
    const i = this.bj.seats.indexOf(null);
    if (i >= 0) this.bj.seats[i] = { id, name, bet: 0, cards: [], done: true };
  }
  private bjLeave(id: string, now: number) {
    const i = this.bj.seats.findIndex((s) => s?.id === id);
    if (i < 0) return;
    const s = this.bj.seats[i]!;
    if (this.bj.phase === 'bets') this.give(id, s.bet);
    else if (this.bj.phase === 'play' && !s.done) s.done = true; // the stake stays on the felt
    this.bj.seats[i] = null;
    if (this.bj.phase === 'play' && this.bj.turn === i) this.bjNext(now);
    if (this.bj.phase === 'bets' && !this.bj.seats.some((x) => x && x.bet)) this.bj.until = Infinity;
  }
  private bjBet(id: string, amount: number, now: number) {
    const s = this.bj.seats.find((x) => x?.id === id);
    if (!s || this.bj.phase !== 'bets' || !this.take(id, amount)) return;
    s.bet += amount;
    if (this.bj.until === Infinity) this.bj.until = now + 12000;
    if (this.bj.seats.every((x) => !x || x.bet)) this.bj.until = Math.min(this.bj.until, now + 2500);
    this.bj.say = 'Últimas apuestas';
  }
  private bjDeal(now: number) {
    const live = this.bj.seats.filter((s): s is BjSeat => !!s && s.bet > 0);
    if (!live.length) return void (this.bj.until = Infinity);
    for (const s of this.bj.seats) if (s) Object.assign(s, { cards: s.bet ? [this.draw(), this.draw()] : [], done: true, result: undefined, win: undefined });
    for (const s of live) s.done = isBlackjack(s.cards);
    this.bj.dealer = [this.draw(), this.draw()];
    this.bj.phase = 'play';
    this.bj.turn = -1;
    if (isBlackjack(this.bj.dealer)) return this.bjSettle(now);
    this.bjNext(now);
  }
  private bjNext(now: number) {
    const next = this.bj.seats.findIndex((s, i) => i > this.bj.turn && !!s && s.bet > 0 && !s.done);
    if (next < 0) return this.bjSettle(now);
    this.bj.turn = next;
    this.bj.until = now + 20000;
    this.bj.say = `Turno de ${this.bj.seats[next]!.name}: ${bjTotal(this.bj.seats[next]!.cards).total}`;
  }
  private bjMove(id: string, move: 'hit' | 'stand' | 'double', now: number) {
    const s = this.bj.seats[this.bj.turn];
    if (this.bj.phase !== 'play' || !s || s.id !== id) return;
    if (move === 'double') {
      if (s.cards.length !== 2 || !this.take(id, s.bet)) return;
      s.bet *= 2;
      s.cards.push(this.draw());
      s.done = true;
    } else if (move === 'hit') {
      s.cards.push(this.draw());
      s.done = bjTotal(s.cards).total >= 21;
    } else s.done = true;
    if (s.done) this.bjNext(now);
    else (this.bj.until = now + 20000), (this.bj.say = `${s.name}: ${bjTotal(s.cards).total}`);
  }
  private bjSettle(now: number) {
    const d = this.bj.dealer;
    const playing = this.bj.seats.filter((s): s is BjSeat => !!s && s.bet > 0);
    // The bank only draws if someone is still standing on a total.
    if (playing.some((s) => bjTotal(s.cards).total <= 21 && !isBlackjack(s.cards))) while (bjTotal(d).total < 17) d.push(this.draw());
    const dt = bjTotal(d).total;
    const dbj = isBlackjack(d);
    for (const s of playing) {
      const t = bjTotal(s.cards).total;
      const pbj = isBlackjack(s.cards);
      s.result = t > 21 ? 'bust' : pbj && !dbj ? 'bj' : dbj && !pbj ? 'lose' : dt > 21 || t > dt ? 'win' : t === dt ? 'push' : 'lose';
      s.win = s.result === 'bj' ? Math.floor(s.bet * 2.5) : s.result === 'win' ? s.bet * 2 : s.result === 'push' ? s.bet : 0;
      this.give(s.id, s.win);
      s.done = true;
    }
    Object.assign(this.bj, { phase: 'pay', turn: -1, until: now + 6000, say: dbj ? 'Blackjack de la banca' : dt > 21 ? `La banca se pasa con ${dt}` : `La banca tiene ${dt}` });
  }
  private bjReset() {
    for (const s of this.bj.seats) if (s) Object.assign(s, { bet: 0, cards: [], done: true, result: undefined, win: undefined });
    Object.assign(this.bj, { phase: 'bets', dealer: [], until: Infinity, say: 'Hagan sus apuestas' });
  }

  // ------------------------------------------------------------------ poker (Texas Hold'em, no limit)
  private pkSit(id: string, name: string, now: number) {
    const p = this.players.get(id)!;
    if (this.pk.seats.some((s) => s?.id === id) || p.chips < BLINDS[1] * 2) return;
    let i = this.pk.seats.indexOf(null);
    if (i < 0) i = this.pk.seats.findIndex((s) => s?.bot && (this.pk.phase !== 'hand' || s.folded)); // a bot gives up its seat
    if (i < 0) return;
    this.pk.seats[i] = { id, name, bot: false, stack: p.chips, bet: 0, total: 0, folded: true, allin: false, cards: [], last: '', acted: false, gone: false };
    p.chips = 0; // the whole wallet goes onto the table
    this.pkBots();
    if (this.pk.phase === 'wait') this.pk.until = now + 3000;
  }
  private pkLeave(id: string, now: number) {
    const i = this.pk.seats.findIndex((s) => s?.id === id);
    if (i < 0) return;
    const s = this.pk.seats[i]!;
    this.give(id, s.stack);
    s.stack = 0;
    if (this.pk.phase === 'hand' && !s.folded) {
      s.gone = true;
      if (i === this.pk.turn) this.pkAct(i, 'fold', 0, now);
      else (s.folded = true), this.pkCheckEnd(now);
    } else this.pk.seats[i] = null;
    this.pkBots();
  }
  /** Bots keep the table at 3+ players while a person sits; without people they leave. */
  private pkBots() {
    const humans = this.pk.seats.filter((s) => s && !s.bot && !s.gone).length;
    const inHand = this.pk.phase === 'hand';
    if (!humans) {
      this.pk.seats = this.pk.seats.map((s) => (s?.bot && !(inHand && !s.folded) ? null : s));
      return;
    }
    let n = this.pk.seats.filter(Boolean).length;
    for (let i = 0; i < PK_SEATS && n < 3; i++)
      if (!this.pk.seats[i]) {
        const used = new Set(this.pk.seats.map((s) => s?.name));
        const name = BOT_NAMES.find((b) => !used.has(b)) ?? 'Bot';
        this.pk.seats[i] = { id: `bot-${i}`, name, bot: true, stack: START_CHIPS, bet: 0, total: 0, folded: true, allin: false, cards: [], last: '', acted: false, gone: false };
        n++;
      }
  }
  private nextSeat(from: number, ok: (s: PkInternal) => boolean) {
    for (let k = 1; k <= PK_SEATS; k++) {
      const i = (from + k) % PK_SEATS;
      const s = this.pk.seats[i];
      if (s && ok(s)) return i;
    }
    return -1;
  }
  private pkStart(now: number) {
    const pk = this.pk;
    pk.seats = pk.seats.map((s) => (s?.gone ? null : s));
    for (const s of pk.seats) {
      if (!s) continue;
      if (s.bot && s.stack < BLINDS[1] * 2) s.stack = START_CHIPS;
      Object.assign(s, { bet: 0, total: 0, folded: false, allin: false, cards: [], last: '', acted: false, win: undefined, hand: undefined });
    }
    // People who cannot cover the big blind stand up with what they have left.
    pk.seats.forEach((s, i) => s && !s.bot && s.stack < BLINDS[1] && (this.give(s.id, s.stack), (pk.seats[i] = null)));
    this.pkBots();
    const players = pk.seats.filter((s): s is PkInternal => !!s);
    if (players.length < 2 || !players.some((s) => !s.bot)) {
      for (const s of players) s.folded = true;
      return Object.assign(pk, { phase: 'wait', until: Infinity, board: [], turn: -1, street: 0, say: 'Mesa libre: siéntese para jugar' });
    }
    pk.deck = shoe(this.rng, 1);
    pk.button = this.nextSeat(pk.button, () => true);
    const heads = players.length === 2;
    const sb = heads ? pk.button : this.nextSeat(pk.button, () => true);
    const bb = this.nextSeat(sb, () => true);
    this.pkPut(sb, BLINDS[0]);
    this.pkPut(bb, BLINDS[1]);
    pk.seats[sb]!.last = 'Ciega pequeña';
    pk.seats[bb]!.last = 'Ciega grande';
    for (const s of players) s.cards = [pk.deck.pop()!, pk.deck.pop()!];
    Object.assign(pk, { phase: 'hand', street: 0, board: [], curBet: BLINDS[1], minRaise: BLINDS[1], say: 'Nueva mano' });
    this.pkTurn(this.nextSeat(bb, (s) => !s.folded && !s.allin), now);
  }
  private pkPut(i: number, amount: number) {
    const s = this.pk.seats[i]!;
    const a = Math.min(amount, s.stack);
    s.stack -= a;
    s.bet += a;
    s.total += a;
    if (!s.stack) s.allin = true;
  }
  private pkTurn(i: number, now: number) {
    this.pk.turn = i;
    const s = this.pk.seats[i];
    this.pk.until = now + (s?.bot ? 1000 + this.rng() * 1500 : 25000);
  }
  private pkAct(i: number, move: 'fold' | 'check' | 'call' | 'raise', amount: number, now: number): void {
    const pk = this.pk;
    const s = pk.seats[i];
    if (!s || s.folded || s.allin) return;
    const toCall = pk.curBet - s.bet;
    if (move === 'check' && toCall > 0) return;
    if (move === 'fold') (s.folded = true), (s.last = 'No va');
    else if (move === 'check') s.last = 'Pasa';
    else if (move === 'call') {
      this.pkPut(i, toCall);
      s.last = s.allin ? 'All-in' : toCall ? `Iguala ${toCall}` : 'Pasa';
    } else {
      const max = s.bet + s.stack;
      const to = Math.min(max, Math.max(amount, pk.curBet + pk.minRaise));
      if (to <= pk.curBet) return this.pkAct(i, 'call', 0, now);
      this.pkPut(i, to - s.bet);
      pk.minRaise = Math.max(pk.minRaise, to - pk.curBet);
      pk.curBet = to;
      for (const o of pk.seats) if (o && o !== s) o.acted = false;
      s.last = s.allin ? 'All-in' : `Sube a ${to}`;
    }
    s.acted = true;
    this.pk.say = `${s.name}: ${s.last}`;
    this.pkCheckEnd(now);
  }
  private pkCheckEnd(now: number) {
    const pk = this.pk;
    const live = pk.seats.filter((s): s is PkInternal => !!s && !s.folded);
    if (live.length === 1) return this.pkShowdown(now, live[0]);
    const can = live.filter((s) => !s.allin);
    const pending = can.filter((s) => !s.acted || s.bet < pk.curBet);
    if (!pending.length || (can.length <= 1 && can.every((s) => s.bet >= pk.curBet))) return this.pkStreet(now);
    this.pkTurn(this.nextSeat(pk.turn, (s) => !s.folded && !s.allin && (!s.acted || s.bet < pk.curBet)), now);
  }
  private pkStreet(now: number) {
    const pk = this.pk;
    for (;;) {
      for (const s of pk.seats) if (s) (s.bet = 0), (s.acted = false);
      pk.curBet = 0;
      pk.minRaise = BLINDS[1];
      pk.street++;
      if (pk.street === 1) pk.board.push(pk.deck.pop()!, pk.deck.pop()!, pk.deck.pop()!);
      else if (pk.street <= 3) pk.board.push(pk.deck.pop()!);
      else return this.pkShowdown(now);
      pk.say = ['', 'Flop', 'Turn', 'River'][pk.street];
      const can = pk.seats.filter((s) => s && !s.folded && !s.allin);
      if (can.length >= 2) return this.pkTurn(this.nextSeat(pk.button, (s) => !s.folded && !s.allin), now);
    }
  }
  private pkShowdown(now: number, only?: PkInternal) {
    const pk = this.pk;
    const seats = pk.seats.filter((s): s is PkInternal => !!s);
    if (only) {
      only.win = seats.reduce((a, s) => a + s.total, 0);
      only.stack += only.win;
      pk.say = `${only.name} se lleva ${only.win}`;
    } else {
      const score = new Map(seats.filter((s) => !s.folded).map((s) => [s, bestHand([...s.cards, ...pk.board])]));
      for (const [s, v] of score) s.hand = handName(v);
      // Side pots: each level of contribution is won among those who put in at least that much.
      const levels = [...new Set(seats.map((s) => s.total).filter((t) => t > 0))].sort((a, b) => a - b);
      let prev = 0;
      for (const lv of levels) {
        const pot = seats.reduce((a, s) => a + Math.max(0, Math.min(s.total, lv) - prev), 0);
        const elig = [...score.keys()].filter((s) => s.total >= lv);
        prev = lv;
        if (!elig.length || !pot) continue;
        const best = Math.max(...elig.map((s) => score.get(s)!));
        const winners = elig.filter((s) => score.get(s) === best);
        winners.forEach((w, k) => {
          const share = Math.floor(pot / winners.length) + (k === 0 ? pot % winners.length : 0);
          w.win = (w.win ?? 0) + share;
          w.stack += share;
        });
      }
      const top = seats.filter((s) => s.win).sort((a, b) => b.win! - a.win!)[0];
      pk.say = top ? `Gana ${top.name} con ${top.hand}` : '';
    }
    for (const s of seats) s.total = 0; // the pot has been paid out
    Object.assign(pk, { phase: 'show', turn: -1, until: now + 7000 });
  }
  /** A plain, beatable bot: plays its cards' strength with some nerve and some fear. */
  private pkBot(i: number, now: number) {
    const pk = this.pk;
    const s = pk.seats[i]!;
    const toCall = pk.curBet - s.bet;
    let str: number;
    if (!pk.board.length) {
      const [a, b] = s.cards.map(rankOf).sort((x, y) => y - x);
      str = a === b ? 0.5 + a / 30 : (a + b - 4) / 32 + (suitOf(s.cards[0]) === suitOf(s.cards[1]) ? 0.05 : 0);
    } else str = [0.18, 0.45, 0.65, 0.8, 0.85, 0.88, 0.92, 0.97, 1][Math.floor(bestHand([...s.cards, ...pk.board]) / 15 ** 5)];
    str += (this.rng() - 0.5) * 0.2;
    const pot = pk.seats.reduce((a, o) => a + (o?.total ?? 0), 0);
    if (str > 0.75 && this.rng() < 0.7) this.pkAct(i, 'raise', pk.curBet + Math.max(pk.minRaise, Math.round(pot / 2 / 10) * 10), now);
    else if (toCall === 0) this.pkAct(i, 'check', 0, now);
    else if (str > 0.42 || (toCall <= BLINDS[1] && str > 0.25) || toCall < s.stack * 0.04) this.pkAct(i, 'call', 0, now);
    else this.pkAct(i, 'fold', 0, now);
  }

  // ------------------------------------------------------------------ views
  view(id: string, now: number): CasinoView {
    const left = (u: number) => (u === Infinity ? 0 : Math.max(0, u - now));
    const { until: ru, ...r } = this.r;
    const { until: hu, ...h } = this.h;
    const { until: bu, shoe: _s, ...bj } = this.bj;
    const { until: pu, deck: _d, ...pk } = this.pk;
    const show = pk.phase === 'show';
    return {
      me: { id, chips: this.players.get(id)?.chips ?? 0 },
      people: [...this.players.values()].map((p) => p.name),
      roulette: { ...r, bets: r.bets.map((b) => ({ ...b })), history: [...r.history], left: left(ru) },
      horses: { ...h, order: h.order && [...h.order], bets: h.bets.map((b) => ({ ...b })), history: [...h.history], left: left(hu) },
      bj: {
        ...bj,
        left: left(bu),
        seats: bj.seats.map((s) => s && { ...s, cards: [...s.cards] }),
        dealer: bj.phase === 'play' ? [bj.dealer[0], -1] : [...bj.dealer],
      },
      poker: {
        ...pk,
        left: left(pu),
        board: [...pk.board],
        pot: pk.seats.reduce((a, s) => a + (s?.total ?? 0), 0),
        seats: pk.seats.map((s) => {
          if (!s) return null;
          const { acted: _a, gone: _g, ...v } = s;
          return { ...v, cards: s.id === id || (show && !s.folded && s.hand) ? [...s.cards] : s.cards.map(() => -1) };
        }),
      },
      slot: this.slots.get(id) ?? null,
    };
  }
}
