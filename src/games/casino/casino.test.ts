import { describe, expect, it } from 'vitest';
import { createRng } from '../../utils/random';
import { Casino, HORSE_T, parseAction, ROULETTE_T, START_CHIPS } from './engine';
import { bestHand, bjTotal, handName, HORSES, horseAt, horseOdds, raceOrder, roulettePay, slotPay, spinReels } from './rules';

// Cards: rank index + 13 × suit (♠ 0, ♥ 13, ♦ 26, ♣ 39); 12 = ace.
const c = (r: string, s = 0) => '23456789TJQKA'.indexOf(r) + 13 * s;
const name = (s: unknown) => String(s);

describe('casino rules', () => {
  it('poker hands rank in the right order, wheel and kickers included', () => {
    const royal = bestHand([c('A'), c('K'), c('Q'), c('J'), c('T'), c('2', 1), c('3', 2)]);
    const quads = bestHand([c('9'), c('9', 1), c('9', 2), c('9', 3), c('K'), c('2', 1), c('3', 2)]);
    const full = bestHand([c('9'), c('9', 1), c('9', 2), c('K', 3), c('K'), c('2', 1), c('3', 2)]);
    const wheel = bestHand([c('A'), c('2', 1), c('3', 2), c('4', 3), c('5'), c('9', 1), c('J', 2)]);
    const pairA = bestHand([c('A'), c('A', 1), c('3', 2), c('7', 3), c('9'), c('J', 1), c('Q', 2)]);
    const pairAlow = bestHand([c('A'), c('A', 1), c('3', 2), c('7', 3), c('9'), c('J', 1), c('T', 2)]);
    expect(handName(royal)).toBe('Escalera de color');
    expect(handName(wheel)).toBe('Escalera');
    expect(royal > quads && quads > full && full > wheel && wheel > pairA && pairA > pairAlow).toBe(true);
  });

  it('blackjack totals count aces as 1 or 11', () => {
    expect(bjTotal([c('A'), c('K')]).total).toBe(21);
    expect(bjTotal([c('A'), c('A', 1), c('9')]).total).toBe(21);
    expect(bjTotal([c('K'), c('Q'), c('5')]).total).toBe(25);
  });

  it('roulette pays straight 35:1, dozens 2:1, colours 1:1, and zero beats the even bets', () => {
    expect(roulettePay('num', 17, 10, 17)).toBe(360);
    expect(roulettePay('dozen', 1, 10, 17)).toBe(30);
    expect(roulettePay('red', 0, 10, 1)).toBe(20);
    expect(roulettePay('black', 0, 10, 0)).toBe(0);
    expect(roulettePay('col', 0, 10, 34)).toBe(30);
  });

  it('slots and horses keep a small house edge', () => {
    const rng = createRng(7);
    let back = 0;
    for (let i = 0; i < 200000; i++) back += slotPay(spinReels(rng), 1);
    expect(back / 200000).toBeGreaterThan(0.85);
    expect(back / 200000).toBeLessThan(1);
    for (let i = 0; i < HORSES.length; i++) expect(HORSES[i].p * horseOdds(i)).toBeLessThan(0.95);
    const order = raceOrder(rng);
    expect([...order].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    // The animation crosses the line in the drawn order.
    const t = (h: number) => [...Array(400).keys()].find((k) => horseAt(123, order, h, k / 20) >= 1)!;
    expect(order.map(t)).toEqual([...order.map(t)].sort((a, b) => a - b));
  });
});

describe('casino tables', () => {
  it('roulette takes the stake, spins and pays the winners', () => {
    const k = new Casino(0, 1);
    k.act('a', { a: 'join', name: 'Ana', chips: START_CHIPS }, 0);
    for (let n = 0; n <= 36; n++) k.act('a', { a: 'rbet', kind: 'num', n, amount: 10 }, 0);
    expect(k.view('a', 0).me.chips).toBe(START_CHIPS - 370);
    k.tick(ROULETTE_T.bets);
    k.tick(ROULETTE_T.bets + ROULETTE_T.spin);
    expect(k.view('a', 0).me.chips).toBe(START_CHIPS - 370 + 360); // one number always wins
    k.act('a', { a: 'rbet', kind: 'red', n: 0, amount: 10 }, 0); // closed: not taken
    expect(k.view('a', 0).me.chips).toBe(START_CHIPS - 10);
  });

  it('a horse ticket pays its odds when its horse wins', () => {
    const k = new Casino(0, 3);
    k.act('a', { a: 'join', name: 'Ana', chips: 600 }, 0);
    for (let h = 0; h < 6; h++) k.act('a', { a: 'hbet', horse: h, amount: 100 }, 0);
    k.tick(HORSE_T.bets);
    const w = k.view('a', 0).horses.order![0];
    k.tick(HORSE_T.bets + HORSE_T.race);
    expect(k.view('a', 0).me.chips).toBe(Math.round(100 * horseOdds(w)));
  });

  it('blackjack deals, lets the seat play and settles against the bank', () => {
    const k = new Casino(0, 5);
    k.act('a', { a: 'join', name: 'Ana', chips: 1000 }, 0);
    k.act('a', { a: 'bjsit' }, 0);
    k.act('a', { a: 'bjbet', amount: 100 }, 0);
    k.tick(2500);
    let v = k.view('a', 2500).bj;
    if (v.phase === 'play') {
      expect(v.dealer[1]).toBe(-1); // hole card hidden
      k.act('a', { a: 'bj', move: 'stand' }, 2600);
      v = k.view('a', 2600).bj;
    }
    expect(v.phase).toBe('pay');
    const s = v.seats.find((x) => x?.id === 'a')!;
    expect(k.view('a', 0).me.chips).toBe(900 + s.win!);
  });

  it('poker: bots fill the table, a hand plays out and no chip is created or lost', () => {
    const k = new Casino(0, 9);
    k.act('a', { a: 'join', name: 'Ana', chips: 1000 }, 0);
    k.act('a', { a: 'psit' }, 0);
    const total = () => k.view('a', 0).poker.seats.reduce((s, x) => s + (x ? x.stack : 0), 0) + k.view('a', 0).poker.pot;
    const before = total();
    expect(k.view('a', 0).poker.seats.filter(Boolean)).toHaveLength(3);
    let now = 0;
    for (let i = 0; i < 400 && k.view('a', now).poker.phase !== 'show'; i++) {
      now += 500;
      const v = k.view('a', now).poker;
      if (v.phase === 'hand' && v.seats[v.turn]?.id === 'a') k.act('a', { a: 'p', move: 'call', amount: 0 }, now);
      k.tick(now);
    }
    const v = k.view('a', now).poker;
    expect(v.phase).toBe('show');
    expect(v.seats.some((s) => s?.win)).toBe(true);
    expect(total()).toBe(before);
    k.act('a', { a: 'pleave' }, now);
    expect(k.view('a', now).me.chips).toBe(v.seats.find((s) => s?.id === 'a')!.stack);
  });

  it('only lets you top up at zero, and rejects malformed actions', () => {
    const k = new Casino(0);
    k.act('a', { a: 'join', name: 'Ana', chips: 50 }, 0);
    k.act('a', { a: 'regen' }, 0);
    expect(k.view('a', 0).me.chips).toBe(50);
    k.act('a', { a: 'slot', bet: 50 }, 0);
    const left = k.view('a', 0).me.chips;
    if (left < 10) {
      k.act('a', { a: 'regen' }, 0);
      expect(k.view('a', 0).me.chips).toBe(START_CHIPS);
    }
    expect(parseAction({ a: 'rbet', kind: 'oro', n: 1, amount: 5 }, name)).toBeNull();
    expect(parseAction({ a: 'rbet', kind: 'num', n: 99, amount: -5 }, name)).toBeNull();
    expect(parseAction({ a: 'p', move: 'raise', amount: 80 }, name)).toEqual({ a: 'p', move: 'raise', amount: 80 });
  });
});
