import { describe, expect, it } from 'vitest';
import type { Card } from './blackjack';
import { act, addSeat, bestHand, botAction, canStart, compareScores, handName, inHand, legal, newTable, pot, removeSeat, startHand, type PokerState } from './poker';
import { seeded } from './rng';

/** "As Kd 10h" → cards */
const cs = (s: string): Card[] =>
  s.split(' ').map((t) => ({ rank: t.slice(0, -1), suit: ({ s: '♠', h: '♥', d: '♦', c: '♣' } as const)[t.slice(-1) as 's'] }));
const name = (s: string) => handName(bestHand(cs(s)).score);
const cmp = (a: string, b: string) => Math.sign(compareScores(bestHand(cs(a)).score, bestHand(cs(b)).score));

describe('evaluación de manos', () => {
  it('names every category from 7 cards', () => {
    expect(name('As Ks Qs Js 10s 2d 3c')).toBe('Escalera de color');
    expect(name('9h 9d 9s 9c Ks 2d 3c')).toBe('Póker');
    expect(name('9h 9d 9s Kc Ks 2d 3c')).toBe('Full');
    expect(name('2h 7h 9h Jh Kh 2d 3c')).toBe('Color');
    expect(name('5h 6d 7s 8c 9s 2d 2c')).toBe('Escalera');
    expect(name('Ah 2d 3s 4c 5s Kd Qc')).toBe('Escalera'); // wheel
    expect(name('9h 9d 9s 4c Ks 2d 3c')).toBe('Trío');
    expect(name('9h 9d 4s 4c Ks 2d 3c')).toBe('Doble pareja');
    expect(name('9h 9d 5s 4c Ks 2d 3c')).toBe('Pareja');
    expect(name('9h 7d 5s 4c Ks 2d Jc')).toBe('Carta alta');
  });

  it('breaks ties by kickers and ranks', () => {
    expect(cmp('Ah Ad Ks 4c 3s', 'Ah Ad Qs 4c 3s')).toBe(1);
    expect(cmp('6h 7d 8s 9c 10s', 'Ah 2d 3s 4c 5s')).toBe(1); // 10-high beats the wheel
    expect(cmp('Kh Kd Ks 2c 2s', 'Qh Qd Qs Ac As')).toBe(1);
    expect(cmp('Ah Kd Qs Jc 9s', 'Ad Kc Qh Js 9d')).toBe(0);
    expect(cmp('2h 2d 3s 3c Ks', 'Ah Ad 2s 3c 4s')).toBe(1); // two pair beats pair
  });
});

function table(stacks: number[], rand = seeded(1)): PokerState {
  const t = newTable(10, 20);
  stacks.forEach((s, i) => addSeat(t, `p${i}`, `P${i}`, s));
  startHand(t, rand);
  return t;
}
// Chips on the table: stacks plus the pot while a hand is running (at the end it has been paid out).
const chips = (t: PokerState) => t.seats.reduce((s, p) => s + p.stack, 0) + (inHand(t) ? pot(t) : 0);

