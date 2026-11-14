/**
 * Foosball table physics (pure, deterministic, no randomness). Top view: x runs along the
 * table, z across it. Team 0 defends the goal at -x and attacks +x; team 1 the other way.
 *
 * Every rod slides along z and turns about its own axis, with speed and acceleration limits.
 * A figure's foot hangs FOOT below the rod: turning the rod swings the foot along x and lifts
 * it (past ~45° the ball rolls underneath). Contacts are resolved against the foot's real
 * velocity (rod spin × lever arm, plus the rod's slide), so a fast flick shoots hard and a
 * slow touch passes or stops the ball.
 */

/** Field 1.36 × 0.78 m (pro tables are about 1.20 × 0.70; this one is a little bigger to read well on screen). */
export const L = 1.36;
export const W = 0.78;
export const GOAL = 0.22;
export const BALL_R = 0.0175;
export const GOALS_TO_WIN = 5;
/** Distance between rods (as on real tables: the feet of neighbouring rods cover the whole field). */
export const ROD_GAP = 0.15;
/** Rod axis height over the field and distance from the axis to the bottom of the foot. */
export const ROD_H = 0.088;
export const FOOT = 0.082;
const FOOT_X = 0.02; // half length of a foot (toe to heel) along x
const FOOT_Z = 0.015; // half width across
const STEP = 1 / 960;
const RESTITUTION_WALL = 0.7;
const RESTITUTION_FOOT = 0.5;
const MAX_BALL = 6.5;
/** Rod limits: slide speed / acceleration and spin speed / acceleration. */
const SLIDE_ACC = 30;
const SPIN_MAX = 34;
const SPIN_ACC = 900;

/** From the team 0 goal: goalie, defence, rival attack, midfield, rival midfield, attack, rival defence, rival goalie. */
const LAYOUT: Array<[team: 0 | 1, n: number, gap: number]> = [
  [0, 1, 0], [0, 2, 0.25], [1, 3, 0.21], [0, 5, 0.125], [1, 5, 0.125], [0, 3, 0.21], [1, 2, 0.25], [1, 1, 0],
];
export const ROD_NAMES = ['Portero', 'Defensa', 'Delanteros', 'Medios', 'Medios', 'Delanteros', 'Defensa', 'Portero'];

export interface Rod {
  x: number;
  team: 0 | 1;
  /** z of each figure with the rod centred. */
  base: number[];
  /** How far it slides each way. */
  range: number;
  slide: number;
  vel: number;
  /** Rotation (rad): 0 = feet down; positive swings the feet towards +x. */
  angle: number;
  spin: number;
  /** What its owner asks for: slide position, angle, and the most speed allowed to get there. */
  wantSlide: number;
  wantAngle: number;
  maxSlide: number;
  maxSpin: number;
}

export const dir = (team: 0 | 1) => (team ? -1 : 1);
export const footX = (r: Rod) => r.x + Math.sin(r.angle) * FOOT * 0.85;
/** Height of the bottom of the feet over the field. */
export const footH = (r: Rod) => ROD_H - Math.cos(r.angle) * FOOT;
/** The feet are low enough to touch the ball. */
export const touches = (r: Rod) => Math.cos(r.angle) > 0 && footH(r) < BALL_R * 1.8;
/** How far in front of (or behind) its rod a foot can still reach the ball. */
export const REACH = Math.sin(Math.acos((ROD_H - BALL_R * 1.8) / FOOT)) * FOOT * 0.85 + FOOT_X + BALL_R;

export class Table {
  rods: Rod[];
  ball = { x: 0, z: 0, vx: 0, vz: 0 };
  score: [number, number] = [0, 0];
  /** Set on the step a goal goes in (cleared by `serve`). */
  goal: 0 | 1 | null = null;
  /** Seconds the ball has been dead (too slow and out of reach); 3 s → served again. */
  dead = 0;
  /** Contacts in the last step: for sounds (strength in m/s). */
  hits: { kind: 'foot' | 'wall'; speed: number }[] = [];
  /** The ball waits (after a goal, before the serve) while the rods keep moving. */
  frozen = false;
  private serveSide = 1;

