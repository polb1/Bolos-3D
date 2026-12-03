import { describe, expect, it } from 'vitest';
import { canDouble, canSplit, deal, double, handValue, hit, newShoe, outcome, returned, split, stand, type Card, type Table } from './blackjack';
import { MARGIN, newRace, pickWinner, raceCurves } from './horses';
import { colorOf, settle, spin, WHEEL_ORDER, wins } from './roulette';
import { seeded } from './rng';
import { evaluate, MACHINES, rtp, spinMachine } from './slots';

const c = (rank: string): Card => ({ rank, suit: '♠' });

describe('ruleta', () => {
  it('wheel has 37 distinct pockets and 18 reds', () => {
    expect(new Set(WHEEL_ORDER).size).toBe(37);
    expect(WHEEL_ORDER.filter((n) => colorOf(n) === 'rojo')).toHaveLength(18);
    expect(colorOf(0)).toBe('verde');
  });

  it('pays standard odds', () => {
    expect(settle([{ bet: { kind: 'pleno', n: 17 }, amount: 10 }], 17)).toBe(360);
    expect(settle([{ bet: { kind: 'color', color: 'rojo' }, amount: 10 }], 1)).toBe(20);
    expect(settle([{ bet: { kind: 'docena', d: 3 }, amount: 10 }], 36)).toBe(30);
    expect(settle([{ bet: { kind: 'columna', c: 1 }, amount: 10 }], 34)).toBe(30);
    expect(settle([{ bet: { kind: 'paridad', even: true }, amount: 10 }], 8)).toBe(20);
  });

  it('zero loses every outside bet', () => {
    for (const bet of [{ kind: 'color', color: 'negro' }, { kind: 'paridad', even: true }, { kind: 'mitad', low: true }] as const)
      expect(wins(bet, 0)).toBe(false);
    expect(wins({ kind: 'pleno', n: 0 }, 0)).toBe(true);
  });

  it('spins land in 0–36', () => {
    const r = seeded(1);
    for (let i = 0; i < 2000; i++) expect(spin(r)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...Array.from({ length: 2000 }, () => spin(r)))).toBe(36);
  });
});

describe('blackjack', () => {
  const table = (player: string[], dealer: string[], shoeTop: string[] = []): Table => ({
    shoe: [...newShoe(seeded(3)), ...shoeTop.reverse().map(c)],
    dealer: dealer.map(c),
    hands: [{ cards: player.map(c), bet: 10, done: false, split: false }],
    active: 0,
    phase: 'jugando',
  });

  it('counts soft and hard totals', () => {
    expect(handValue([c('A'), c('6')])).toEqual({ total: 17, soft: true });
    expect(handValue([c('A'), c('6'), c('10')])).toEqual({ total: 17, soft: false });
    expect(handValue([c('A'), c('A'), c('9')]).total).toBe(21);
    expect(handValue([c('K'), c('Q'), c('2')]).total).toBe(22);
  });

  it('6-deck shoe', () => {
    expect(newShoe(seeded(1))).toHaveLength(312);
  });

  it('blackjack pays 3:2, a win 1:1, a push returns the stake', () => {
    expect(returned({ cards: [c('A'), c('K')], bet: 10, done: true, split: false }, [c('10'), c('7')])).toBe(25);
    expect(returned({ cards: [c('10'), c('9')], bet: 10, done: true, split: false }, [c('10'), c('8')])).toBe(20);
    expect(returned({ cards: [c('10'), c('8')], bet: 10, done: true, split: false }, [c('10'), c('8')])).toBe(10);
    expect(outcome({ cards: [c('A'), c('K')], bet: 10, done: true, split: false }, [c('A'), c('Q')])).toBe('empate');
  });

  it('a 21 after a split is not a blackjack', () => {
    expect(outcome({ cards: [c('A'), c('K')], bet: 10, done: true, split: true }, [c('10'), c('9')])).toBe('gana');
  });

  it('dealer draws to 17 and stands on soft 17', () => {
    const t = table(['10', '8'], ['6', 'A'], ['5']);
    stand(t);
    expect(t.phase).toBe('fin');
    expect(t.dealer).toHaveLength(2); // soft 17 stands
    const u = table(['10', '8'], ['10', '6'], ['5']);
    stand(u);
    expect(handValue(u.dealer).total).toBe(21);
  });

  it('busting ends the hand and the dealer does not draw', () => {
    const t = table(['10', '6'], ['10', '6'], ['K']);
    hit(t);
    expect(t.phase).toBe('fin');
    expect(t.dealer).toHaveLength(2);
    expect(outcome(t.hands[0], t.dealer)).toBe('pierde');
  });

  it('double takes exactly one card and doubles the bet', () => {
    const t = table(['5', '6'], ['10', '7'], ['9']);
    expect(canDouble(t)).toBe(true);
    double(t);
    expect(t.hands[0].cards).toHaveLength(3);
    expect(t.hands[0].bet).toBe(20);
    expect(returned(t.hands[0], t.dealer)).toBe(40);
  });

  it('split makes two hands, one split only', () => {
    const t = table(['8', '8'], ['10', '7'], ['3', '2']);
    expect(canSplit(t)).toBe(true);
    split(t);
    expect(t.hands).toHaveLength(2);
    expect(t.hands.map((h) => h.cards.length)).toEqual([2, 2]);
    expect(canSplit(t)).toBe(false);
  });

  it('deals two cards each and resolves naturals at once', () => {
    const t = deal(newShoe(seeded(9)), 10, seeded(9));
    expect(t.hands[0].cards).toHaveLength(2);
    expect(t.dealer).toHaveLength(2);
  });
});

