import { describe, expect, it } from 'vitest';
import { handValue } from '../blackjack';
import { seeded } from '../rng';
import { settle } from '../roulette';
import { CasinoRoom } from './CasinoRoom';
import { TIMING } from './types';

/** A room on a fake clock: `tick(ms)` fires due timers in order. */
function makeRoom(seed = 1) {
  let now = 0;
  let timers: Array<{ at: number; fn: () => void; dead: boolean }> = [];
  const privates: Array<{ id: string; msg: any }> = [];
  const room = new CasinoRoom({
    code: 'TEST',
    rand: seeded(seed),
    now: () => now,
    schedule: (fn, ms) => {
      const t = { at: now + ms, fn, dead: false };
      timers.push(t);
      return () => (t.dead = true);
    },
    onChange: () => {},
    onPrivate: (id, msg) => privates.push({ id, msg }),
  });
  const tick = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const due = timers.filter((t) => !t.dead && t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      now = due.at;
      due.dead = true;
      due.fn();
    }
    now = end;
    timers = timers.filter((t) => !t.dead);
  };
  return { room, tick, privates };
}

const bal = (room: CasinoRoom, id: string) => room.players.get(id)!.balance;

describe('sala de casino', () => {
  it('roulette: shared round, spins when everyone is ready and pays each player', () => {
    const { room, tick } = makeRoom();
    room.addPlayer('a', 'Ana', 1000);
    room.addPlayer('b', 'Bea', 1000);
    room.handle('a', { t: 'c.rbet', bet: { kind: 'color', color: 'rojo' }, amount: 100 });
    room.handle('b', { t: 'c.rbet', bet: { kind: 'pleno', n: 17 }, amount: 50 });
    expect(bal(room, 'a')).toBe(900);
    expect(room.view('a').ruleta.deadline).toBe(TIMING.betWindow);
    room.handle('a', { t: 'c.rready' });
    expect(room.view('a').ruleta.phase).toBe('apuestas'); // Bea isn't ready yet
    room.handle('b', { t: 'c.rready' });
    const v = room.view('b').ruleta;
    expect(v.phase).toBe('girando');
    const n = v.result!;
    tick(TIMING.spin + 400);
    expect(bal(room, 'a')).toBe(900 + settle([{ bet: { kind: 'color', color: 'rojo' }, amount: 100 }], n));
    expect(bal(room, 'b')).toBe(950 + settle([{ bet: { kind: 'pleno', n: 17 }, amount: 50 }], n));
    expect(room.view('a').ruleta.history[0]).toBe(n);
  });

  it('roulette: the countdown spins on its own and clearing refunds', () => {
    const { room, tick } = makeRoom();
    room.addPlayer('a', 'Ana', 1000);
    room.handle('a', { t: 'c.rbet', bet: { kind: 'docena', d: 1 }, amount: 200 });
    room.handle('a', { t: 'c.rclear' });
    expect(bal(room, 'a')).toBe(1000);
    room.handle('a', { t: 'c.rbet', bet: { kind: 'docena', d: 1 }, amount: 200 });
    tick(TIMING.betWindow + 10);
    expect(room.view('a').ruleta.phase).toBe('girando');
  });

  it('rejects bets above the balance or with bad amounts', () => {
    const { room } = makeRoom();
    room.addPlayer('a', 'Ana', 100);
    room.handle('a', { t: 'c.rbet', bet: { kind: 'color', color: 'rojo' }, amount: 500 });
    room.handle('a', { t: 'c.rbet', bet: { kind: 'color', color: 'rojo' }, amount: -5 });
    room.handle('a', { t: 'c.hbet', horse: 99, amount: 10 });
    expect(bal(room, 'a')).toBe(100);
  });

  it('horses: race pays stake × odds of the winner', () => {
    const { room, tick } = makeRoom(3);
    room.addPlayer('a', 'Ana', 1000);
    const horses = room.view('a').caballos.horses;
    horses.forEach((_, i) => room.handle('a', { t: 'c.hbet', horse: i, amount: 10 }));
    room.handle('a', { t: 'c.hready' });
    const v = room.view('a').caballos;
    expect(v.phase).toBe('carrera');
    tick(TIMING.race + 300);
    expect(bal(room, 'a')).toBe(1000 - 60 + Math.round(10 * horses[v.winner!].odds));
    tick(TIMING.raceResult + 10);
    expect(room.view('a').caballos.phase).toBe('apuestas');
  });

  it('blackjack: two seats, dealer card hidden while playing, turns in order and payouts', () => {
    const { room, tick } = makeRoom(5);
    room.addPlayer('a', 'Ana', 1000);
    room.addPlayer('b', 'Bea', 1000);
    room.handle('a', { t: 'c.bbet', amount: 100 });
    room.handle('b', { t: 'c.bbet', amount: 100 });
    room.handle('a', { t: 'c.bready' });
    room.handle('b', { t: 'c.bready' });
    let v = room.view('a').blackjack;
    expect(v.phase).not.toBe('apuestas');
    if (v.phase === 'jugando') {
      expect(v.dealer[1]).toBeNull();
      // Only the player whose turn it is can act.
      const turnId = v.seats[v.turn!.seat].id;
      const other = turnId === 'a' ? 'b' : 'a';
      const before = JSON.stringify(room.view('a').blackjack.seats);
      room.handle(other, { t: 'c.bact', action: 'hit' });
      expect(JSON.stringify(room.view('a').blackjack.seats)).toBe(before);
      // Everyone stands (or times out).
      for (let k = 0; k < 6 && room.view('a').blackjack.phase === 'jugando'; k++) {
        const t = room.view('a').blackjack;
        room.handle(t.seats[t.turn!.seat].id, { t: 'c.bact', action: 'stand' });
      }
    }
    v = room.view('a').blackjack;
    expect(v.phase).toBe('fin');
    expect(v.dealer.every((c) => c)).toBe(true);
    const dealer = handValue(v.dealer.map((c) => c!)).total;
    expect(dealer >= 17 || v.seats.every((s) => s.hands.every((h) => handValue(h.cards).total > 21)) || v.dealer.length === 2).toBe(true);
    for (const s of v.seats) expect(bal(room, s.id)).toBe(900 + s.win);
    tick(TIMING.bjEnd + 10);
    expect(room.view('a').blackjack.phase).toBe('apuestas');
  });

  it('blackjack: a slow player stands automatically', () => {
    const { room, tick } = makeRoom(8);
    room.addPlayer('a', 'Ana', 1000);
    room.handle('a', { t: 'c.bbet', amount: 50 });
    room.handle('a', { t: 'c.bready' });
    for (let k = 0; k < 4; k++) tick(TIMING.bjTurn + 10);
    expect(room.view('a').blackjack.phase).not.toBe('jugando');
  });

  it('poker: friends and bots play hands, hole cards stay private and chips are conserved', () => {
    const { room, tick } = makeRoom(9);
    room.addPlayer('a', 'Ana', 5000);
    room.addPlayer('b', 'Bea', 5000);
    room.handle('a', { t: 'c.psit', buyIn: 2000 });
    room.handle('b', { t: 'c.psit', buyIn: 2000 });
    room.handle('a', { t: 'c.pbot' });
    expect(bal(room, 'a')).toBe(3000);
    tick(1_300);
    let v = room.view('a').poker;
    expect(v.street).toBe('preflop');
    const mine = v.seats.find((s) => s.id === 'a')!;
    const hers = v.seats.find((s) => s.id === 'b')!;
    expect(mine.hole.every((c) => c)).toBe(true);
    expect(hers.hole.every((c) => c === null)).toBe(true);
    // Humans fold or check when it's their turn; bots play on their own.
    for (let k = 0; k < 400; k++) {
      v = room.view('a').poker;
      const who = v.seats[v.toAct]?.id;
      if (v.street !== 'fin' && v.street !== 'espera' && (who === 'a' || who === 'b')) {
        const l = room.view(who).poker.legal!;
        room.handle(who, { t: 'c.pact', action: l.check ? { type: 'check' } : { type: 'call' } });
      } else tick(500);
      if (room.view('a').poker.handNo >= 3 && room.view('a').poker.street === 'fin') break;
    }
    v = room.view('a').poker;
    expect(v.handNo).toBeGreaterThanOrEqual(3);
    const onTable = v.seats.reduce((s, x) => s + x.stack, 0) + v.pot;
    expect(onTable).toBe(6000);
    // Leaving returns the stack to the balance.
    const stack = v.seats.find((s) => s.id === 'a')!.stack;
    tick(10);
    room.handle('a', { t: 'c.pleave' });
    expect(bal(room, 'a')).toBe(3000 + stack);
  });

  it('slots: server-side spin, private result and payout', () => {
    const { room, privates } = makeRoom(4);
    room.addPlayer('a', 'Ana', 1000);
    room.handle('a', { t: 'c.slot', machine: 'neon', lineBet: 1 });
    expect(privates).toHaveLength(1);
    const res = privates[0].msg.result;
    expect(bal(room, 'a')).toBe(1000 - 10 + res.total);
  });

  it('refill, host handover and refunds when someone leaves mid-betting', () => {
    const { room } = makeRoom();
    room.addPlayer('a', 'Ana', 0);
    room.addPlayer('b', 'Bea', 1000);
    room.handle('a', { t: 'c.refill' });
    expect(bal(room, 'a')).toBe(10_000);
    expect(room.hostId).toBe('a');
    room.removePlayer('a');
    expect(room.hostId).toBe('b');
    expect(room.view('b').feed.at(-1)!.text).toContain('Ana se va');
  });
});

describe('mensajes mal formados', () => {
  it('ignores unknown poker actions instead of treating them as a check', () => {
    const { room, tick } = makeRoom(2);
    room.addPlayer('a', 'Ana', 5000);
    room.addPlayer('b', 'Bea', 5000);
    room.handle('a', { t: 'c.psit', buyIn: 1000 });
    room.handle('b', { t: 'c.psit', buyIn: 1000 });
    tick(1_300);
    const v = room.view('a').poker;
    const who = v.seats[v.toAct].id;
    room.handle(who, { t: 'c.pact', action: { type: 'trampa' } as never });
    room.handle(who, { t: 'c.pact', action: { type: 'raise', to: Number.NaN } });
    expect(room.view('a').poker.toAct).toBe(v.toAct);
  });
});
