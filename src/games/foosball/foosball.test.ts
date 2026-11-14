import { describe, expect, it } from 'vitest';
import { AI_LEVELS, BALL_R, crossing, FOOT, GOAL, L, newMinds, REACH, ROD_GAP, Table, teamControl, W, type Seen } from './physics';

const settle = (t: Table, s = 0.4) => t.step(s);

/** Ball resting just in front of rod `i` (on its attacking side), centred on its middle figure. */
function ballInFront(t: Table, i: number, gap = 0.03) {
  const r = t.rods[i];
  const d = r.team ? -1 : 1;
  t.ball = { x: r.x + d * gap, z: r.base[Math.floor(r.base.length / 2)] + r.slide, vx: 0, vz: 0 };
}

describe('foosball table', () => {
  it('has the new size, 8 rods evenly spread, and figures that never reach the walls', () => {
    const t = new Table();
    expect(L).toBeGreaterThan(1.3);
    expect(W).toBeGreaterThan(0.75);
    expect(t.rods).toHaveLength(8);
    expect(t.rods.map((r) => r.base.length)).toEqual([1, 2, 3, 5, 5, 3, 2, 1]);
    const gaps = t.rods.slice(1).map((r, i) => r.x - t.rods[i].x);
    for (const g of gaps) expect(g).toBeCloseTo(ROD_GAP);
    expect(ROD_GAP / 2).toBeLessThan(REACH); // no dead band between two rods
    for (const r of t.rods) for (const z0 of r.base) expect(Math.abs(z0) + r.range + 0.015).toBeLessThanOrEqual(W / 2);
  });

  it('rods slide within their limits and turn independently', () => {
    const t = new Table();
    t.rods[3].wantSlide = 10;
    t.rods[3].wantAngle = 1;
    settle(t);
    expect(t.rods[3].slide).toBeCloseTo(t.rods[3].range);
    expect(t.rods[3].angle).toBeCloseTo(1, 2);
    expect(t.rods[5].angle).toBe(0);
    expect(t.rods[5].slide).toBe(0);
  });

  it('a kick sends the ball forward, harder with a faster swing', () => {
    const shot = (spin: number) => {
      const t = new Table();
      const r = t.rods[3];
      t.rods.forEach((o) => (o.wantAngle = -1.5)); // others lifted: nothing else touches the ball
      r.wantAngle = -0.7;
      settle(t, 0.3); // wind up
      ballInFront(t, 3);
      r.wantAngle = 1.3;
      r.maxSpin = spin;
      t.step(0.15);
      return t.ball.vx;
    };
    const soft = shot(8);
    const hard = shot(30);
    expect(soft).toBeGreaterThan(0.3);
    expect(hard).toBeGreaterThan(1.8);
    expect(hard).toBeGreaterThan(soft * 2);
  });

  it('the ball bounces off the side walls and the end walls, and goes in through the mouth', () => {
    const t = new Table();
    t.ball = { x: 0.1, z: W / 2 - 0.05, vx: 0, vz: 1 };
    t.step(0.08);
    expect(t.ball.vz).toBeLessThan(-0.5);
    expect(Math.abs(t.ball.z)).toBeLessThanOrEqual(W / 2 - BALL_R + 1e-9);
    t.ball = { x: L / 2 - 0.05, z: GOAL / 2 + 0.06, vx: 1, vz: 0 };
    t.step(0.08);
    expect(t.goal).toBe(null);
    expect(t.ball.vx).toBeLessThan(0);
    for (const r of t.rods) r.wantAngle = -1.5; // everyone lifted so nothing is in the way
    settle(t, 0.3);
    t.ball = { x: L / 2 - 0.1, z: 0, vx: 1.5, vz: 0 };
    t.step(0.3);
    expect(t.goal).toBe(0);
    expect(t.score).toEqual([1, 0]);
  });

  it('lifted feet let the ball through; lowered feet stop it', () => {
    const t = new Table();
    const r = t.rods[5];
    t.ball = { x: r.x + 0.15, z: r.base[1], vx: -1, vz: 0 };
    t.step(0.25);
    expect(t.ball.x).toBeGreaterThan(r.x); // blocked
    const u = new Table();
    u.rods[5].wantAngle = -1.5;
    u.rods[4].wantAngle = -1.5;
    settle(u, 0.3);
    u.ball = { x: r.x + 0.15, z: r.base[1], vx: -1, vz: 0 };
    u.step(0.25);
    expect(u.ball.x).toBeLessThan(r.x); // passed under
    expect(FOOT).toBeGreaterThan(0.07);
  });

  it('the AI blocks where a seen shot will cross, without looking at the future', () => {
    const t = new Table();
    const seen: Seen = { x: 0, z: 0.1, vx: 2, vz: 0.5 };
    const z = crossing(seen, t.rods[7].x);
    expect(Math.abs(z)).toBeLessThan(W / 2);
    teamControl(t, 1, AI_LEVELS[2], newMinds(), seen, 0.016);
    settle(t, 0.5);
    expect(Math.abs(t.rods[7].slide - Math.max(-t.rods[7].range, Math.min(t.rods[7].range, z)))).toBeLessThan(0.01);
  });

  it('two AIs play a match: goals happen, the ball never leaves the table, nothing becomes NaN', () => {
    for (const lv of [0, 1, 2]) {
      const t = new Table();
      t.serve();
      const minds = [newMinds(), newMinds()];
      const hist: Array<Seen & { at: number }> = [];
      let time = 0;
      let goals = 0;
      while (time < 120) {
        const b = t.ball;
        hist.push({ at: time, x: b.x, z: b.z, vx: b.vx, vz: b.vz });
        for (const team of [0, 1] as const) {
          const level = team ? 1 : lv;
          const s = [...hist].reverse().find((h) => h.at <= time - AI_LEVELS[level].react) ?? hist[0];
          teamControl(t, team, AI_LEVELS[level], minds[team], s, 1 / 60);
        }
        t.step(1 / 60);
        time += 1 / 60;
        expect(Number.isFinite(t.ball.x + t.ball.z + t.ball.vx + t.ball.vz)).toBe(true);
        if (t.goal === null) {
          expect(Math.abs(t.ball.z)).toBeLessThanOrEqual(W / 2);
          expect(Math.abs(t.ball.x)).toBeLessThan(L / 2 + 0.05);
        } else {
          goals++;
          t.serve();
        }
        if (hist.length > 60) hist.shift();
      }
      expect(goals, `nivel ${lv}`).toBeGreaterThan(0);
    }
  });
});
