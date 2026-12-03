import { handValue, isBlackjack, isBust, newShoe, outcome, returned, type Card, type Hand } from '../blackjack';
import { newRace, pickWinner } from '../horses';
import * as poker from '../poker';
import { cryptoRand, randInt, type Rand } from '../rng';
import { betKey, settle as settleRoulette, spin as spinWheel, type RouletteBet } from '../roulette';
import { MACHINES, spinMachine, totalBet } from '../slots';
import {
  POKER_BLINDS,
  REFILL_AMOUNT,
  TIMING,
  type CasinoAction,
  type CasinoView,
  type FeedItem,
  type Payout,
  type TableId,
} from './types';

/**
 * Every casino table for a group of players: balances, bets, turns, timers and
 * payouts. The server runs one per online room; the browser runs one for solo
 * play. All randomness and money moves happen here, never in the UI.
 */

interface Player {
  id: string;
  name: string;
  balance: number;
  at: TableId | null;
  bot: boolean;
}

interface BjSeat {
  id: string;
  bet: number;
  hands: Hand[];
  win: number;
}

export interface RoomEnv {
  code: string | null;
  rand?: Rand;
  now?: () => number;
  schedule?: (fn: () => void, ms: number) => () => void;
  /** Called after any state change; the host sends each player their view. */
  onChange: () => void;
  /** Private message for one player (slot results). */
  onPrivate?: (id: string, msg: unknown) => void;
}

const fmt = (n: number) => Math.round(n).toLocaleString('es-ES');
const MAX_BET = 1_000_000;
const TABLES: TableId[] = ['ruleta', 'blackjack', 'caballos', 'poker', 'slots'];
const okAmount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= MAX_BET;

export class CasinoRoom {
  readonly players = new Map<string, Player>();
  hostId = '';
  private feed: FeedItem[] = [];
  private feedId = 0;
  private timers = new Map<string, () => void>();
  private readonly rand: Rand;
  private readonly now: () => number;
  private readonly schedule: (fn: () => void, ms: number) => () => void;

  // Roulette
  private rPhase: 'apuestas' | 'girando' = 'apuestas';
  private rBets = new Map<string, RouletteBet[]>();
  private rReady = new Set<string>();
  private rDeadline: number | null = null;
  private rResult: number | null = null;
  private rSpinStart: number | null = null;
  private rHistory: number[] = [];
  private rLast: Payout[] = [];

  // Horses
  private hPhase: 'apuestas' | 'carrera' | 'resultado' = 'apuestas';
  private hRace;
  private hBets = new Map<string, number[]>();
  private hReady = new Set<string>();
  private hDeadline: number | null = null;
  private hWinner: number | null = null;
  private hSeed: number | null = null;
  private hStart: number | null = null;
  private hLast: Payout[] = [];

  // Blackjack
  private bPhase: 'apuestas' | 'jugando' | 'fin' = 'apuestas';
  private bSeats: BjSeat[] = [];
  private bDealer: Card[] = [];
  private bShoe: Card[];
  private bTurn: { seat: number; hand: number } | null = null;
  private bReady = new Set<string>();
  private bDeadline: number | null = null;

  // Poker
  private pk = poker.newTable(POKER_BLINDS[0], POKER_BLINDS[1]);
  private pDeadline: number | null = null;
  private botCount = 0;

  constructor(private readonly env: RoomEnv) {
    this.rand = env.rand ?? cryptoRand;
    this.now = env.now ?? (() => Date.now());
    this.schedule =
      env.schedule ??
      ((fn, ms) => {
        const h = setTimeout(fn, ms);
        return () => clearTimeout(h);
      });
    this.hRace = newRace(this.rand);
    this.bShoe = newShoe(this.rand);
  }

  // ---------------------------------------------------------------- players
  addPlayer(id: string, name: string, balance: number) {
    this.players.set(id, { id, name, balance, at: null, bot: false });
    if (!this.hostId) this.hostId = id;
    if (this.env.code) this.say(`${name} entra en el casino`); // only worth saying with friends
    this.changed();
  }