  constructor() {
    this.rods = LAYOUT.map(([team, n, gap], i) => ({
      x: (i - 3.5) * ROD_GAP,
      team,
      base: Array.from({ length: n }, (_, k) => (k - (n - 1) / 2) * gap),
      range: n === 1 ? GOAL / 2 + 0.03 : (W - (n - 1) * gap) / 2 - 0.035,
      slide: 0,
      vel: 0,
      angle: 0,
      spin: 0,
      wantSlide: 0,
      wantAngle: 0,
      maxSlide: 1.5,
      maxSpin: SPIN_MAX,
    }));
  }

  /** The ball comes in from the side hole at midfield, alternating sides. */
  serve() {
    this.serveSide = -this.serveSide;
    // Served with a slight drift towards one midfield, alternating, so both get the ball.
    this.ball = { x: 0, z: this.serveSide * (W / 2 - 0.03), vx: this.serveSide * 0.06, vz: -this.serveSide * 0.55 };
    this.goal = null;
    this.dead = 0;
  }

  /** Advances the table by dt seconds in fixed sub-steps. */
  step(dt: number) {
    this.hits = [];
    let t = 0;
    while (t < dt - 1e-9) {
      const h = Math.min(STEP, dt - t);
      this.sub(h);
      t += h;
    }
  }

  private moveRods(dt: number) {
    for (const r of this.rods) {
      // Slide: accelerate towards the wanted spot, never past the speed limit.
      const target = Math.min(Math.max(r.wantSlide, -r.range), r.range);
      const d = target - r.slide;
      const want = Math.sign(d) * Math.min(r.maxSlide, Math.sqrt(2 * SLIDE_ACC * Math.abs(d)));
      r.vel += Math.min(Math.max(want - r.vel, -SLIDE_ACC * dt), SLIDE_ACC * dt);
      r.slide += r.vel * dt;
      if (Math.abs(r.slide) > r.range) {
        r.slide = Math.sign(r.slide) * r.range;
        r.vel = 0;
      }
      // Spin, the same way.
      const a = Math.min(Math.max(r.wantAngle, -3), 3) - r.angle;
      const cap = Math.min(r.maxSpin, SPIN_MAX);
      const ws = Math.sign(a) * Math.min(cap, Math.sqrt(2 * SPIN_ACC * Math.abs(a)));
      r.spin += Math.min(Math.max(ws - r.spin, -SPIN_ACC * dt), SPIN_ACC * dt);
      r.angle += r.spin * dt;
    }
  }

