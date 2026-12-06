/**
 * The casino room in 3D: carpet, panelled walls and chandeliers; a roulette wheel that spins
 * to the server's number, blackjack and poker tables where the cards are dealt from the shoe,
 * a big screen for the horse races, slot machines and a croupier at every table.
 * Everything it shows comes from the table view in `useCasinoStore`.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { QUALITY } from '../../config/settings';
import { useGameStore } from '../bowling/store/useGameStore';
import { useWorldStore } from '../../world/worldStore';
import { Avatar } from '../../world3d/Avatar';
import { canvas, tex } from '../../utils/canvas';
import { HORSE_T, ROULETTE_T, type CasinoView } from './engine';
import { horseAt, horseOdds, HORSES, SYMBOLS, WHEEL } from './rules';
import { leftNow, useCasinoStore, type Station } from './store';
import { blackjackFelt, cardTexture, carpet, nameTag, panel, pokerFelt, rouletteFelt, signTexture, wheelTexture } from './textures';

const HX = 9;
const HZ = 7;
const TOP = 0.9; // table height
const CARD = [0.11, 0.155] as const; // a little over real size so they read from the rail

const VIEWS: Record<Station, [THREE.Vector3, THREE.Vector3]> = {
  lobby: [new THREE.Vector3(0, 4.4, 8.6), new THREE.Vector3(0, 0.6, -1.5)],
  roulette: [new THREE.Vector3(-5, 2.25, 0.7), new THREE.Vector3(-5.25, 0.85, -1.6)],
  blackjack: [new THREE.Vector3(0, 2.0, -2.5), new THREE.Vector3(0, 0.85, -4.45)],
  poker: [new THREE.Vector3(5, 2.6, 0.55), new THREE.Vector3(5, 0.8, -1.7)],
  horses: [new THREE.Vector3(-4.6, 2.0, 3.5), new THREE.Vector3(-9, 2.3, 3.5)],
  slots: [new THREE.Vector3(6.7, 1.7, 2.85), new THREE.Vector3(9, 1.3, 2.85)],
};

const ROUL = new THREE.Vector3(-5, 0, -1.5);
const WHEEL_AT = new THREE.Vector3(-6.15, TOP + 0.02, -1.5);
const BJ = new THREE.Vector3(0, 0, -4.4);
const PK = new THREE.Vector3(5, 0, -1.5);
const SHOE_BJ = new THREE.Vector3(0.55, TOP + 0.05, -4.95);
const SHOE_PK = new THREE.Vector3(5, TOP + 0.05, -2.05);

/** Seat spots: blackjack round the arc, poker round the oval (the dealer sits at the back). */
const BJ_SEAT = (i: number) => {
  const a = Math.PI * (0.18 + (i / 4) * 0.64);
  return new THREE.Vector3(BJ.x + Math.cos(a) * 1.05, 0, BJ.z + Math.sin(a) * 0.95);
};
const PK_SEAT = (i: number) => {
  const a = Math.PI * 0.5 + ((i + 0.5) / 6) * Math.PI * 1.7 - Math.PI * 0.85;
  return new THREE.Vector3(PK.x + Math.cos(a) * 1.15, 0, PK.z + Math.sin(a) * 0.62 + 0.05);
};

const OUTFIT_SET = [
  { skin: '#e0ac86', shirt: '#6a2a3a', pants: '#25324f', hair: '#2b1d14' },
  { skin: '#c68a62', shirt: '#2a4a6a', pants: '#1a1a2e', hair: '#111111' },
  { skin: '#f1c7a5', shirt: '#5a6a2a', pants: '#3b2b1a', hair: '#c9772f' },
  { skin: '#8d5a3b', shirt: '#7a5a2a', pants: '#40404c', hair: '#0b0b0b' },
];
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