  removePlayer(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    // Open bets are refunded; bets already in play are lost with the player.
    if (this.rPhase === 'apuestas') this.rBets.delete(id);
    if (this.hPhase === 'apuestas') this.hBets.delete(id);
    if (this.bPhase === 'apuestas') this.bSeats = this.bSeats.filter((s) => s.id !== id);
    else this.bSeats.filter((s) => s.id === id).forEach((s) => s.hands.forEach((h) => (h.done = true)));
    poker.removeSeat(this.pk, id);
    this.players.delete(id);
    if (this.hostId === id) this.hostId = [...this.players.values()].find((x) => !x.bot)?.id ?? '';
    this.say(`${p.name} se va`);
    this.afterBjChange();
    this.afterPokerChange();
    this.changed();
  }

  get humanCount() {
    return [...this.players.values()].filter((p) => !p.bot).length;
  }

  dispose() {
    this.timers.forEach((cancel) => cancel());
    this.timers.clear();
  }

  // ---------------------------------------------------------------- helpers
  private changed() {
    this.env.onChange();
  }

  private say(text: string, kind: FeedItem['kind'] = 'info') {
    this.feed = [...this.feed, { id: ++this.feedId, text, kind }].slice(-14);
  }

  private timer(key: string, ms: number, fn: () => void) {
    this.timers.get(key)?.();
    const cancel = this.schedule(() => {
      this.timers.delete(key);
      fn();
      this.changed();
    }, ms);
    this.timers.set(key, cancel);
  }

  private clearTimer(key: string) {
    this.timers.get(key)?.();
    this.timers.delete(key);
  }

  private take(p: Player, amount: number): boolean {
    if (!okAmount(amount) || amount > p.balance) return false;
    p.balance -= amount;
    return true;
  }

  private announce(p: Player | undefined, win: number, stake: number, where: string) {
    if (!p || win <= 0) return;
    const net = win - stake;
    if (net <= 0) return;
    this.say(`${p.name} gana ${fmt(win)} en ${where}`, win >= stake * 10 && win >= 500 ? 'big' : 'win');
  }

  // ---------------------------------------------------------------- messages
  handle(id: string, m: CasinoAction) {
    const p = this.players.get(id);
    if (!p) return;
    switch (m.t) {
      case 'c.refill':
        p.balance += REFILL_AMOUNT;
        break;
      case 'c.goto':
        if (m.table === null || TABLES.includes(m.table)) p.at = m.table;
        break;
      case 'c.rbet':
        this.rouletteBet(p, m.bet, m.amount);
        break;
      case 'c.rclear':
        this.rouletteClear(p);
        break;
      case 'c.rready':
        if (this.rPhase === 'apuestas' && this.rBets.has(id)) {
          this.rReady.add(id);
          if ([...this.rBets.keys()].every((k) => this.rReady.has(k))) this.rouletteSpin();
        }
        break;
      case 'c.hbet':
        this.horseBet(p, m.horse, m.amount);
        break;
      case 'c.hclear':
        this.horseClear(p);
        break;
      case 'c.hready':
        if (this.hPhase === 'apuestas' && this.hBets.has(id)) {
          this.hReady.add(id);
          if ([...this.hBets.keys()].every((k) => this.hReady.has(k))) this.horseStart();
        }
        break;
      case 'c.bbet':
        this.bjBet(p, m.amount);
        break;
      case 'c.bclear':
        this.bjClear(p);
        break;
      case 'c.bready':
        if (this.bPhase === 'apuestas' && this.bSeats.some((s) => s.id === id)) {
          this.bReady.add(id);
          if (this.bSeats.every((s) => this.bReady.has(s.id))) this.bjDeal();
        }
        break;
      case 'c.bact':
        if (['hit', 'stand', 'double', 'split'].includes(m.action)) this.bjAct(p, m.action);
        break;
      case 'c.psit':
        this.pokerSit(p, m.buyIn);
        break;
      case 'c.pleave':
        p.balance += poker.removeSeat(this.pk, id);
        this.afterPokerChange();
        break;
      case 'c.pact': {
        const i = this.pk.seats.findIndex((s) => s.id === id);
        const a = m.action;
        // Messages come from the network: only well-formed actions reach the engine.
        const valid = a && (['fold', 'check', 'call'].includes(a.type) || (a.type === 'raise' && okAmount(a.to)));
        if (i >= 0 && valid && poker.act(this.pk, i, a)) this.afterPokerChange();
        break;
      }
      case 'c.pbot':
        this.addBot();
        break;
      case 'c.slot':
        this.slot(p, m.machine, m.lineBet);
        break;
    }
    this.changed();
  }

