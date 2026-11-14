import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { audio } from '../../audio/AudioEngine';
import { QUALITY } from '../../config/settings';
import { useGameStore } from '../bowling/store/useGameStore';
import { buildLounge } from '../../world3d/lounge';
import { darkWood, foosballPitch } from '../../world3d/textures';
import { useWorldStore } from '../../world/worldStore';
import { AI_LEVELS, BALL_R, FOOT, GOAL, L, newMinds, REACH, ROD_H, Table, teamControl, W, type AiLevel, type Seen } from './physics';
import { MY_ROD_NAMES, MY_RODS, useFoosStore, type FoosCam } from './store';

const FIELD_Y = 0.8;
const ROD_Y = FIELD_Y + ROD_H;
/** Your idle rods, when "asistencia" is on: they block like a steady defender and never shoot. */
const ASSIST: AiLevel = { react: 0.2, speed: 0.45, err: 0.02, shot: 0, project: false };

const std = (color: THREE.ColorRepresentation, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

/**
 * A foosball figure hanging from its rod (origin on the rod axis): head and hair, shirt in the
 * team colour, white shorts, the fused legs real foosmen have, and the foot that hits the ball.
 * Faces scene -z (the red team's attack); the blue team is turned round.
 */
function figure(shirt: THREE.Material, shorts: THREE.Material, skin: THREE.Material, hair: THREE.Material, boot: THREE.Material) {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, y: number, x = 0, z = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    g.add(o);
    return o;
  };
  add(new THREE.SphereGeometry(0.0135, 16, 12), skin, 0.03);
  const cap = add(new THREE.SphereGeometry(0.0142, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), hair, 0.031);
  cap.rotation.x = 0.2;
  add(new THREE.CylinderGeometry(0.005, 0.006, 0.008, 8), skin, 0.015);
  add(new THREE.CapsuleGeometry(0.0125, 0.024, 4, 12), shirt, -0.003).scale.set(1.15, 1, 0.8);
  for (const s of [-1, 1]) add(new THREE.CapsuleGeometry(0.0045, 0.022, 4, 8), shirt, 0.0, s * 0.018).rotation.z = s * 0.15;
  add(new THREE.BoxGeometry(0.028, 0.016, 0.019), shorts, -0.03);
  add(new THREE.BoxGeometry(0.024, 0.036, 0.014), skin, -0.054);
  add(new THREE.BoxGeometry(0.025, 0.008, 0.016), shorts, -0.047); // socks band
  const foot = add(new THREE.BoxGeometry(0.026, 0.012, 0.04), boot, -FOOT + 0.006);
  foot.position.z = -0.004;
  return g;
}

/**
 * Foosball against the AI on a bigger, professional-proportioned table. You have the red team
 * (camera behind your goal) and control one rod at a time, picked automatically or by hand:
 * slide it and turn it yourself (a fast swing shoots hard, a slow one passes or stops the
 * ball). Physics x maps to scene -z, z to scene x.
 */
