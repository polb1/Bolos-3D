import { cryptoRand, randInt, type Rand } from './rng';

/**
 * Blackjack, 6-deck shoe. Dealer stands on all 17s, blackjack pays 3:2,
 * double on any first two cards, one split (no resplit), no insurance.
 */
export type Suit = '♠' | '♥' | '♦' | '♣';
export interface Card {
  rank: string; // A, 2–10, J, Q, K
  suit: Suit;
}

const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS: Suit[] = ['♠', '♥', '♦', '♣'];
export const DECKS = 6;

export function newShoe(rand: Rand = cryptoRand): Card[] {
  const shoe: Card[] = [];
  for (let d = 0; d < DECKS; d++) for (const suit of SUITS) for (const rank of RANKS) shoe.push({ rank, suit });
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = randInt(i + 1, rand);
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
  return shoe;
}

const cardValue = (c: Card) => (c.rank === 'A' ? 1 : ['J', 'Q', 'K'].includes(c.rank) ? 10 : Number(c.rank));

/** Best total and whether an ace is counted as 11. */
export function handValue(cards: Card[]): { total: number; soft: boolean } {
  let total = cards.reduce((s, c) => s + cardValue(c), 0);
  const hasAce = cards.some((c) => c.rank === 'A');
  const soft = hasAce && total + 10 <= 21;
  if (soft) total += 10;
  return { total, soft };
}

export const isBlackjack = (cards: Card[]) => cards.length === 2 && handValue(cards).total === 21;
export const isBust = (cards: Card[]) => handValue(cards).total > 21;

export interface Hand {
  cards: Card[];
  bet: number;
  done: boolean;
  /** Came from a split: a 21 there is not a blackjack. */
  split: boolean;
}

export type Phase = 'apuesta' | 'jugando' | 'fin';

export interface Table {
  shoe: Card[];
  dealer: Card[];
  hands: Hand[];
  active: number;
  phase: Phase;
}

export function draw(t: Table, rand: Rand = cryptoRand): Card {
  if (t.shoe.length < 52) t.shoe = newShoe(rand); // reshuffle at the cut card
  return t.shoe.pop()!;
}

export function deal(shoe: Card[], bet: number, rand: Rand = cryptoRand): Table {
  const t: Table = { shoe, dealer: [], hands: [{ cards: [], bet, done: false, split: false }], active: 0, phase: 'jugando' };
  t.hands[0].cards.push(draw(t, rand));
  t.dealer.push(draw(t, rand));
  t.hands[0].cards.push(draw(t, rand));
  t.dealer.push(draw(t, rand));
  // Naturals end the round at once.
  if (isBlackjack(t.hands[0].cards) || isBlackjack(t.dealer)) {
    t.hands[0].done = true;
    t.phase = 'fin';
  }
  return t;
}

export const canDouble = (t: Table) => t.phase === 'jugando' && t.hands[t.active].cards.length === 2;
export function canSplit(t: Table) {
  const h = t.hands[t.active];
  return t.phase === 'jugando' && t.hands.length === 1 && h.cards.length === 2 && cardValue(h.cards[0]) === cardValue(h.cards[1]);
}

function advance(t: Table, rand: Rand) {
  while (t.active < t.hands.length && t.hands[t.active].done) t.active++;
  if (t.active < t.hands.length) return;
  t.active = t.hands.length - 1;
  // Dealer only plays if some hand is still alive.
  if (t.hands.some((h) => !isBust(h.cards))) {
    while (handValue(t.dealer).total < 17) t.dealer.push(draw(t, rand));
  }
  t.phase = 'fin';
}

export function hit(t: Table, rand: Rand = cryptoRand) {
  const h = t.hands[t.active];
  h.cards.push(draw(t, rand));
  if (handValue(h.cards).total >= 21) h.done = true;
  advance(t, rand);
}

export function stand(t: Table, rand: Rand = cryptoRand) {
  t.hands[t.active].done = true;
  advance(t, rand);
}

/** Doubles the bet for exactly one more card. The caller charges the extra stake. */
export function double(t: Table, rand: Rand = cryptoRand) {
  const h = t.hands[t.active];
  h.bet *= 2;
  h.cards.push(draw(t, rand));
  h.done = true;
  advance(t, rand);
}

/** Splits a pair into two hands. The caller charges the second stake. */
export function split(t: Table, rand: Rand = cryptoRand) {
  const h = t.hands[0];
  const second: Hand = { cards: [h.cards.pop()!], bet: h.bet, done: false, split: true };
  h.split = true;
  h.cards.push(draw(t, rand));
  second.cards.push(draw(t, rand));
  t.hands.push(second);
  // Split aces get one card each.
  if (h.cards[0].rank === 'A') {
    h.done = true;
    second.done = true;
  } else {
    if (handValue(h.cards).total === 21) h.done = true;
    if (handValue(second.cards).total === 21) second.done = true;
  }
  advance(t, rand);
}

export type Outcome = 'blackjack' | 'gana' | 'empate' | 'pierde';

export function outcome(hand: Hand, dealer: Card[]): Outcome {
  const p = handValue(hand.cards).total;
  const d = handValue(dealer).total;
  const pbj = !hand.split && isBlackjack(hand.cards);
  const dbj = isBlackjack(dealer);
  if (pbj && dbj) return 'empate';
  if (pbj) return 'blackjack';
  if (dbj) return 'pierde';
  if (p > 21) return 'pierde';
  if (d > 21 || p > d) return 'gana';
  return p === d ? 'empate' : 'pierde';
}

/** Amount returned for a hand (stake included). */
export function returned(hand: Hand, dealer: Card[]): number {
  switch (outcome(hand, dealer)) {
    case 'blackjack':
      return hand.bet * 2.5;
    case 'gana':
      return hand.bet * 2;
    case 'empate':
      return hand.bet;
    default:
      return 0;
  }
}