  private sub(dt: number) {
    this.moveRods(dt);
    const b = this.ball;
    if (this.goal !== null || this.frozen) return;
    // Rolling resistance and the slight slopes along the walls (real tables push the ball off the edges).
    const sp = Math.hypot(b.vx, b.vz);
    if (sp > 0) {
      const k = Math.max(0, 1 - (0.3 + 0.12 / Math.max(sp, 0.05)) * dt);
      b.vx *= k;
      b.vz *= k;
    }
    const edge = 0.06;
    if (W / 2 - Math.abs(b.z) < edge) b.vz -= Math.sign(b.z) * 1.2 * dt;
    if (L / 2 - Math.abs(b.x) < edge && Math.abs(b.z) > GOAL / 2) b.vx -= Math.sign(b.x) * 1.2 * dt;
    b.x += b.vx * dt;
    b.z += b.vz * dt;

    // Side walls.
    if (Math.abs(b.z) > W / 2 - BALL_R) {
      b.z = Math.sign(b.z) * (W / 2 - BALL_R);
      if (b.vz * Math.sign(b.z) > 0) {
        this.hits.push({ kind: 'wall', speed: Math.abs(b.vz) });
        b.vz = -b.vz * RESTITUTION_WALL;
      }
    }
    // End walls, goal posts and the goal mouth.
    const inMouth = Math.abs(b.z) < GOAL / 2 - BALL_R * 0.3;
    if (Math.abs(b.x) > L / 2 - BALL_R) {
      if (inMouth || Math.abs(b.x) > L / 2) {
        // Inside the mouth: the ball goes in once it is past the line.
        if (Math.abs(b.x) > L / 2 + BALL_R * 1.2) {
          this.goal = b.x > 0 ? 0 : 1;
          this.score[this.goal]++;
          return;
        }
        if (Math.abs(b.z) > GOAL / 2 - BALL_R) {
          b.z = Math.sign(b.z) * (GOAL / 2 - BALL_R);
          b.vz = -b.vz * 0.5;
        }
      } else {
        b.x = Math.sign(b.x) * (L / 2 - BALL_R);
        if (b.vx * Math.sign(b.x) > 0) {
          this.hits.push({ kind: 'wall', speed: Math.abs(b.vx) });
          b.vx = -b.vx * RESTITUTION_WALL;
        }
      }
    }

    // Feet.
    for (const r of this.rods) {
      if (!touches(r)) continue;
      const fx = footX(r);
      if (Math.abs(b.x - fx) > FOOT_X + BALL_R) continue;
      // Foot velocity: the swing (spin × lever arm, along x) and the rod's slide (along z).
      const vfx = r.spin * FOOT * 0.85 * Math.cos(r.angle);
      const vfz = r.vel;
      for (const z0 of r.base) {
        const fz = z0 + r.slide;
        const dx = b.x - fx;
        const dz = b.z - fz;
        const cx = Math.min(Math.max(dx, -FOOT_X), FOOT_X);
        const cz = Math.min(Math.max(dz, -FOOT_Z), FOOT_Z);
        let nx = dx - cx;
        let nz = dz - cz;
        let dist = Math.hypot(nx, nz);
        if (dist >= BALL_R) continue;
        if (dist < 1e-6) {
          // Centre inside the foot: push out along x, to the side the foot is not moving to.
          nx = Math.abs(vfx) > 0.01 ? Math.sign(vfx) : Math.sign(dx) || dir(r.team);
          nz = 0;
          dist = 0;
        } else {
          nx /= dist;
          nz /= dist;
        }
        b.x += nx * (BALL_R - dist);
        b.z += nz * (BALL_R - dist);
        const rvx = b.vx - vfx;
        const rvz = b.vz - vfz;
        const vn = rvx * nx + rvz * nz;
        if (vn < 0) {
          // Bounce off the moving foot, keeping a little of the sliding (tangential) motion.
          const tx = rvx - vn * nx;
          const tz = rvz - vn * nz;
          b.vx = vfx + tx * 0.85 - RESTITUTION_FOOT * vn * nx;
          b.vz = vfz + tz * 0.85 - RESTITUTION_FOOT * vn * nz;
          this.hits.push({ kind: 'foot', speed: -vn });
        }
        break;
      }
    }
    const s = Math.hypot(b.vx, b.vz);
    if (s > MAX_BALL) {
      b.vx *= MAX_BALL / s;
      b.vz *= MAX_BALL / s;
    }
    // A ball that stays where no foot can reach it (or stops dead) is out of play: the referee serves again.
    const reachable = this.rods.some((r) => Math.abs(b.x - r.x) < REACH - 0.004);
    if ((s < 0.6 && !reachable) || s < 0.01) {
      this.dead += dt;
      if (this.dead > 3) this.serve();
    } else this.dead = 0;
  }
}

// ------------------------------------------------------------------ AI
export interface AiLevel {
  /** Reaction delay (s): it only sees where the ball was this long ago. */
  react: number;
  /** Rod slide speed (m/s). */
  speed: number;
  /** Aim error (m) and shot spin (rad/s). */
  err: number;
  shot: number;
  /** Uses the ball's seen motion to place the blockers where it will cross (normal and hard). */
  project: boolean;
}
export const AI_LEVELS: AiLevel[] = [
  { react: 0.22, speed: 0.6, err: 0.022, shot: 14, project: false },
  { react: 0.12, speed: 1.0, err: 0.011, shot: 22, project: true },
  { react: 0.06, speed: 1.5, err: 0.005, shot: 30, project: true },
];