  // ---------------------------------------------------------------- roulette
  private rouletteBet(p: Player, bet: RouletteBet['bet'], amount: number) {
    if (this.rPhase !== 'apuestas' || !this.take(p, amount)) return;
    const list = this.rBets.get(p.id) ?? [];
    const k = betKey(bet);
    const existing = list.find((b) => betKey(b.bet) === k);
    if (existing) existing.amount += amount;
    else list.push({ bet, amount });
    this.rBets.set(p.id, list);
    this.rReady.delete(p.id);
    if (this.rDeadline === null) {
      this.rDeadline = this.now() + TIMING.betWindow;
      this.timer('ruleta', TIMING.betWindow, () => this.rouletteSpin());
    }
  }

  private rouletteClear(p: Player) {
    if (this.rPhase !== 'apuestas') return;
    const list = this.rBets.get(p.id);
    if (!list) return;
    p.balance += list.reduce((s, b) => s + b.amount, 0);
    this.rBets.delete(p.id);
    this.rReady.delete(p.id);
    if (!this.rBets.size) {
      this.clearTimer('ruleta');
      this.rDeadline = null;
    }
  }

  private rouletteSpin() {
    if (this.rPhase !== 'apuestas' || !this.rBets.size) return;
    this.clearTimer('ruleta');
    this.rPhase = 'girando';
    this.rResult = spinWheel(this.rand);
    this.rSpinStart = this.now();
    this.rDeadline = null;
    this.timer('ruleta', TIMING.spin + 300, () => {
      const n = this.rResult!;
      this.rLast = [...this.rBets.entries()].map(([id, bets]) => {
        const stake = bets.reduce((s, b) => s + b.amount, 0);
        const win = settleRoulette(bets, n);
        const p = this.players.get(id);
        if (p) p.balance += win;
        this.announce(p, win, stake, 'la ruleta');
        return { id, stake, win };
      });
      this.rHistory = [n, ...this.rHistory].slice(0, 14);
      this.rBets.clear();
      this.rReady.clear();
      this.rPhase = 'apuestas';
      this.rSpinStart = null;
    });
  }

  // ---------------------------------------------------------------- horses
  private horseBet(p: Player, horse: number, amount: number) {
    if (this.hPhase !== 'apuestas' || !(horse >= 0 && horse < this.hRace.horses.length) || !this.take(p, amount)) return;
    const stakes = this.hBets.get(p.id) ?? Array(this.hRace.horses.length).fill(0);
    stakes[horse] += amount;
    this.hBets.set(p.id, stakes);
    this.hReady.delete(p.id);
    if (this.hDeadline === null) {
      this.hDeadline = this.now() + TIMING.betWindow;
      this.timer('caballos', TIMING.betWindow, () => this.horseStart());
    }
  }

  private horseClear(p: Player) {
    if (this.hPhase !== 'apuestas') return;
    const stakes = this.hBets.get(p.id);
    if (!stakes) return;
    p.balance += stakes.reduce((a, b) => a + b, 0);
    this.hBets.delete(p.id);
    this.hReady.delete(p.id);
    if (!this.hBets.size) {
      this.clearTimer('caballos');
      this.hDeadline = null;
    }
  }

  private horseStart() {
    if (this.hPhase !== 'apuestas' || !this.hBets.size) return;
    this.clearTimer('caballos');
    this.hPhase = 'carrera';
    this.hWinner = pickWinner(this.hRace.chances, this.rand);
    this.hSeed = randInt(2 ** 31, this.rand);
    this.hStart = this.now();
    this.hDeadline = null;
    this.timer('caballos', TIMING.race + 200, () => {
      const w = this.hWinner!;
      const odds = this.hRace.horses[w].odds;
      this.hLast = [...this.hBets.entries()].map(([id, stakes]) => {
        const stake = stakes.reduce((a, b) => a + b, 0);
        const win = Math.round(stakes[w] * odds);
        const p = this.players.get(id);
        if (p) p.balance += win;
        this.announce(p, win, stake, 'las carreras');
        return { id, stake, win };
      });
      this.hPhase = 'resultado';
      this.timer('caballos', TIMING.raceResult, () => {
        this.hRace = newRace(this.rand);
        this.hBets.clear();
        this.hReady.clear();
        this.hWinner = null;
        this.hSeed = null;
        this.hStart = null;
        this.hPhase = 'apuestas';
      });
    });
  }