export class Casino {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.05, 60);
  private readonly camPos = VIEWS.lobby[0].clone();
  private readonly camLook = VIEWS.lobby[1].clone();
  private readonly wheel = new THREE.Group();
  private readonly ball: THREE.Mesh;
  private readonly croupiers: Avatar[] = [];
  private readonly guests = new Map<string, { av: Avatar; tag: THREE.Sprite; name: string }>();
  private readonly cards = new Map<string, THREE.Mesh>();
  private readonly cardGeo = new THREE.PlaneGeometry(CARD[0], CARD[1]);
  private readonly chipGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 20);
  private readonly chipMats = [0xf2efe6, 0xc0262e, 0x2860b0, 0x1f8a40, 0x151515].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45 }));
  private readonly stacks: THREE.Mesh[] = [];
  private readonly screen: { c: HTMLCanvasElement; g: CanvasRenderingContext2D; t: THREE.Texture };
  private readonly reels: { c: HTMLCanvasElement; g: CanvasRenderingContext2D; t: THREE.Texture };
  private slotSpin = { n: 0, t: 0 };
  private wheelAngle = 0;
  private screenT = 0;
  private time = 0;
  private raf = 0;
  private last = performance.now();

  constructor(private host: HTMLElement) {
    const q = QUALITY[useGameStore.getState().settings.quality];
    this.renderer = new THREE.WebGLRenderer({ antialias: q.antialias, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x120a06);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.3;
    pmrem.dispose();

    this.buildRoom();
    this.buildRoulette();
    this.buildTable(BJ, 'bj');
    this.buildTable(PK, 'pk');
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.011, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.15, metalness: 0.1 }));
    this.scene.add(this.ball);

    const [sc, sg] = canvas(1024, 576);
    this.screen = { c: sc, g: sg, t: tex(sc) };
    const [rc, rg] = canvas(384, 160);
    this.reels = { c: rc, g: rg, t: tex(rc) };
    this.buildScreen();
    this.buildSlots();

    // Croupiers in waistcoats behind roulette, blackjack and poker, and the bookmaker.
    const dealer = { skin: '#e3b08c', shirt: '#151515', pants: '#101010', hair: '#2a1a10' };
    for (const [p, ry] of [[new THREE.Vector3(-5.1, 0, -2.45), 0], [new THREE.Vector3(0, 0, -5.4), 0], [new THREE.Vector3(5, 0, -2.4), 0], [new THREE.Vector3(-8.35, 0, 2.0), Math.PI / 2]] as const) {
      const av = new Avatar({ ...dealer, skin: ['#e3b08c', '#c68a62', '#f1c7a5', '#8d5a3b'][this.croupiers.length] });
      av.root.position.copy(p);
      av.root.rotation.y = ry;
      this.scene.add(av.root);
      this.croupiers.push(av);
    }

    window.addEventListener('resize', this.resize);
    this.resize();
    this.loop();
  }

  // ------------------------------------------------------------------ building
  private buildRoom() {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(HX * 2, HZ * 2), new THREE.MeshStandardMaterial({ map: carpet(), roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(HX * 2, HZ * 2), new THREE.MeshStandardMaterial({ color: 0x1c100a, roughness: 0.9 }));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = 4.2;
    this.scene.add(ceil);
    const wallMat = new THREE.MeshStandardMaterial({ map: panel(), roughness: 0.7 });
    for (const [x, z, ry, w] of [[0, -HZ, 0, HX * 2], [0, HZ, Math.PI, HX * 2], [-HX, 0, Math.PI / 2, HZ * 2], [HX, 0, -Math.PI / 2, HZ * 2]] as const) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 4.2), wallMat);
      m.position.set(x, 2.1, z);
      m.rotation.y = ry;
      this.scene.add(m);
    }
    this.scene.add(new THREE.HemisphereLight(0xffe0c0, 0x2a1008, 0.5));
    // Chandeliers: warm pools of light over each table.
    for (const [x, z] of [[-5, -1.5], [0, -4.2], [5, -1.5], [-6, 3.5], [6, 3.5], [0, 2]]) {
      const l = new THREE.PointLight(0xffd29a, 9, 9, 1.6);
      l.position.set(x, 3.3, z);
      this.scene.add(l);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), new THREE.MeshStandardMaterial({ color: 0xfff0d0, emissive: 0xffd9a0, emissiveIntensity: 1.6 }));
      bulb.position.set(x, 3.55, z);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.025, 8, 32), new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.9, roughness: 0.3 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, 3.45, z);
      this.scene.add(bulb, ring);
    }
    const sign = (text: string, x: number, y: number, z: number, ry: number, w = 1.8) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), new THREE.MeshStandardMaterial({ map: signTexture(text), roughness: 0.5, emissive: 0x3a2008, emissiveIntensity: 0.4 }));
      m.position.set(x, y, z);
      m.rotation.y = ry;
      this.scene.add(m);
    };
    sign('CASINO', 0, 3.4, HZ - 0.02, Math.PI, 3);
    sign('RULETA', -5, 3.1, -HZ + 0.02, 0);
    sign('BLACKJACK', 0, 3.1, -HZ + 0.02, 0);
    sign('PÓKER', 5, 3.1, -HZ + 0.02, 0);
    sign('TRAGAPERRAS', HX - 0.02, 3.1, 3.5, -Math.PI / 2);
  }

  private tableMat(map: THREE.Texture) {
    return [new THREE.MeshStandardMaterial({ color: 0x3a1e10, roughness: 0.5 }), new THREE.MeshStandardMaterial({ map, roughness: 0.95 }), new THREE.MeshStandardMaterial({ color: 0x3a1e10 })];
  }

  private buildRoulette() {
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.08, 1.35), [...Array(2).fill(new THREE.MeshStandardMaterial({ color: 0x3a1e10, roughness: 0.5 })), new THREE.MeshStandardMaterial({ map: rouletteFelt(), roughness: 0.95 }), ...Array(3).fill(new THREE.MeshStandardMaterial({ color: 0x3a1e10, roughness: 0.5 }))]);
    top.position.set(ROUL.x + 0.25, TOP - 0.04, ROUL.z);
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.7, TOP - 0.08, 1.1), new THREE.MeshStandardMaterial({ color: 0x24130a, roughness: 0.7 }));
    base.position.set(ROUL.x + 0.25, (TOP - 0.08) / 2, ROUL.z);
    this.scene.add(top, base);
    // Wheel: wooden bowl, spinning numbered disc, golden turret.
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.44, 0.1, 48, 1, true), new THREE.MeshStandardMaterial({ color: 0x4a2412, roughness: 0.35, side: THREE.DoubleSide }));
    bowl.position.copy(WHEEL_AT).add(new THREE.Vector3(0, 0.03, 0));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.42, 64), new THREE.MeshStandardMaterial({ map: wheelTexture(), roughness: 0.35, metalness: 0.15 }));
    disc.rotation.x = -Math.PI / 2;
    const turret = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.1, 16), new THREE.MeshStandardMaterial({ color: 0xd9b45a, metalness: 0.9, roughness: 0.25 }));
    turret.position.y = 0.05;
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.2), turret.material);
      arm.rotation.z = Math.PI / 2;
      arm.rotation.y = (i * Math.PI) / 4;
      arm.position.y = 0.07;
      this.wheel.add(arm);
    }
    this.wheel.add(disc, turret);
    this.wheel.position.copy(WHEEL_AT).add(new THREE.Vector3(0, 0.035, 0));
    this.scene.add(bowl, this.wheel);
  }

  private buildTable(at: THREE.Vector3, kind: 'bj' | 'pk') {
    const geo = kind === 'bj' ? new THREE.CylinderGeometry(1.25, 1.25, 0.08, 48, 1, false, -Math.PI / 2, Math.PI) : new THREE.CylinderGeometry(1, 1, 0.08, 64);
    const map = kind === 'bj' ? blackjackFelt() : pokerFelt();
    // Cylinder caps map u along z: turn the print so it reads from the players' side.
    map.center.set(0.5, 0.5);
    map.rotation = -Math.PI / 2;
    const top = new THREE.Mesh(geo, this.tableMat(map));
    top.position.set(at.x, TOP - 0.04, at.z - (kind === 'bj' ? 0.45 : 0));
    if (kind === 'pk') top.scale.set(1.45, 1, 0.8);
    if (kind === 'bj') top.rotation.y = 0;
    const rail = new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 10, 64, kind === 'bj' ? Math.PI : Math.PI * 2), new THREE.MeshStandardMaterial({ color: 0x2a140a, roughness: 0.4 }));
    rail.rotation.x = -Math.PI / 2;
    if (kind === 'bj') rail.scale.set(1.25, 1.25, 1), rail.rotation.z = 0;
    else rail.scale.set(1.45, 0.8, 1);
    rail.position.set(at.x, TOP, at.z - (kind === 'bj' ? 0.45 : 0));
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, TOP - 0.08, 20), new THREE.MeshStandardMaterial({ color: 0x24130a }));
    base.position.set(at.x, (TOP - 0.08) / 2, at.z - (kind === 'bj' ? 0.2 : 0));
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.2), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.4 }));
    shoe.position.copy(kind === 'bj' ? SHOE_BJ : SHOE_PK);
    this.scene.add(top, rail, base, shoe);
  }

  private buildScreen() {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.45, 4.25), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4 }));
    frame.position.set(-HX + 0.06, 2.3, 3.5);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(4, 2.25), new THREE.MeshBasicMaterial({ map: this.screen.t, toneMapped: false }));
    scr.position.set(-HX + 0.12, 2.3, 3.5);
    scr.rotation.y = Math.PI / 2;
    const counter = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.05, 1.2), new THREE.MeshStandardMaterial({ color: 0x3a1e10, roughness: 0.5 }));
    counter.position.set(-7.85, 0.525, 2.0);
    this.scene.add(frame, scr, counter);
  }

  private buildSlots() {
    for (let i = 0; i < 4; i++) {
      const z = 1.55 + i * 1.3;
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.75, 0.8), new THREE.MeshStandardMaterial({ color: [0x7a1a22, 0x1a3a7a, 0x6a4a10, 0x1a5a3a][i], roughness: 0.4, metalness: 0.3 }));
      body.position.y = 0.875;
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.23), new THREE.MeshBasicMaterial({ map: this.reels.t, toneMapped: false }));
      glass.position.set(-0.351, 1.3, 0);
      glass.rotation.y = -Math.PI / 2;
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.25, 0.82), new THREE.MeshStandardMaterial({ color: 0xd9b45a, metalness: 0.8, roughness: 0.3, emissive: 0x3a2000, emissiveIntensity: 0.5 }));
      top.position.y = 1.85;
      const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.4), new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.9 }));
      lever.position.set(-0.1, 1.35, -0.45);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045), new THREE.MeshStandardMaterial({ color: 0xc0141e }));
      knob.position.set(-0.1, 1.57, -0.45);
      g.add(body, glass, top, lever, knob);
      g.position.set(HX - 0.45, 0, z);
      this.scene.add(g);
    }
    this.drawReels([5, 5, 5]);
  }

  // ------------------------------------------------------------------ dynamic content
  private drawReels(symbols: number[], blur = false) {
    const { g, t } = this.reels;
    g.fillStyle = '#1a0e08';
    g.fillRect(0, 0, 384, 160);
    symbols.forEach((s, i) => {
      g.fillStyle = '#fbf6e8';
      g.fillRect(10 + i * 125, 10, 115, 140);
      g.font = blur ? 'bold 70px serif' : 'bold 80px serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = SYMBOLS[s] === '7' ? '#c0141e' : '#222';
      g.globalAlpha = blur ? 0.5 : 1;
      g.fillText(SYMBOLS[s], 67 + i * 125, 84);
      g.globalAlpha = 1;
    });
    t.needsUpdate = true;
  }

  private drawScreen(v: CasinoView, at: number) {
    const { g, t } = this.screen;
    const h = v.horses;
    const W = 1024;
    g.fillStyle = '#0e2a14';
    g.fillRect(0, 0, W, 576);
    g.fillStyle = '#f3e6d0';
    g.font = 'bold 40px Georgia';
    g.textAlign = 'left';
    g.fillText('HIPÓDROMO ARCADE', 30, 52);
    const left = leftNow(h.left, at);
    g.textAlign = 'right';
    g.font = 'bold 34px Georgia';
    g.fillText(h.phase === 'bets' ? `Salida en ${Math.ceil(left / 1000)} s` : h.phase === 'race' ? 'EN CARRERA' : 'RESULTADO', W - 30, 52);
    const tRace = (HORSE_T.race - left) / 1000;
    HORSES.forEach((hr, i) => {
      const y = 90 + i * 76;
      g.fillStyle = i % 2 ? '#1c4a26' : '#225a2e';
      g.fillRect(0, y, W, 76);
      g.fillStyle = '#ffffff';
      g.fillRect(W - 90, y, 4, 76);
      if (h.phase === 'bets' || !h.order) {
        g.textAlign = 'left';
        g.fillStyle = hr.color;
        g.fillRect(30, y + 18, 40, 40);
        g.fillStyle = '#f3e6d0';
        g.font = 'bold 32px Georgia';
        g.fillText(`${i + 1}. ${hr.name}`, 90, y + 50);
        g.textAlign = 'right';
        g.fillText(`${horseOdds(i)} : 1`, W - 120, y + 50);
        return;
      }
      const u = h.phase === 'pay' ? 1 : horseAt(h.seed, h.order, i, tRace);
      const x = 40 + u * (W - 160);
      const gallop = Math.sin(this.time * 18 + i) * (u < 1 ? 1 : 0);
      // Horse: body, neck and head, legs, jockey in silks.
      g.fillStyle = '#5a3218';
      g.beginPath();
      g.ellipse(x, y + 42, 34, 14, 0, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.moveTo(x + 24, y + 36);
      g.lineTo(x + 44, y + 16 + gallop * 2);
      g.lineTo(x + 56, y + 22 + gallop * 2);
      g.lineTo(x + 32, y + 46);
      g.fill();
      g.strokeStyle = '#3a1e0c';
      g.lineWidth = 5;
      for (const [lx, s] of [[x - 22, 1], [x - 14, -1], [x + 16, 1], [x + 24, -1]]) {
        g.beginPath();
        g.moveTo(lx, y + 50);
        g.lineTo(lx + gallop * 8 * s, y + 72);
        g.stroke();
      }
      g.fillStyle = hr.color;
      g.beginPath();
      g.ellipse(x + 4, y + 22, 10, 13, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#f3e6d0';
      g.font = 'bold 22px system-ui';
      g.textAlign = 'center';
      g.fillText(String(i + 1), x - 10, y + 48);
    });
    if (h.phase === 'pay' && h.order) {
      g.fillStyle = 'rgba(0,0,0,0.65)';
      g.fillRect(200, 200, 624, 170);
      g.fillStyle = '#e8c66a';
      g.font = 'bold 48px Georgia';
      g.textAlign = 'center';
      g.fillText(`¡GANA ${HORSES[h.order[0]].name.toUpperCase()}!`, 512, 280);
      g.font = '32px Georgia';
      g.fillStyle = '#f3e6d0';
      g.fillText(`2º ${HORSES[h.order[1]].name} · 3º ${HORSES[h.order[2]].name}`, 512, 335);
    }
    t.needsUpdate = true;
  }

  /** Moves card `key` towards its spot (dealt from `from` the first time it appears). */
  private card(key: string, card: number, to: THREE.Vector3, ry: number, from: THREE.Vector3, used: Set<string>) {
    used.add(key);
    let m = this.cards.get(key);
    if (!m) {
      m = new THREE.Mesh(this.cardGeo, new THREE.MeshStandardMaterial({ roughness: 0.6 }));
      m.rotation.x = -Math.PI / 2;
      m.position.copy(from);
      this.cards.set(key, m);
      this.scene.add(m);
    }
    const map = cardTexture(card);
    const mat = m.material as THREE.MeshStandardMaterial;
    if (mat.map !== map) (mat.map = map), (mat.needsUpdate = true);
    m.rotation.z = ry;
    m.position.lerp(to, 0.18);
  }

  private stack(amount: number, at: THREE.Vector3, i: number) {
    let m = this.stacks[i];
    if (!m) {
      m = new THREE.Mesh(this.chipGeo, this.chipMats[0]);
      this.stacks[i] = m;
      this.scene.add(m);
    }
    const n = Math.min(24, Math.max(1, Math.round(Math.log10(Math.max(1, amount)) * 4)));
    m.visible = amount > 0;
    m.material = this.chipMats[Math.min(4, Math.floor(Math.log10(Math.max(1, amount))))];
    m.scale.y = n * 0.004;
    m.position.set(at.x, TOP + (n * 0.004) / 2, at.z);
  }

  private guest(id: string, name: string, at: THREE.Vector3, face: THREE.Vector3, used: Set<string>) {
    if (id === this.me) return; // the camera is your own seat
    used.add(id);
    let g = this.guests.get(id);
    if (!g || g.name !== name) {
      if (g) this.scene.remove(g.av.root, g.tag);
      const av = new Avatar(OUTFIT_SET[hash(id) % OUTFIT_SET.length]);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTag(name), depthTest: false }));
      tag.scale.set(0.6, 0.15, 1);
      this.scene.add(av.root, tag);
      g = { av, tag, name };
      this.guests.set(id, g);
    }
    g.av.root.position.copy(at);
    g.av.root.rotation.y = Math.atan2(face.x - at.x, face.z - at.z);
    g.tag.position.set(at.x, 2.0, at.z);
  }

  private me = '';
  private layout(v: CasinoView, at: number) {
    this.me = v.me.id;
    const used = new Set<string>();
    const people = new Set<string>();
    let si = 0;
    // Blackjack: player cards fanned in front of each seat, the bank's in a row at the back.
    const bjC = new THREE.Vector3(BJ.x, 0, BJ.z - 0.45);
    v.bj.seats.forEach((s, i) => {
      if (!s) return;
      const seat = BJ_SEAT(i);
      const spot = seat.clone().lerp(bjC, 0.42);
      s.cards.forEach((c, k) => this.card(`bj${i}-${k}`, c, new THREE.Vector3(spot.x + k * 0.05, TOP + 0.002 + k * 0.0005, spot.z - k * 0.035), Math.atan2(bjC.x - seat.x, bjC.z - seat.z) + Math.PI, SHOE_BJ, used));
      this.stack(s.bet, seat.clone().lerp(bjC, 0.25), si++);
      this.guest(s.id, s.name, seat.clone().multiplyScalar(1).setY(0).add(seat.clone().sub(bjC).setY(0).normalize().multiplyScalar(0.35)), bjC, people);
    });
    v.bj.dealer.forEach((c, k) => this.card(`bjd-${k}`, c, new THREE.Vector3(BJ.x - 0.15 + k * 0.125, TOP + 0.002, BJ.z - 0.55), Math.PI, SHOE_BJ, used));
    // Poker: hole cards at each seat, the board in the middle, stacks and the pot.
    const pkC = new THREE.Vector3(PK.x, 0, PK.z);
    v.poker.seats.forEach((s, i) => {
      if (!s) return;
      const seat = PK_SEAT(i);
      const spot = seat.clone().lerp(pkC, 0.3);
      if (!s.folded) s.cards.forEach((c, k) => this.card(`pk${i}-${k}`, c, new THREE.Vector3(spot.x + (k - 0.5) * 0.12, TOP + 0.002 + k * 0.0005, spot.z), Math.atan2(pkC.x - seat.x, pkC.z - seat.z) + Math.PI, SHOE_PK, used));
      this.stack(s.stack, seat.clone().lerp(pkC, 0.12), si++);
      this.stack(s.bet, seat.clone().lerp(pkC, 0.5), si++);
      this.guest(s.id, s.bot ? `${s.name} (bot)` : s.name, seat.clone().add(seat.clone().sub(pkC).setY(0).normalize().multiplyScalar(0.35)), pkC, people);
    });
    v.poker.board.forEach((c, k) => this.card(`pkb-${k}`, c, new THREE.Vector3(PK.x - 0.26 + k * 0.13, TOP + 0.002, PK.z + 0.05), Math.PI, SHOE_PK, used));
    this.stack(v.poker.pot - v.poker.seats.reduce((a, s) => a + (s?.bet ?? 0), 0), new THREE.Vector3(PK.x, 0, PK.z - 0.18), si++);
    for (let i = si; i < this.stacks.length; i++) this.stacks[i].visible = false;
    for (const [k, m] of this.cards) if (!used.has(k)) this.scene.remove(m), this.cards.delete(k);
    for (const [k, g] of this.guests) if (!people.has(k)) this.scene.remove(g.av.root, g.tag), this.guests.delete(k);

    // Roulette: the wheel turns; during the spin the ball circles the rim and drops into the number.
    const r = v.roulette;
    const pocket = r.result === null ? 0 : (WHEEL.indexOf(r.result) / WHEEL.length) * Math.PI * 2;
    let rel = pocket;
    let rad = 0.33;
    let lift = 0.02;
    if (r.phase === 'spin') {
      const u = 1 - leftNow(r.left, at) / ROULETTE_T.spin;
      const ease = 1 - (1 - Math.min(1, u)) ** 3;
      rel = pocket - (1 - ease) * Math.PI * 2 * 9;
      rad = u < 0.65 ? 0.405 : 0.405 - (u - 0.65) / 0.35 * 0.075;
      lift = u < 0.65 ? 0.045 : 0.02 + Math.abs(Math.sin(u * 60)) * 0.012 * (1 - u);
    }
    this.ball.visible = r.phase !== 'bets';
    const th = rel - this.wheelAngle;
    this.ball.position.set(WHEEL_AT.x + Math.cos(th) * rad, WHEEL_AT.y + lift, WHEEL_AT.z + Math.sin(th) * rad);

    // Horse screen: redrawn every frame in a race, a few times a second otherwise.
    if (v.horses.phase === 'race' || (this.screenT -= 1 / 60) <= 0) {
      this.screenT = 0.4;
      this.drawScreen(v, at);
    }
    // Slots: reels blur for a second, then show the server's result.
    if (v.slot && v.slot.n !== this.slotSpin.n) this.slotSpin = { n: v.slot.n, t: 1.1 };
    if (this.slotSpin.t > 0) this.drawReels([0, 1, 2].map(() => Math.floor(Math.random() * SYMBOLS.length)), true);
    else if (v.slot && this.slotSpin.t > -1) (this.slotSpin.t = -2), this.drawReels(v.slot.reels);
  }

  /** The reels are still turning (the UI holds the win message until they stop). */
  get spinning() {
    return this.slotSpin.t > 0;
  }

  // ------------------------------------------------------------------ frame
  private resize = () => {
    const w = this.host.clientWidth || window.innerWidth;
    const h = this.host.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  frame(dt: number) {
    this.time += dt;
    if (this.slotSpin.t > 0) this.slotSpin.t -= dt;
    const { view, at, station } = useCasinoStore.getState();
    this.wheelAngle = (this.wheelAngle + dt * (view?.roulette.phase === 'spin' ? 1.4 : 0.25)) % (Math.PI * 2);
    this.wheel.rotation.y = this.wheelAngle;
    if (view) this.layout(view, at);
    for (const c of this.croupiers) c.update(dt, 0, this.time);
    for (const g of this.guests.values()) g.av.update(dt, 0, this.time + hash(g.name) % 7);
    const [p, l] = VIEWS[station];
    const k = 1 - Math.exp(-dt * 3);
    this.camPos.lerp(p, k);
    this.camLook.lerp(l, k);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.renderer.render(this.scene, this.camera);
  }

  /** The croupier at a table makes the dealing gesture. */
  gesture(station: Station) {
    const i = ['roulette', 'blackjack', 'poker', 'horses'].indexOf(station);
    if (i >= 0) this.croupiers[i].interact();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (useWorldStore.getState().place === 'casino') this.frame(dt);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    this.renderer.dispose();
  }
}