describe('mano de Texas Hold\'em', () => {
  it('posts blinds, deals two cards each and acts left of the big blind', () => {
    const t = table([1000, 1000, 1000]);
    expect(t.seats.every((s) => s.hole.length === 2)).toBe(true);
    expect(pot(t)).toBe(30);
    // button 0 → SB 1, BB 2, first to act 0
    expect(t.button).toBe(0);
    expect(t.toAct).toBe(0);
    expect(legal(t, 0)).toMatchObject({ check: false, call: 20, minRaiseTo: 40 });
  });

  it('heads-up: the button posts the small blind and acts first preflop', () => {
    const t = table([1000, 1000]);
    expect(t.seats[t.button].bet).toBe(10);
    expect(t.toAct).toBe(t.button);
  });

  it('everyone folding gives the pot to the last player', () => {
    const t = table([1000, 1000, 1000]);
    act(t, 0, { type: 'fold' });
    act(t, 1, { type: 'fold' });
    expect(t.street).toBe('fin');
    expect(t.winners).toEqual([{ id: 'p2', amount: 30, hand: 'Todos se retiran' }]);
    expect(chips(t)).toBe(3000);
  });

  it('streets advance and the board fills up to the river', () => {
    const t = table([1000, 1000, 1000]);
    act(t, 0, { type: 'call' });
    act(t, 1, { type: 'call' });
    act(t, 2, { type: 'check' });
    expect(t.street).toBe('flop');
    expect(t.board).toHaveLength(3);
    for (const st of ['turn', 'river', 'fin']) {
      for (let k = 0; k < 3 && t.street !== 'fin'; k++) act(t, t.toAct, { type: 'check' });
      expect(t.street).toBe(st);
    }
    expect(t.board).toHaveLength(5);
    expect(t.winners.reduce((s, w) => s + w.amount, 0)).toBe(60);
    expect(chips(t)).toBe(3000);
  });

  it('a raise reopens the action and sets the minimum re-raise', () => {
    const t = table([1000, 1000, 1000]);
    act(t, 0, { type: 'raise', to: 60 });
    expect(t.currentBet).toBe(60);
    expect(legal(t, 1).minRaiseTo).toBe(100);
    act(t, 1, { type: 'call' });
    act(t, 2, { type: 'call' });
    expect(t.street).toBe('flop');
    expect(pot(t)).toBe(180);
  });

  it('all-ins run the board out and side pots keep chips exact', () => {
    // Short stack all-in, two bigger stacks keep betting.
    const t = table([100, 1000, 1000], seeded(4));
    act(t, 0, { type: 'raise', to: 100 }); // all-in
    expect(t.seats[0].allIn).toBe(true);
    act(t, 1, { type: 'raise', to: 400 });
    act(t, 2, { type: 'call' });
    while (t.street !== 'fin') act(t, t.toAct, { type: 'check' });
    expect(chips(t)).toBe(2100);
    // The short stack can win at most 3 × 100 (main pot).
    const short = t.winners.find((w) => w.id === 'p0');
    if (short) expect(short.amount).toBeLessThanOrEqual(300);
  });

  it('two all-ins with no one left to act deal straight to showdown', () => {
    const t = table([500, 500], seeded(9));
    act(t, t.toAct, { type: 'raise', to: 500 });
    act(t, t.toAct, { type: 'call' });
    expect(t.street).toBe('fin');
    expect(t.board).toHaveLength(5);
    expect(chips(t)).toBe(1000);
  });

  it('rejects out-of-turn and illegal actions', () => {
    const t = table([1000, 1000, 1000]);
    expect(act(t, 1, { type: 'call' })).toBe(false);
    expect(act(t, 0, { type: 'check' })).toBe(false);
  });

  it('a player leaving mid-hand folds and keeps their stack', () => {
    const t = table([1000, 1000, 1000]);
    const left = removeSeat(t, 'p0');
    expect(left).toBe(1000);
    expect(inHand(t)).toBe(true);
    act(t, t.toAct, { type: 'fold' });
    expect(t.street).toBe('fin');
    expect(canStart(t)).toBe(true);
    startHand(t, seeded(2));
    expect(t.seats).toHaveLength(2);
  });

  it('bots always choose a legal action and hands finish', () => {
    const r = seeded(11);
    const t = newTable(10, 20);
    for (let i = 0; i < 5; i++) addSeat(t, `b${i}`, `Bot ${i}`, 1000, true);
    for (let h = 0; h < 40 && canStart(t); h++) {
      startHand(t, r);
      let guard = 0;
      while (inHand(t) && guard++ < 200) expect(act(t, t.toAct, botAction(t, t.toAct, r))).toBe(true);
      expect(t.street).toBe('fin');
      expect(chips(t)).toBe(5000);
    }
  });
});
