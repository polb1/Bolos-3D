import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { audio } from '../audio/AudioEngine';
import { BALL, HEAD_PIN_Z, LANE, PIT_Z } from '../config/constants';
import { BALL_COLORS, LB_TO_KG, QUALITY, type Settings } from '../config/settings';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { Alley } from '../scene/Alley';
import { Monitor } from '../scene/Monitor';
import { createBallMesh } from '../scene/pinMesh';
import { currentScore, turnState } from '../scoring/scoring';
import { useGameStore } from '../store/useGameStore';
import { clamp, damp } from '../utils/math';
import { createRng, gaussian } from '../utils/random';
import { Input } from './Input';
import { net } from '../net/NetClient';
import type { ResultData, RoomPlayer, ThrowData } from '../net/protocol';
import { describeRoll, nextPlayer, type PlayerGame } from './match';
import { PinRack } from './PinRack';
import { SwingTracker } from './SwingTracker';

const REST_Z = 1.8; // where the ball waits on the approach
const MAX_BACK_Z = 3.6; // furthest the ball can be pulled back
const LINE_Z = BALL.radius + 0.02; // the hand stops at the foul line
const MIN_THROW = 1.5; // m/s forward below which the ball is just put down again
const MAX_ANGLE = 0.06; // rad: wilder strokes are clamped (they would be gutter balls anyway)
const SPIN_RATE = 0.9; // wrist preset change per second while Q/E is held

type Mode = 'idle' | 'aim' | 'grab' | 'rolling' | 'settling' | 'waiting' | 'result' | 'sweep';

/**
 * Orchestrates renderer, physics, pins, ball and turn flow.
 * React only renders the UI; it talks to the game through the store and the
 * public methods below.
 */