describe('caballos', () => {
  it('odds carry the house margin', () => {
    const { horses, chances } = newRace(seeded(4));
    const ev = horses.reduce((s, h, i) => s + chances[i] * h.odds, 0) / horses.length;
    expect(horses).toHaveLength(6);
    for (let i = 0; i < horses.length; i++) expect(chances[i] * horses[i].odds).toBeLessThan(1.02);
    expect(ev).toBeLessThan(1);
    expect(MARGIN).toBeLessThan(1);
  });

  it('winners follow the chances', () => {
    const r = seeded(5);
    const counts = [0, 0];
    for (let i = 0; i < 20000; i++) counts[pickWinner([0.8, 0.2], r)]++;
    expect(counts[0] / 20000).toBeCloseTo(0.8, 1);
  });

  it('the decided winner crosses the line first', () => {
    const curves = raceCurves(6, 3, seeded(6));
    expect(curves[3](1)).toBe(1);
    for (let i = 0; i < 6; i++) if (i !== 3) expect(curves[i](1)).toBeLessThan(1);
  });
});

describe('tragaperras', () => {
  it('every machine returns 93–97 % in the long run', () => {
    for (const m of MACHINES) {
      expect(rtp(m)).toBeGreaterThan(0.93);
      expect(rtp(m)).toBeLessThan(0.97);
    }
  });

  it('simulation agrees with the exact RTP', () => {
    const m = MACHINES.find((x) => x.id === 'diamantes')!;
    const r = seeded(7);
    let paid = 0;
    const n = 60000;
    for (let i = 0; i < n; i++) paid += spinMachine(m, 1, r).total;
    expect(paid / (n * m.lines.length)).toBeCloseTo(rtp(m), 1);
  });

  it('pays lines left to right', () => {
    const neon = MACHINES.find((x) => x.id === 'neon')!;
    const grid = Array.from({ length: 5 }, () => ['bolo', 'corona', 'dado']);
    grid[4][1] = 'rayo'; // middle line: 4 crowns
    const res = evaluate(neon, grid, 2);
    const middle = res.wins.find((w) => w.line === 0)!;
    expect(middle).toMatchObject({ symbol: 'corona', count: 4, amount: 1200 });
  });

  it('a single cherry pays on the classic machine', () => {
    const f = MACHINES.find((x) => x.id === 'frutas')!;
    expect(evaluate(f, [['cereza'], ['limon'], ['uva']], 5).total).toBe(5);
    expect(evaluate(f, [['limon'], ['cereza'], ['cereza']], 5).total).toBe(0);
  });
});