  // ---------------------------------------------------------------- blackjack
  private draw(): Card {
    if (this.bShoe.length < 52) this.bShoe = newShoe(this.rand);
    return this.bShoe.pop()!;
  }

  private bjBet(p: Player, amount: number) {
    if (this.bPhase === 'fin') this.bjReset();
    if (this.bPhase !== 'apuestas') return;
    let seat = this.bSeats.find((s) => s.id === p.id);
    if (!seat) {
      if (this.bSeats.length >= 5 || !this.take(p, amount)) return;
      seat = { id: p.id, bet: 0, hands: [], win: 0 };
      this.bSeats.push(seat);
    } else if (!this.take(p, amount)) return;
    seat.bet += amount;
    this.bReady.delete(p.id);
    if (this.bDeadline === null) {
      this.bDeadline = this.now() + TIMING.bjBetWindow;
      this.timer('blackjack', TIMING.bjBetWindow, () => this.bjDeal());
    }
  }

  private bjClear(p: Player) {
    if (this.bPhase !== 'apuestas') return;
    const seat = this.bSeats.find((s) => s.id === p.id);
    if (!seat) return;
    p.balance += seat.bet;
    this.bSeats = this.bSeats.filter((s) => s !== seat);
    this.bReady.delete(p.id);
    if (!this.bSeats.length) {
      this.clearTimer('blackjack');
      this.bDeadline = null;
    }
  }

  private bjReset() {
    this.clearTimer('blackjack');
    this.bPhase = 'apuestas';
    this.bSeats = [];
    this.bDealer = [];
    this.bTurn = null;
    this.bReady.clear();
    this.bDeadline = null;
  }

  private bjDeal() {
    if (this.bPhase !== 'apuestas' || !this.bSeats.length) return;
    this.clearTimer('blackjack');
    this.bPhase = 'jugando';
    this.bDealer = [];
    for (const s of this.bSeats) s.hands = [{ cards: [], bet: s.bet, done: false, split: false }];
    for (let r = 0; r < 2; r++) {
      for (const s of this.bSeats) s.hands[0].cards.push(this.draw());
      this.bDealer.push(this.draw());
    }
    for (const s of this.bSeats) if (isBlackjack(s.hands[0].cards)) s.hands[0].done = true;
    if (isBlackjack(this.bDealer)) for (const s of this.bSeats) s.hands[0].done = true;
    // Fresh turn clock for the first hand (the betting countdown is over).
    this.bTurn = null;
    this.bDeadline = null;
    this.afterBjChange();
  }

  private bjAct(p: Player, action: 'hit' | 'stand' | 'double' | 'split') {
    const t = this.bTurn;
    if (this.bPhase !== 'jugando' || !t) return;
    const seat = this.bSeats[t.seat];
    if (!seat || seat.id !== p.id) return;
    const hand = seat.hands[t.hand];
    if (action === 'hit') {
      hand.cards.push(this.draw());
      if (handValue(hand.cards).total >= 21) hand.done = true;
    } else if (action === 'stand') {
      hand.done = true;
    } else if (action === 'double') {
      if (hand.cards.length !== 2 || !this.take(p, hand.bet)) return;
      hand.bet *= 2;
      hand.cards.push(this.draw());
      hand.done = true;
    } else if (action === 'split') {
      const [a, b] = hand.cards;
      const val = (c: Card) => (['10', 'J', 'Q', 'K'].includes(c.rank) ? 10 : c.rank);
      if (seat.hands.length !== 1 || hand.cards.length !== 2 || val(a) !== val(b) || !this.take(p, hand.bet)) return;
      const second: Hand = { cards: [hand.cards.pop()!, this.draw()], bet: hand.bet, done: false, split: true };
      hand.split = true;
      hand.cards.push(this.draw());
      seat.hands.push(second);
      if (a.rank === 'A') hand.done = second.done = true;
      for (const h of seat.hands) if (handValue(h.cards).total === 21) h.done = true;
    }
    this.afterBjChange();
  }