export class Foosball {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.05, 30);
  table = new Table();
  private rods: THREE.Group[] = [];
  private handles: THREE.MeshStandardMaterial[] = [];
  private ball!: THREE.Mesh;
  private aiMinds = newMinds();
  private myMinds = newMinds();
  private keys = new Set<string>();
  /** Seconds W/S have been held (the spin speeds up the longer you hold). */
  private spinHeld = 0;
  /** Power shot / lift in progress on the active rod. */
  private shotT = 0;
  private lift = false;
  private pause = 0;
  private history: Array<Seen & { at: number }> = [];
  private time = 0;
  /** Match clock (s), without pauses and goal breaks. */
  private clock = 0;
  private bannerN = 0;
  private autoT = 0;
  private drag: { id: number; x: number; y: number } | null = null;
  private raf = 0;
  private last = performance.now();

  constructor(private host: HTMLElement) {
    const q = QUALITY[useGameStore.getState().settings.quality];
    this.renderer = new THREE.WebGLRenderer({ antialias: q.antialias, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = q.shadows;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x1a120c);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    pmrem.dispose();
    this.build();

    const el = this.renderer.domElement;
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', this.onLock);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKey);
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('resize', this.resize);
    this.resize();
    this.loop();
  }

  // ------------------------------------------------------------------ scene
  private build() {
    this.scene.add(buildLounge({ w: 7, d: 7, back: -4, lamps: [[0, 0]] }));
    const lamp = new THREE.PointLight(0xffe2b0, 9, 5, 1.4);
    lamp.position.set(0, 2.1, 0);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(1024, 1024);
    this.scene.add(lamp);
    const wood = new THREE.MeshStandardMaterial({ map: darkWood(), roughness: 0.45 });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      return m;
    };
    // Cabinet under the field and the field itself.
    add(new THREE.BoxGeometry(W + 0.14, 0.32, L + 0.2), wood, 0, FIELD_Y - 0.16, 0);
    const field = add(new THREE.PlaneGeometry(L, W), new THREE.MeshStandardMaterial({ map: foosballPitch(), roughness: 0.85 }), 0, FIELD_Y + 0.001, 0);
    field.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    // Side walls (the rods go through them), end walls around the goal mouths, goal boxes with nets.
    const side = (W - GOAL) / 2;
    const net = new THREE.MeshStandardMaterial({ color: 0xeeeeee, wireframe: true, transparent: true, opacity: 0.5 });
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.07, 0.17, L + 0.2), wood, s * (W / 2 + 0.035), FIELD_Y + 0.085, 0);
      add(new THREE.BoxGeometry(0.075, 0.012, L + 0.2), std(0xc29a52, 0.3, 0.8), s * (W / 2 + 0.035), FIELD_Y + 0.172, 0);
      for (const k of [-1, 1]) add(new THREE.BoxGeometry(side, 0.17, 0.07), wood, k * (GOAL / 2 + side / 2), FIELD_Y + 0.085, s * (L / 2 + 0.035));
      add(new THREE.BoxGeometry(GOAL, 0.1, 0.07), wood, 0, FIELD_Y + 0.12, s * (L / 2 + 0.035));
      add(new THREE.BoxGeometry(GOAL + 0.02, 0.07, 0.09), std(0x111111, 0.9), 0, FIELD_Y + 0.035, s * (L / 2 + 0.11));
      add(new THREE.BoxGeometry(GOAL - 0.01, 0.06, 0.07), net, 0, FIELD_Y + 0.035, s * (L / 2 + 0.06));
    }
    // Sloped corners (they push a stuck ball back into play).
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const ramp = add(new THREE.BoxGeometry(0.05, 0.02, 0.05), wood, sx * (W / 2 - 0.02), FIELD_Y + 0.005, sz * (L / 2 - 0.02));
        ramp.rotation.y = Math.PI / 4;
      }
    for (const lx of [-1, 1]) for (const lz of [-1, 1]) add(new THREE.BoxGeometry(0.1, FIELD_Y - 0.32, 0.1), wood, lx * (W / 2 - 0.01), (FIELD_Y - 0.32) / 2, lz * (L / 2 - 0.04));

    const chrome = std(0xd3dae6, 0.18, 0.95);
    const skin = std(0xf1c7a5, 0.6);
    const hair = std(0x3a2414, 0.8);
    const boot = std(0x161616, 0.5);
    const shorts = std(0xf3f0ea, 0.6);
    const shirts = [std(0xc4301c, 0.45), std(0x1d4fc4, 0.45)];
    const rodGeo = new THREE.CylinderGeometry(0.008, 0.008, W + 0.9, 12);
    for (const r of this.table.rods) {
      const g = new THREE.Group();
      g.position.set(0, ROD_Y, -r.x);
      const rod = new THREE.Mesh(rodGeo, chrome);
      rod.rotation.z = Math.PI / 2;
      g.add(rod);
      // Rubber grip and bumpers on the owner's side.
      const side = r.team ? -1 : 1;
      const hm = std(0x1a1a1a, 0.7);
      this.handles.push(hm);
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.017, 0.13, 16), hm);
      h.rotation.z = Math.PI / 2;
      h.position.x = side * (W / 2 + 0.4);
      g.add(h);
      for (const b of [-1, 1]) {
        const bump = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 12), std(0x222222, 0.8));
        bump.rotation.z = Math.PI / 2;
        bump.position.x = b * (W / 2 - 0.004 - 0.01);
        g.add(bump);
      }
      for (const z0 of r.base) {
        const f = figure(shirts[r.team], shorts, skin, hair, boot);
        f.position.x = z0;
        if (r.team) f.rotation.y = Math.PI;
        g.add(f);
      }
      this.scene.add(g);
      this.rods.push(g);
    }
    this.ball = add(new THREE.SphereGeometry(BALL_R, 24, 16), new THREE.MeshStandardMaterial({ color: 0xf6f1e2, roughness: 0.35 }), 0, FIELD_Y + BALL_R, 0);
    // A seam so the roll shows.
    this.ball.add(new THREE.Mesh(new THREE.TorusGeometry(BALL_R * 1.005, 0.0012, 6, 24), std(0xc4553a, 0.5)));
  }

  // ------------------------------------------------------------------ input
  private live() {
    return useWorldStore.getState().place === 'foosball' && useFoosStore.getState().screen === 'playing';
  }

  /** The physics rod you control now. */
  private activeRod() {
    return this.table.rods[MY_RODS[useFoosStore.getState().active]];
  }

  /** Slides the active rod by `m` metres (mouse, finger or keys). */
  slideBy(m: number) {
    const r = this.activeRod();
    r.wantSlide = Math.min(r.range, Math.max(-r.range, r.wantSlide + m));
  }

  /** Turns the active rod by `a` radians (forward = positive = towards the rival goal). */
  spinBy(a: number) {
    const r = this.activeRod();
    this.shotT = 0;
    r.maxSpin = 34;
    r.wantAngle = Math.min(1.6, Math.max(-1.6, r.wantAngle + a));
  }

  /** Power shot: the active rod swings through at full speed and comes back. */
  shoot() {
    if (!this.live()) return;
    const r = this.activeRod();
    r.maxSpin = 34;
    r.wantAngle = 1.35;
    this.shotT = 0.22;
  }

  /** Lift the active rod's feet (the ball passes under). */
  setLift(on: boolean) {
    this.lift = on;
    const r = this.activeRod();
    r.maxSpin = 14;
    r.wantAngle = on ? -1.55 : 0;
  }

  selectRod(i: number | null) {
    const st = useFoosStore.getState();
    const prev = this.activeRod();
    if (i === null) st.set({ auto: true });
    else st.set({ active: i, auto: false });
    if (this.activeRod() !== prev) this.relax(prev);
  }

  private relax(r: ReturnType<Foosball['activeRod']>) {
    r.maxSpin = 12;
    r.wantAngle = 0;
    this.lift = false;
    this.shotT = 0;
  }

  private onDown = (e: PointerEvent) => {
    if (!this.live()) return;
    if (e.pointerType === 'mouse') {
      if (!document.pointerLockElement) {
        (this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {});
        return;
      }
      if (e.button === 2) this.setLift(true);
      else if (e.button === 0) this.shoot();
      return;
    }
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };

  private onMove = (e: PointerEvent) => {
    if (!this.live()) return;
    const sens = useFoosStore.getState().sens;
    const k = 1 / Math.max(320, window.innerWidth);
    if (document.pointerLockElement === this.renderer.domElement) {
      this.slideBy(e.movementX * 1.1 * k * sens);
      if (e.movementY) this.spinBy(-e.movementY * 0.012 * sens);
    } else if (this.drag?.id === e.pointerId) {
      // Finger: sideways slides, up / down flicks the rod.
      this.slideBy((e.clientX - this.drag.x) * 1.6 * k * sens);
      this.spinBy(-(e.clientY - this.drag.y) * 0.02 * sens);
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
    }
  };

  private onUp = (e: PointerEvent) => {
    if (e.button === 2 && this.lift) this.setLift(false);
    if (this.drag?.id === e.pointerId) {
      this.drag = null;
      const r = this.activeRod();
      r.maxSpin = 10;
      r.wantAngle = 0;
    }
  };

  private onWheel = (e: WheelEvent) => {
    if (!this.live()) return;
    e.preventDefault();
    this.spinBy(-Math.sign(e.deltaY) * 0.35 * useFoosStore.getState().sens);
  };

  private onLock = () => {
    // ESC releases the pointer: treat it as pause.
    if (!document.pointerLockElement && this.live()) this.pauseGame();
  };

  private onKey = (e: KeyboardEvent) => {
    const st = useFoosStore.getState();
    if (useWorldStore.getState().place !== 'foosball' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
    const down = e.type === 'keydown';
    if (!down) {
      this.keys.delete(e.code);
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.setLift(false);
      return;
    }
    if (st.screen === 'paused' && (e.code === 'KeyP' || e.code === 'Escape')) return this.resume();
    if (st.screen !== 'playing') return;
    if (e.code === 'KeyP' || e.code === 'Escape') return this.pauseGame();
    if (e.code.startsWith('Digit') && e.code.length === 6) {
      const n = Number(e.code[5]);
      if (n >= 1 && n <= 4) this.selectRod(n - 1);
      if (n === 0) this.selectRod(null);
    } else if (e.code === 'Tab') this.selectRod(null);
    else if (e.code === 'KeyQ') this.selectRod(Math.max(0, st.active - 1));
    else if (e.code === 'KeyE') this.selectRod(Math.min(3, st.active + 1));
    else if (e.code === 'Space' && !e.repeat) this.shoot();
    else if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) this.setLift(true);
    else if (e.code === 'KeyC' && !e.repeat) {
      const cams: FoosCam[] = ['jugador', 'lateral', 'cenital'];
      st.setPref({ cam: cams[(cams.indexOf(st.cam) + 1) % cams.length] });
      this.resize();
    } else this.keys.add(e.code);
    if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  };

  // ------------------------------------------------------------------ match
  start() {
    const st = useFoosStore.getState();
    this.table = new Table();
    this.table.serve();
    this.aiMinds = newMinds();
    this.myMinds = newMinds();
    this.history = [];
    this.clock = 0;
    this.pause = 1.2;
    this.lift = false;
    st.set({ screen: 'playing', score: [0, 0], time: 0, auto: true, active: 2, banner: { text: '¡A jugar!', mine: true, n: ++this.bannerN } });
    audio.hockeyBuzzer('start');
  }

  pauseGame() {
    if (useFoosStore.getState().screen !== 'playing') return;
    document.exitPointerLock?.();
    this.keys.clear();
    useFoosStore.getState().set({ screen: 'paused' });
  }

  resume() {
    useFoosStore.getState().set({ screen: 'playing' });
  }

  quit() {
    document.exitPointerLock?.();
    useFoosStore.getState().set({ screen: 'menu', banner: null });
  }

  /** The ball as the AI saw it `delay` seconds ago (position and the speed it showed then). */
  private seenAgo(delay: number): Seen {
    const t = this.time - delay;
    let s = this.history[0];
    for (const h of this.history) {
      if (h.at > t) break;
      s = h;
    }
    return s ?? { ...this.table.ball };
  }

  /** Picks the rod nearest behind the ball (the one that can play it), with a short hold to avoid flicker. */
  private autoPick(dt: number) {
    const st = useFoosStore.getState();
    if (!st.auto) return;
    const b = this.table.ball;
    let best = 0;
    let bestAhead = Infinity;
    MY_RODS.forEach((ri, i) => {
      const ahead = b.x - this.table.rods[ri].x;
      if (ahead > -REACH * 0.6 && ahead < bestAhead) {
        bestAhead = ahead;
        best = i;
      }
    });
    if (best === st.active) {
      this.autoT = 0;
      return;
    }
    if ((this.autoT += dt) < 0.12) return;
    this.autoT = 0;
    const prev = this.activeRod();
    st.set({ active: best });
    this.relax(prev);
  }

  // ------------------------------------------------------------------ frame
  private resize = () => {
    const w = this.host.clientWidth || window.innerWidth;
    const h = this.host.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    const aspect = w / h;
    this.camera.aspect = aspect;
    const cam = useFoosStore.getState().cam;
    // Keep the whole table (and the handles) in view whatever the screen shape.
    const fitW = (half: number, dist: number) => (2 * Math.atan(half / dist / aspect) * 180) / Math.PI;
    if (cam === 'lateral') {
      this.camera.position.set(W / 2 + 1.05, FIELD_Y + 1.45, 0);
      this.camera.lookAt(-0.05, FIELD_Y, 0);
      this.camera.fov = Math.max(42, fitW(L / 2 + 0.25, 1.8));
    } else if (cam === 'cenital') {
      this.camera.position.set(0, FIELD_Y + 1.75, 0.02);
      this.camera.lookAt(0, FIELD_Y, 0);
      this.camera.fov = Math.max(48, fitW(W / 2 + 0.5, 1.75));
    } else {
      this.camera.position.set(0, FIELD_Y + 1.05, L / 2 + 0.9);
      this.camera.lookAt(0, FIELD_Y, -0.1);
      this.camera.fov = Math.max(48, fitW(W / 2 + 0.45, 1.45));
    }
    this.camera.updateProjectionMatrix();
  };

  /** One simulation + render step (exposed for browser testing). */
  frame(dt: number) {
    const st = useFoosStore.getState();
    const t = this.table;
    if (st.screen === 'playing') {
      this.time += dt;
      this.autoPick(dt);
      const r = this.activeRod();
      const k = this.keys;
      // Keys: slide, and turn faster the longer you hold.
      const sx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      if (sx) this.slideBy(sx * 0.9 * st.sens * dt);
      const sp = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
      if (sp) {
        this.spinHeld += dt;
        this.spinBy(sp * Math.min(20, 4 + this.spinHeld * 40) * dt);
      } else this.spinHeld = 0;
      if (this.shotT > 0 && (this.shotT -= dt) <= 0) {
        r.maxSpin = 10;
        r.wantAngle = 0;
      }
      r.maxSlide = 1.8;
      // The rival only knows what it saw, a moment ago.
      const b = t.ball;
      this.history.push({ at: this.time, x: b.x, z: b.z, vx: b.vx, vz: b.vz });
      while (this.history.length > 2 && this.history[1].at < this.time - 0.5) this.history.shift();
      teamControl(t, 1, AI_LEVELS[st.level], this.aiMinds, this.seenAgo(AI_LEVELS[st.level].react), dt);
      if (st.assist) teamControl(t, 0, ASSIST, this.myMinds, this.seenAgo(ASSIST.react), dt, (i) => i !== MY_RODS[st.active], false);
      t.frozen = this.pause > 0;
      t.step(dt);
      if (this.pause > 0) this.pause -= dt;
      else {
        this.clock += dt;
        if (Math.floor(this.clock) !== st.time) st.set({ time: Math.floor(this.clock) });
        for (const h of t.hits) {
          if (h.speed < 0.25) continue;
          audio.hockeyHit(h.kind === 'foot' ? 'mallet' : 'rail', Math.min(4, h.speed));
          break;
        }
        if (t.goal !== null) this.scored(t.goal);
      }
    }
    t.rods.forEach((r, i) => {
      this.rods[i].position.x = r.slide;
      this.rods[i].rotation.x = r.angle;
    });
    // The active rod's grip glows.
    const act = MY_RODS[st.active];
    this.handles.forEach((m, i) => {
      m.emissive.setHex(st.screen === 'playing' && i === act ? 0xe8a24a : 0x000000);
      m.emissiveIntensity = 0.7;
    });
    const b = t.ball;
    this.ball.position.set(b.z, FIELD_Y + BALL_R, -b.x);
    // Roll: turn about the axis across the motion.
    const v = Math.hypot(b.vx, b.vz);
    if (v > 1e-3 && st.screen === 'playing') this.ball.rotateOnWorldAxis(new THREE.Vector3(-b.vx / v, 0, -b.vz / v), (v * dt) / BALL_R);
    this.renderer.render(this.scene, this.camera);
  }

  private scored(team: 0 | 1) {
    const t = this.table;
    const st = useFoosStore.getState();
    const mine = team === 0;
    audio.hockeyGoal(mine);
    st.set({ score: [t.score[0], t.score[1]], banner: { text: mine ? '¡GOOOL!' : 'Gol de la IA', mine, n: ++this.bannerN } });
    if (t.score[team] >= st.goalsToWin) {
      audio.hockeyBuzzer(mine ? 'win' : 'lose');
      this.pause = 99;
      t.goal = null;
      t.ball = { x: 0, z: 0, vx: 0, vz: 0 };
      document.exitPointerLock?.();
      window.setTimeout(() => st.set({ screen: 'end', result: mine ? `¡Ganas ${t.score[0]}–${t.score[1]}!` : `Gana la IA ${t.score[1]}–${t.score[0]}`, banner: null }), 1300);
      return;
    }
    // Real rule: the team that conceded serves; here the ball comes in from the side again.
    this.pause = 1.3;
    t.serve();
  }

  /** Name of the rod you control (HUD). */
  activeName() {
    return MY_ROD_NAMES[useFoosStore.getState().active];
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (useWorldStore.getState().place === 'foosball') this.frame(dt);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKey);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    document.removeEventListener('pointerlockchange', this.onLock);
    this.renderer.dispose();
  }
}
