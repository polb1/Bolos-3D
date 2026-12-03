import type { Card, Hand, Outcome } from '../blackjack';
import type { Horse } from '../horses';
import type { Action, Legal, Street, Winner } from '../poker';
import type { BetKind, RouletteBet } from '../roulette';
import type { SpinResult } from '../slots';

export type TableId = 'ruleta' | 'blackjack' | 'caballos' | 'poker' | 'slots';

/** Timings shared by the room and the UI so animations line up with payouts. */
export const TIMING = {
  betWindow: 15_000,
  bjBetWindow: 12_000,
  spin: 5_200,
  race: 7_000,
  raceResult: 4_500,
  bjTurn: 25_000,
  bjEnd: 5_000,
  pokerTurn: 30_000,
  pokerNext: 4_500,
  botThink: [800, 1_800] as const,
};

export const START_BALANCE = 10_000;
export const REFILL_AMOUNT = 10_000;
export const POKER_BLINDS = [10, 20] as const;
export const POKER_BUYINS = [500, 1_000, 2_000, 5_000];

export interface PlayerView {
  id: string;
  name: string;
  balance: number;
  at: TableId | null;
  bot: boolean;
}

export interface FeedItem {
  id: number;
  text: string;
  kind: 'win' | 'big' | 'info';
}

export interface Payout {
  id: string;
  stake: number;
  win: number;
}

export interface RouletteView {
  phase: 'apuestas' | 'girando';
  deadline: number | null;
  /** Revealed when the wheel starts spinning (the UI animates towards it). */
  result: number | null;
  spinStart: number | null;
  history: number[];
  bets: Array<{ id: string; bets: RouletteBet[] }>;
  ready: string[];
  last: Payout[];
}

export interface HorsesView {
  phase: 'apuestas' | 'carrera' | 'resultado';
  deadline: number | null;
  horses: Horse[];
  bets: Array<{ id: string; stakes: number[] }>;
  ready: string[];
  winner: number | null;
  /** Seed for the shared race animation. */
  seed: number | null;
  startAt: number | null;
  last: Payout[];
}

export interface BjSeatView {
  id: string;
  bet: number;
  hands: Hand[];
  results: Outcome[];
  win: number;
}

export interface BlackjackView {
  phase: 'apuestas' | 'jugando' | 'fin';
  deadline: number | null;
  seats: BjSeatView[];
  /** Hidden dealer card is null until the dealer plays. */
  dealer: Array<Card | null>;
  turn: { seat: number; hand: number } | null;
  ready: string[];
}

export interface PokerSeatView {
  id: string;
  name: string;
  stack: number;
  bet: number;
  /** Your own cards, cards shown at showdown, otherwise nulls. */
  hole: Array<Card | null>;
  folded: boolean;
  allIn: boolean;
  out: boolean;
  bot: boolean;
  lastAction: string;
}

export interface PokerView {
  street: Street;
  seats: PokerSeatView[];
  board: Card[];
  pot: number;
  toAct: number;
  currentBet: number;
  button: number;
  handNo: number;
  winners: Winner[];
  deadline: number | null;
  blinds: readonly [number, number];
  /** Your legal actions when it's your turn. */
  legal: Legal | null;
}

export interface CasinoView {
  code: string | null;
  you: string;
  hostId: string;
  now: number;
  players: PlayerView[];
  feed: FeedItem[];
  ruleta: RouletteView;
  caballos: HorsesView;
  blackjack: BlackjackView;
  poker: PokerView;
}

export type CasinoAction =
  | { t: 'c.refill' }
  | { t: 'c.goto'; table: TableId | null }
  | { t: 'c.rbet'; bet: BetKind; amount: number }
  | { t: 'c.rclear' }
  | { t: 'c.rready' }
  | { t: 'c.hbet'; horse: number; amount: number }
  | { t: 'c.hclear' }
  | { t: 'c.hready' }
  | { t: 'c.bbet'; amount: number }
  | { t: 'c.bclear' }
  | { t: 'c.bready' }
  | { t: 'c.bact'; action: 'hit' | 'stand' | 'double' | 'split' }
  | { t: 'c.psit'; buyIn: number }
  | { t: 'c.pleave' }
  | { t: 'c.pact'; action: Action }
  | { t: 'c.pbot' }
  | { t: 'c.slot'; machine: string; lineBet: number };

export type CasinoClientMessage =
  | CasinoAction
  | { t: 'c.create'; name: string }
  | { t: 'c.join'; code: string; name: string }
  | { t: 'c.leave' };

export type CasinoServerMessage =
  | { t: 'c.joined'; you: string; code: string }
  | { t: 'c.view'; view: CasinoView }
  | { t: 'c.slotres'; machine: string; result: SpinResult; bet: number }
  | { t: 'c.error'; msg: string };