  /** Moves the turn to the next unfinished hand, or plays the dealer and pays. */
  private afterBjChange() {
    if (this.bPhase !== 'jugando') return;
    for (let s = 0; s < this.bSeats.length; s++) {
      const h = this.bSeats[s].hands.findIndex((x) => !x.done);
      if (h >= 0) {
        const changed = this.bTurn?.seat !== s || this.bTurn?.hand !== h;
        this.bTurn = { seat: s, hand: h };
        if (changed || this.bDeadline === null) {
          this.bDeadline = this.now() + TIMING.bjTurn;
          // Too slow: the hand stands.
          this.timer('blackjack', TIMING.bjTurn, () => {
            const seat = this.bSeats[s];
            if (seat?.hands[h] && !seat.hands[h].done) seat.hands[h].done = true;
            this.bDeadline = null;
            this.afterBjChange();
          });
        }
        return;
      }
    }
    // Dealer plays only if some hand is still alive.
    this.clearTimer('blackjack');
    this.bTurn = null;
    const alive = this.bSeats.some((s) => s.hands.some((h) => !isBust(h.cards)));
    if (alive && !isBlackjack(this.bDealer)) while (handValue(this.bDealer).total < 17) this.bDealer.push(this.draw());
    for (const s of this.bSeats) {
      s.win = s.hands.reduce((sum, h) => sum + returned(h, this.bDealer), 0);
      const p = this.players.get(s.id);
      if (p) p.balance += s.win;
      this.announce(p, s.win, s.hands.reduce((a, h) => a + h.bet, 0), 'el blackjack');
    }
    this.bPhase = 'fin';
    this.bDeadline = this.now() + TIMING.bjEnd;
    this.timer('blackjack', TIMING.bjEnd, () => this.bjReset());
  }

  // ---------------------------------------------------------------- poker
  private pokerSit(p: Player, buyIn: number) {
    const seat = this.pk.seats.find((s) => s.id === p.id);
    if (seat) {
      // Rebuy only between hands.
      if (poker.inHand(this.pk) || seat.stack > 0 || !this.take(p, buyIn)) return;
      seat.stack = buyIn;
    } else {
      if (this.pk.seats.length >= 8 || !this.take(p, buyIn)) return;
      poker.addSeat(this.pk, p.id, p.name, buyIn);
    }
    this.afterPokerChange();
  }

  private addBot() {
    if (this.pk.seats.length >= 8) return;
    const names = ['Bot Lola', 'Bot Tito', 'Bot Nora', 'Bot Max', 'Bot Iris', 'Bot Leo', 'Bot Vera'];
    const name = names[this.botCount++ % names.length];
    const id = `bot-${this.botCount}`;
    this.players.set(id, { id, name, balance: 0, at: 'poker', bot: true });
    poker.addSeat(this.pk, id, name, 2_000, true);
    this.afterPokerChange();
  }

  /** Schedules whatever the poker table needs next: next hand, a bot move or the turn clock. */
  private afterPokerChange() {
    const t = this.pk;
    if (!poker.inHand(t)) {
      this.pDeadline = null;
      // Busted bots leave the table.
      for (const s of [...t.seats])
        if (s.bot && s.stack <= 0) {
          poker.removeSeat(t, s.id);
          this.players.delete(s.id);
        }
      if (poker.canStart(t) && t.seats.some((s) => !s.bot && s.stack > 0)) {
        this.timer('poker', t.street === 'fin' ? TIMING.pokerNext : 1_200, () => {
          if (!poker.inHand(this.pk) && poker.canStart(this.pk)) {
            poker.startHand(this.pk, this.rand);
            this.afterPokerChange();
          }
        });
      } else this.clearTimer('poker');
      if (t.street === 'fin' && t.winners.length && t.handNo !== this.lastAnnounced) {
        this.lastAnnounced = t.handNo;
        for (const w of t.winners) {
          const s = t.seats.find((x) => x.id === w.id);
          if (s) this.say(`${s.name} se lleva ${fmt(w.amount)} en el póker${w.hand !== 'Todos se retiran' ? ` con ${w.hand.toLowerCase()}` : ''}`, w.amount >= 1000 ? 'big' : 'win');
        }
      }
      return;
    }
    const seat = t.seats[t.toAct];
    if (seat.bot) {
      this.pDeadline = null;
      const [lo, hi] = TIMING.botThink;
      this.timer('poker', lo + this.rand() * (hi - lo), () => {
        if (poker.inHand(this.pk) && this.pk.seats[this.pk.toAct] === seat) {
          poker.act(this.pk, this.pk.toAct, poker.botAction(this.pk, this.pk.toAct, this.rand));
          this.afterPokerChange();
        }
      });
    } else {
      this.pDeadline = this.now() + TIMING.pokerTurn;
      const handNo = t.handNo;
      const idx = t.toAct;
      this.timer('poker', TIMING.pokerTurn, () => {
        if (this.pk.handNo === handNo && this.pk.toAct === idx && poker.inHand(this.pk)) {
          const l = poker.legal(this.pk, idx);
          poker.act(this.pk, idx, l.check ? { type: 'check' } : { type: 'fold' });
          this.afterPokerChange();
        }
      });
    }
  }
  private lastAnnounced = 0;