export interface Seen {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/** Per-rod memory of a team's controller (shot phases). */
export interface RodMind {
  phase: 'idle' | 'windup' | 'strike';
  t: number;
  /** Side offset picked for this shot (aim). */
  aim: number;
}
export const newMinds = () => Array.from({ length: 8 }, (): RodMind => ({ phase: 'idle', t: 0, aim: 0 }));

/** Where across the table the seen ball will cross rod x (if it is heading there), bouncing off the side walls. */
export function crossing(seen: Seen, x: number) {
  if (Math.abs(seen.vx) < 0.05 || (x - seen.x) / seen.vx < 0) return seen.z;
  let z = seen.z + (seen.vz * (x - seen.x)) / seen.vx;
  const lim = W / 2 - BALL_R;
  // Fold the straight line back inside the walls.
  for (let i = 0; i < 4 && Math.abs(z) > lim; i++) z = Math.sign(z) * 2 * lim - z;
  return z;
}

/** The figure of rod `r` closest to `z` and the slide that puts it there. */
export function lineUp(r: Rod, z: number) {
  let best = r.base[0];
  for (const z0 of r.base) if (Math.abs(z - z0 - r.slide) < Math.abs(z - best - r.slide)) best = z0;
  return z - best;
}

/**
 * Drives one team's rods from what it has *seen* (delayed ball position and speed, never the
 * future): blockers line up where the ball will cross, the rod with the ball just in front
 * winds up and shoots, rods the team's own shot must pass are lifted. `only` limits it to
 * some rods (the player's assisted rods do not shoot: `shoot = false`).
 */
export function teamControl(t: Table, team: 0 | 1, lv: AiLevel, minds: RodMind[], seen: Seen, dt: number, only?: (i: number) => boolean, shoot = true) {
  const d = dir(team);
  const forward = seen.vx * d > 0.25;
  t.rods.forEach((r, i) => {
    if (r.team !== team || (only && !only(i))) return;
    const m = minds[i];
    m.t += dt;
    r.maxSlide = lv.speed;
    const ahead = (seen.x - r.x) * d;
    if (m.phase === 'windup') {
      // Line up behind the ball, foot drawn back.
      r.wantSlide = lineUp(r, seen.z + m.aim);
      r.wantAngle = -0.7 * d;
      r.maxSpin = 12;
      if (m.t > 0.12 && Math.abs(r.angle + 0.7 * d) < 0.15) {
        m.phase = 'strike';
        m.t = 0;
      }
      if (ahead < -0.03 || ahead > REACH + 0.01) m.phase = 'idle';
      return;
    }
    if (m.phase === 'strike') {
      r.wantAngle = 1.3 * d;
      r.maxSpin = lv.shot;
      if (m.t > 0.18) {
        m.phase = 'idle';
        m.t = 0;
      }
      return;
    }
    r.maxSpin = 16;
    if (shoot && ahead > -0.01 && ahead < REACH - 0.008 && Math.hypot(seen.vx, seen.vz) < 1.2) {
      // The ball is just in front: aim (a little to one side sends it at an angle) and wind up.
      m.phase = 'windup';
      m.t = 0;
      const toGoal = -seen.z * 0.08; // nudge the contact so the shot heads for the middle
      m.aim = toGoal + (Math.sin(t.score[0] * 3.1 + t.score[1] * 1.7 + r.x * 13) * lv.err);
      return;
    }
    if (ahead < -0.04 && forward) {
      // Our own shot is coming from behind: lift the feet so it passes.
      r.wantAngle = -1.5 * d;
      r.wantSlide = r.slide;
      return;
    }
    // Block: put a figure where the ball will cross this rod (or where it is now).
    const z = lv.project ? crossing(seen, r.x) : seen.z;
    r.wantSlide = lineUp(r, z + Math.sin(r.x * 37) * lv.err);
    r.wantAngle = 0;
  });
}