export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.05, 80);
  private readonly physics = new PhysicsWorld();
  private readonly rng = createRng();
  private readonly alley: Alley;
  private readonly rack: PinRack;
  private readonly swing = new SwingTracker();
  private readonly monitor = new Monitor();
  private resultWait = 0;
  private lastFoul = false;
  private fanfare: (() => void) | null = null;
  /** Online: another bowler's delivery / verdict that arrived before we were ready for it. */
  private pendingThrow: ThrowData | null = null;
  private pendingResult: ResultData | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BALL.radius);
  private readonly held = new THREE.Vector3(0, BALL.radius, REST_Z);
  private grabOffset = new THREE.Vector3();
  private restX = 0;
  private aimCamX = 0;
  private readonly input: Input;
  private ball: THREE.Mesh;
  private ballColor = '';
  private mode: Mode = 'idle';
  private paused = false;
  private clock = new THREE.Clock();
  private time = 0;
  private modeTime = 0;
  private standingBefore: number[] = [];
  private gutter = false;
  private slowTime = 0;
  private restTime = 0;
  private strikeStreak: number[] = [];
  private camTarget = new THREE.Vector3(0, 0.3, -12);
  private camLook = new THREE.Vector3(0, 0.3, -12);
  private raf = 0;
  private readonly unsub: () => void;

  constructor(private readonly host: HTMLElement) {
    const s = useGameStore.getState().settings;
    const q = QUALITY[s.quality];
    this.renderer = new THREE.WebGLRenderer({ antialias: q.antialias, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x0a1020);
    this.scene.fog = new THREE.Fog(0x0a1020, 26, 60);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    pmrem.dispose();

    this.alley = new Alley(this.renderer);
    this.rack = new PinRack(this.physics);
    this.ball = createBallMesh('#b3122e', '#ff5a6e');
    this.scene.add(this.alley.group, this.rack.group, this.ball, this.monitor.group);
    this.monitor.onImpact = () => {
      audio.crash();
      this.fanfare?.();
      this.fanfare = null;
    };
    this.physics.setVariation(this.rng);
    this.rack.reset();

    this.camera.position.set(0, 1.6, 3.5);
    this.applySettings(s);
    this.unsub = useGameStore.subscribe((st, prev) => {
      if (st.settings !== prev.settings) this.applySettings(st.settings);
      if (st.muted !== prev.muted) audio.setMuted(st.muted);
      if (st.screen !== prev.screen) this.onScreen(st.screen, prev.screen);
    });
    audio.setMuted(useGameStore.getState().muted);

    this.input = new Input(this.renderer.domElement, {
      grab: (x, y, t) => this.grab(x, y, t),
      move: (x, y, t) => this.drag(x, y, t),
      release: () => this.release(),
      spin: (d) => this.nudgeSpin(d),
      camera: () => this.toggleCamera(),
      mute: () => useGameStore.getState().toggleMute(),
      pause: () => this.togglePause(),
      skip: () => this.skipClip(),
    });

    window.addEventListener('resize', this.resize);
    this.resize();
    this.loop();
  }

  // ------------------------------------------------------------------ public API (UI)
  setTouchSpin(v: number) {
    this.input.setTouchSpin(v);
  }

  startMatch() {
    this.begin();
  }

  /** Online match: same lane (seed) and bowling order on every client. */
  startOnline(seed: number, players: RoomPlayer[]) {
    useGameStore.getState().setOnline({ inMatch: true });
    this.begin(
      players.map((p) => ({ name: p.name, id: p.id, team: p.team, rolls: [] })),
      seed,
    );
  }

  /** Online: back to the room's lobby after a match (host's call). */
  toLobby() {
    this.mode = 'idle';
    this.monitor.stop();
    this.pendingThrow = null;
    this.pendingResult = null;
    this.physics.removeBall();
    audio.stopRoll();
    this.rack.reset();
    const st = useGameStore.getState();
    st.clearBanner();
    st.setCine(false);
    st.setTv(false);
    st.setScreen('lobby');
  }

  /** True when the local player is the one who has to bowl now. */
  myTurn(): boolean {
    const st = useGameStore.getState();
    if (!st.online) return true;
    return st.players[st.current]?.id === st.online.you;
  }

  private begin(players?: PlayerGame[], seed?: number) {
    const st = useGameStore.getState();
    this.monitor.stop();
    this.pendingThrow = null;
    this.pendingResult = null;
    st.newMatch(players);
    this.strikeStreak = useGameStore.getState().players.map(() => 0);
    // Every match is played on a slightly different lane (shared via the seed online).
    this.physics.setVariation(seed === undefined ? this.rng : createRng(seed));
    this.rack.reset();
    this.physics.removeBall();
    this.restX = 0;
    this.beginAim();
    st.setScreen('playing');
  }

  /** Skips the TV celebration clip. */
  skipClip() {
    if (!this.monitor.playing) return;
    this.monitor.stop();
    this.fanfare = null;
  }

  nudgeSpin(delta: number) {
    if (this.mode !== 'aim' && this.mode !== 'grab') return;
    const aim = useGameStore.getState().aim;
    useGameStore.getState().setAim({ spin: clamp(aim.spin + delta, -1, 1) });
  }

  // ------------------------------------------------------------------ drag & throw
  /** Projects a screen point onto the plane the ball rolls on. */
  private floorPoint(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray.intersectPlane(this.floor, new THREE.Vector3());
  }

  private grab(clientX: number, clientY: number, time: number): boolean {
    audio.unlock();
    if (this.monitor.playing) {
      this.skipClip();
      return false;
    }
    if (this.mode !== 'aim' || this.paused || useGameStore.getState().screen !== 'playing' || !this.myTurn()) return false;
    const p = this.floorPoint(clientX, clientY);
    if (!p || Math.hypot(p.x - this.held.x, p.z - this.held.z) > 0.5) return false;
    this.grabOffset.copy(this.held).sub(p);
    this.mode = 'grab';
    this.modeTime = 0;
    this.swing.reset();
    this.swing.add(time / 1000, this.held.x, this.held.z);
    useGameStore.getState().setPhase('grab');
    return true;
  }

  private drag(clientX: number, clientY: number, time: number) {
    if (this.mode !== 'grab') return;
    const p = this.floorPoint(clientX, clientY);
    if (!p) return;
    p.add(this.grabOffset);
    const maxX = LANE.width / 2 - BALL.radius * 0.5;
    const x = clamp(p.x, -maxX, maxX);
    if (p.z <= LINE_Z) {
      // Reaching the foul line ends the swing: the ball leaves the hand right there,
      // with the hand's real velocity (the sample is unclamped so speed isn't lost).
      this.swing.add(time / 1000, x, p.z);
      this.held.set(x, BALL.radius, LINE_Z);
      this.release();
      return;
    }
    this.held.set(x, BALL.radius, Math.min(p.z, MAX_BACK_Z));
    this.swing.add(time / 1000, this.held.x, this.held.z);
  }

  private release() {
    if (this.mode !== 'grab') return;
    const r = this.swing.release();
    if (!r || r.forward < MIN_THROW) {
      // Not a throw: the ball is put down where it is.
      this.held.z = Math.max(this.held.z, 0.3);
      this.restX = this.held.x;
      this.mode = 'aim';
      useGameStore.getState().setPhase('aim');
      return;
    }
    const st = useGameStore.getState();
    const g = this.rng;
    // The hand is never perfectly repeatable: a little release noise on top of the stroke.
    const angle = clamp(r.angle, -MAX_ANGLE, MAX_ANGLE) + gaussian(g, 0.0015);
    const speed = clamp(r.speed * (1 + gaussian(g, 0.015)), BALL.minSpeed * 0.6, BALL.maxSpeed * 1.1);
    const spin = clamp(st.aim.spin + r.curve * 1.6 + gaussian(g, 0.05), -1.2, 1.2);
    this.restX = this.held.x;
    const data: ThrowData = { x: this.held.x, z: this.held.z, angle, speed, spin, mass: st.settings.ballWeight * LB_TO_KG };
    if (st.online) net.send({ t: 'throw', data });
    this.launch(data);
  }

  /** Online: another bowler threw; replay their exact delivery here. */
  remoteThrow(data: ThrowData) {
    // A hidden tab doesn't animate: skip the replay and just wait for the verdict.
    if (document.hidden) return;
    if (this.mode === 'aim' || this.mode === 'grab') this.launch(data);
    else this.pendingThrow = data;
  }

  /** Online: the bowler's own simulation decided the delivery. */
  remoteResult(data: ResultData) {
    if (document.hidden && (this.mode === 'aim' || this.mode === 'rolling' || this.mode === 'settling' || this.mode === 'waiting')) {
      this.pendingThrow = null;
      this.applyRemoteResult(data);
      return;
    }
    this.pendingResult = data;
  }

  /** Online: someone left; their game stops and the turn moves on if it was theirs. */
  playerLeft(id: string) {
    const st = useGameStore.getState();
    const wasCurrent = st.players[st.current]?.id === id;
    st.markAway(id);
    if (!wasCurrent || this.mode === 'idle' || this.mode === 'result' || this.mode === 'sweep') return;
    this.pendingThrow = null;
    this.pendingResult = null;
    this.physics.removeBall();
    audio.stopRoll();
    this.mode = 'result';
    this.resultWait = 0;
  }

  private launch(t: ThrowData) {
    const st = useGameStore.getState();
    st.setLastThrow({ kmh: t.speed * 3.6, angleDeg: (t.angle * 180) / Math.PI, spin: t.spin });
    this.physics.resetTilt();
    this.physics.launchBall(t);
    this.mode = 'rolling';
    this.modeTime = 0;
    this.slowTime = 0;
    st.setPhase('rolling');
    st.setCine(true);
    audio.release();
  }

  toggleCamera() {
    const { settings, updateSettings } = useGameStore.getState();
    updateSettings({ camera: settings.camera === 'clasica' ? 'aerea' : 'clasica' });
  }

  togglePause() {
    const st = useGameStore.getState();
    if (st.screen === 'playing') st.setScreen('paused');
    else if (st.screen === 'paused') st.setScreen('playing');
  }

  quitToMenu() {
    if (useGameStore.getState().online) {
      net.disconnect();
      useGameStore.getState().setOnline(null);
    }
    this.mode = 'idle';
    this.monitor.stop();
    this.physics.removeBall();
    audio.stopRoll();
    this.rack.reset();
    const st = useGameStore.getState();
    st.clearBanner();
    st.setCine(false);
    st.setScreen('menu');
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.unsub();
    this.input.dispose();
    window.removeEventListener('resize', this.resize);
    this.physics.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ------------------------------------------------------------------ settings
  private applySettings(s: Settings) {
    const q = QUALITY[s.quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
    this.renderer.shadowMap.enabled = q.shadows;
    this.alley.applySettings(s, q);
    if (s.ballColor !== this.ballColor) {
      const c = BALL_COLORS[s.ballColor] ?? BALL_COLORS.rubi;
      const mat = this.ball.material as THREE.MeshPhysicalMaterial;
      const next = createBallMesh(c.base, c.swirl);
      mat.map?.dispose();
      mat.dispose();
      this.ball.material = next.material;
      this.ballColor = s.ballColor;
    }
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m) m.needsUpdate = true;
    });
    audio.setAmbience(s.crowd && this.mode !== 'idle');
  }

  private onScreen(screen: string, prev: string) {
    this.paused = screen === 'paused';
    if (screen === 'playing' && prev === 'paused') this.clock.getDelta();
    if (screen === 'paused' && this.mode === 'grab') {
      this.mode = 'aim';
      this.held.z = Math.max(this.held.z, 0.3);
      useGameStore.getState().setPhase('aim');
    }
    audio.setAmbience(useGameStore.getState().settings.crowd && (screen === 'playing' || screen === 'paused'));
  }

  // ------------------------------------------------------------------ turn flow
  private beginAim() {
    const st = useGameStore.getState();
    this.mode = 'aim';
    this.modeTime = 0;
    this.gutter = false;
    this.standingBefore = this.physics.standingPins();
    this.held.set(this.restX, BALL.radius, REST_Z);
    this.aimCamX = this.restX;
    st.setPhase('aim');
    st.setCine(false);
    if (st.players[st.current]?.away) {
      // The bowler left the room: skip straight to the next one.
      this.mode = 'result';
      this.resultWait = 0;
      return;
    }
    if (this.pendingThrow) {
      const t = this.pendingThrow;
      this.pendingThrow = null;
      this.launch(t);
    }
  }

  /** The local simulation's verdict for the delivery just bowled here. */
  private scoreRoll(foul: boolean) {
    const standingAfter = this.physics.standingPins();
    const data: ResultData = {
      pins: foul ? 0 : this.standingBefore.length - standingAfter.length,
      foul,
      gutter: this.gutter,
      standing: standingAfter.map((index) => {
        const p = this.physics.pinPose(index)!.position;
        return { index, x: p.x, z: p.z };
      }),
      wobbled: foul ? [] : this.physics.wobblers(),
    };
    if (useGameStore.getState().online) net.send({ t: 'result', data });
    this.applyRoll(data);
  }

  /** Adopts another bowler's verdict: their standing pins replace whatever our replay produced. */
  private applyRemoteResult(data: ResultData) {
    this.physics.removeBall();
    audio.stopRoll();
    const keep = new Set(data.standing.map((s) => s.index));
    this.physics.removePins(Array.from({ length: 10 }, (_, i) => i).filter((i) => !keep.has(i)));
    this.physics.restorePins(data.standing);
    this.rack.sync();
    this.gutter = data.gutter;
    this.mode = 'result';
    this.modeTime = 0;
    this.applyRoll(data);
  }

  private applyRoll(data: ResultData) {
    const st = useGameStore.getState();
    const player = st.current;
    const state = turnState(st.players[player].rolls);
    const foul = data.foul;
    const knocked = data.pins;
    const standingAfter = data.standing.map((s) => s.index);
    st.addRoll(player, { pins: knocked, foul: foul || undefined });

    const strike = !foul && state.freshRack && knocked === 10;
    this.strikeStreak[player] = strike ? (this.strikeStreak[player] ?? 0) + 1 : 0;
    const outcome = describeRoll({
      knocked,
      freshRack: state.freshRack,
      standingAfter,
      foul,
      gutter: this.gutter,
      streak: this.strikeStreak[player],
      frame: state.frame,
    });
    const wobbled = data.wobbled;
    const sub =
      wobbled.length && outcome.kind !== 'gutter'
        ? wobbled.length === 1
          ? `¡El ${wobbled[0] + 1} se tambaleó y aguantó!`
          : `¡${wobbled.map((i) => i + 1).join('-')} se tambalearon y aguantaron!`
        : outcome.sub;
    const crowd = st.settings.crowd;
    st.setCine(false);
    this.lastFoul = foul;
    if (outcome.kind === 'strike' || outcome.kind === 'spare') {
      // Like a real alley: the overhead TV plays a celebration clip.
      const kind = outcome.kind;
      this.monitor.play(kind, outcome.title, sub, this.standingBefore);
      this.fanfare = () => (kind === 'strike' ? audio.strike(crowd) : audio.spare(crowd));
      st.setTv(true);
      this.resultWait = 0.25;
    } else {
      st.showBanner({ title: outcome.title, sub, kind: outcome.kind });
      this.resultWait = 1.7;
    }
  }

  private afterRoll(foul: boolean) {
    const st = useGameStore.getState();
    st.clearBanner();
    st.setTv(false);
    this.physics.removeBall();
    const prevPlayer = st.current;
    const next = nextPlayer(st.players);
    if (next === -1) {
      this.mode = 'idle';
      st.finishMatch();
      return;
    }
    const ts = turnState(st.players[next].rolls);
    // A foul on the first ball respots the pins; a change of bowler always gets a full rack.
    const fresh = ts.freshRack || next !== prevPlayer || foul;
    this.mode = 'sweep';
    audio.sweep();
    this.rack.cycle(fresh, () => {
      st.setCurrent(next);
      this.beginAim();
    });
  }

  // ------------------------------------------------------------------ loop
  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.1);
    if (useGameStore.getState().screen === 'casino') return; // the casino covers the alley
    if (!this.paused) this.update(dt);
    this.render(dt);
  };

  private update(dt: number) {
    this.time += dt;
    this.modeTime += dt;
    const st = useGameStore.getState();

    if (this.mode === 'aim' || this.mode === 'grab') {
      this.input.poll();
      if (this.input.spinHeld) this.nudgeSpin(this.input.spinHeld * SPIN_RATE * dt);
    }

    if (this.mode === 'rolling' || this.mode === 'settling') {
      this.physics.step(dt, (e) => audio.impact(e.kind, e.force));
      const pose = this.physics.ballPose();
      const vel = this.physics.ballVelocity();
      if (pose && vel) {
        const speed = Math.hypot(vel.x, vel.z);
        const p = pose.position;
        if (p.z > HEAD_PIN_Z + 0.3 && Math.abs(p.x) > LANE.width / 2 + 0.01 && !this.gutter) {
          this.gutter = true;
          audio.gutter();
        }
        audio.updateRoll(p.y > -0.05 ? speed : 0, Math.abs(p.z - this.camera.position.z));
        if (this.mode === 'rolling') {
          this.slowTime = speed < 0.15 ? this.slowTime + dt : 0;
          if (p.z < PIT_Z - 0.2 || p.y < -0.15 || this.slowTime > 0.6 || this.modeTime > 10) {
            this.mode = 'settling';
            this.modeTime = 0;
            this.restTime = 0;
            st.setPhase('settling');
            audio.stopRoll();
          }
        }
      }
      if (this.mode === 'settling') {
        this.restTime = this.physics.pinsAtRest() ? this.restTime + dt : 0;
        if ((this.restTime > 0.5 && this.modeTime > 1.2) || this.modeTime > 5) {
          if (this.myTurn()) {
            this.mode = 'result';
            this.modeTime = 0;
            this.scoreRoll(false);
          } else {
            // Spectating: the bowler's verdict decides, not our replay.
            this.mode = 'waiting';
            this.modeTime = 0;
          }
        }
      }
    }

    if (this.pendingResult && (this.mode === 'waiting' || ((this.mode === 'rolling' || this.mode === 'settling') && this.modeTime > 8))) {
      const r = this.pendingResult;
      this.pendingResult = null;
      this.applyRemoteResult(r);
    }

    if (this.mode === 'result') {
      if (!this.monitor.playing) {
        if (st.tv) st.setTv(false);
        this.resultWait -= dt;
        if (this.resultWait <= 0) this.afterRoll(this.lastFoul);
      }
    }
    this.monitor.update(dt);
    const p = st.players[st.current];
    if (p) this.monitor.showIdle(p.name, currentScore(p.rolls), Math.min(turnState(p.rolls).frame + 1, 10));

    this.rack.update(dt);
    this.rack.sync();
  }

  private render(dt: number) {
    const st = useGameStore.getState();
    const pose = this.physics.ballPose();

    // Ball mesh: physics pose once thrown, otherwise in the bowler's hand.
    const inHand = this.mode === 'aim' || this.mode === 'grab';
    this.ball.visible = inHand || !!pose;
    if (pose && !inHand) {
      this.ball.position.set(pose.position.x, pose.position.y, pose.position.z);
      this.ball.quaternion.set(pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w);
    } else if (inHand) {
      this.ball.position.lerp(this.held, this.mode === 'grab' ? 1 : damp(10, dt));
      this.ball.rotation.set(0, 0, this.time * st.aim.spin * 2);
    }

    this.updateCamera(dt, pose?.position);
    this.renderer.render(this.scene, this.camera);
  }

  private updateCamera(dt: number, ball?: { x: number; y: number; z: number }) {
    const st = useGameStore.getState();
    const aerial = st.settings.camera === 'aerea';
    const aimX = this.aimCamX;
    const pos = new THREE.Vector3();
    const look = new THREE.Vector3();
    const deckView = () => {
      pos.set(0, aerial ? 2.6 : 0.95, HEAD_PIN_Z + (aerial ? 2.2 : 3.1));
      look.set(0, 0.15, HEAD_PIN_Z - 0.45);
    };

    if (this.monitor.playing) {
      pos.copy(this.monitor.viewPos);
      look.copy(this.monitor.viewTarget);
    } else if (this.mode === 'idle' || st.screen === 'menu' || st.screen === 'setup' || st.screen === 'loading') {
      const t = this.time * 0.12;
      pos.set(Math.sin(t) * 1.3, 1.5 + Math.sin(t * 0.7) * 0.2, 3.2);
      look.set(0, 0.3, -12);
    } else if (this.mode === 'aim' || this.mode === 'grab') {
      // Fixed while aiming so the drag maps consistently onto the lane.
      if (aerial) {
        pos.set(aimX * 0.4, 3.6, REST_Z + 3.2);
        look.set(0, 0, -8);
      } else {
        pos.set(aimX * 0.5, 1.45, REST_Z + 2.7);
        look.set(aimX * 0.2, 0, -11);
      }
    } else if (this.mode === 'rolling' && ball) {
      const z = Math.max(ball.z + (aerial ? 3.2 : 2.6), HEAD_PIN_Z + 3.1);
      pos.set(ball.x * 0.6, aerial ? 2.8 : 0.85 + Math.max(0, (z - HEAD_PIN_Z) * 0.02), z);
      look.set(ball.x * 0.4, 0.15, Math.min(ball.z - 6, HEAD_PIN_Z - 0.45));
    } else deckView();

    const k = damp(this.mode === 'rolling' || this.monitor.playing ? 5 : 3, dt);
    this.camera.position.lerp(pos, k);
    this.camTarget.copy(look);
    this.camLook.lerp(this.camTarget, k);
    this.camera.lookAt(this.camLook);
  }

  private resize = () => {
    const w = this.host.clientWidth || window.innerWidth;
    const h = this.host.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 1 ? 72 : 50;
    this.camera.updateProjectionMatrix();
  };
}