  // ---------------------------------------------------------------- slots
  private slot(p: Player, machineId: string, lineBet: number) {
    const m = MACHINES.find((x) => x.id === machineId);
    if (!m || !okAmount(lineBet)) return;
    const bet = totalBet(m, lineBet);
    if (!this.take(p, bet)) return;
    const result = spinMachine(m, lineBet, this.rand);
    p.balance += result.total;
    this.announce(p, result.total, bet, m.name);
    this.env.onPrivate?.(p.id, { t: 'c.slotres', machine: m.id, result, bet });
  }

  // ---------------------------------------------------------------- views
  view(id: string): CasinoView {
    const pk = this.pk;
    const meIdx = pk.seats.findIndex((s) => s.id === id);
    const showdown = new Set(pk.shown);
    const dealerHidden = this.bPhase === 'jugando';
    return {
      code: this.env.code,
      you: id,
      hostId: this.hostId,
      now: this.now(),
      players: [...this.players.values()].map(({ id: pid, name, balance, at, bot }) => ({ id: pid, name, balance, at, bot })),
      feed: this.feed,
      ruleta: {
        phase: this.rPhase,
        deadline: this.rDeadline,
        result: this.rPhase === 'girando' ? this.rResult : null,
        spinStart: this.rSpinStart,
        history: this.rHistory,
        bets: [...this.rBets.entries()].map(([pid, bets]) => ({ id: pid, bets })),
        ready: [...this.rReady],
        last: this.rLast,
      },
      caballos: {
        phase: this.hPhase,
        deadline: this.hDeadline,
        horses: this.hRace.horses,
        bets: [...this.hBets.entries()].map(([pid, stakes]) => ({ id: pid, stakes })),
        ready: [...this.hReady],
        winner: this.hPhase === 'apuestas' ? null : this.hWinner,
        seed: this.hSeed,
        startAt: this.hStart,
        last: this.hLast,
      },
      blackjack: {
        phase: this.bPhase,
        deadline: this.bDeadline,
        seats: this.bSeats.map((s) => ({
          id: s.id,
          bet: s.bet,
          hands: s.hands,
          results: this.bPhase === 'fin' ? s.hands.map((h) => outcome(h, this.bDealer)) : [],
          win: s.win,
        })),
        dealer: this.bDealer.map((c, i) => (dealerHidden && i === 1 ? null : c)),
        turn: this.bTurn,
        ready: [...this.bReady],
      },
      poker: {
        street: pk.street,
        seats: pk.seats.map((s) => ({
          id: s.id,
          name: s.name,
          stack: s.stack,
          bet: s.bet,
          hole: s.hole.map((c) => (s.id === id || showdown.has(s.id) ? c : null)),
          folded: s.folded,
          allIn: s.allIn,
          out: s.out,
          bot: s.bot,
          lastAction: s.lastAction,
        })),
        board: pk.board,
        pot: poker.inHand(pk) ? poker.pot(pk) : 0,
        toAct: pk.toAct,
        currentBet: pk.currentBet,
        button: pk.button,
        handNo: pk.handNo,
        winners: pk.winners,
        deadline: this.pDeadline,
        blinds: POKER_BLINDS,
        legal: poker.inHand(pk) && meIdx >= 0 && pk.toAct === meIdx ? poker.legal(pk, meIdx) : null,
      },
    };
  }
}
