import * as THREE from 'three';
import { HEAD_PIN_Z, rackPositions } from '../games/bowling/constants';
import { createBallMesh, createPinMesh } from '../games/bowling/scene/pinMesh';
import { laneWoodTexture } from '../games/bowling/scene/textures';
import { canvas, tex } from '../utils/canvas';
import { box, type Box } from '../world/collide';
import { buildModel, lightOffset } from './catalog';
import { ADMIN_PANEL, deriveActivities, footBox, H, HX, HZ, info, itemsOf, STATIC_BLOCKS, type HallConfig, type Item, type Lighting, type Surface, type SurfaceId } from './layout';
import * as P from './props';
import { brick, concrete, darkWood, plaster, wainscot, woodFloor } from './textures';

export { H, HX, HZ };
const T = 0.4; // wall thickness
const WAINSCOT = 1.1; // height of the wood panelling

export const SPAWN = { x: 5.5, z: 11.2, yaw: Math.PI };

const std = (color: THREE.ColorRepresentation, roughness = 0.7, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const WARM = 0xffcf96;

interface Built {
  obj: THREE.Object3D;
  /** What the model was built from: rebuilt only when this changes. */
  key: string;
  light: THREE.PointLight | null;
  sign: THREE.Sprite | null;
}

/** Texture for a surface material, sized for that surface. */
function surfaceMap(s: Surface, id: SurfaceId) {
  const big: [number, number] = id === 'suelo' || id === 'techo' ? [20, 17.5] : [8, 1.2];
  switch (s.mat) {
    case 'yeso': return plaster(big);
    case 'madera': return id === 'suelo' ? woodFloor([20, 17.5]) : darkWood(id === 'techo' ? [6, 6] : [6, 1]);
    case 'ladrillo': return brick(id === 'suelo' || id === 'techo' ? [24, 20] : [24, 3]);
    case 'hormigon': return concrete(id === 'suelo' || id === 'techo' ? [12, 10] : [12, 1.6]);
    default: return null;
  }
}

/** "CERRADO" / "FUERA DE SERVICIO" plate floating over a game that is not open. */
function stateSign(text: string) {
  const [c, g] = canvas(512, 128);
  g.fillStyle = '#7a1a12';
  g.beginPath();
  g.roundRect(4, 4, 504, 120, 20);
  g.fill();
  g.strokeStyle = '#f3e6d0';
  g.lineWidth = 6;
  g.stroke();
  g.fillStyle = '#f3e6d0';
  g.font = 'bold 56px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 68);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex(c), depthWrite: false }));
  s.scale.set(1.2, 0.3, 1);
  return s;
}

/**
 * The games hall: the building (walls, floor, ceiling, bowling lanes, bar wall, fireplace,
 * entrance and the owner's panel) plus every movable item from the admin config.
 * Exposes the collision boxes (for the player) and the occluders (for the camera).
 */
export class Hall {
  readonly group = new THREE.Group();
  readonly colliders: Box[] = [];
  readonly occluders: THREE.Object3D[] = [];
  /** Meshes of each editable surface (for picking) and their materials. */
  readonly surfaceMeshes: THREE.Mesh[] = [];
  private readonly surfaceMats = new Map<SurfaceId, THREE.MeshStandardMaterial>();
  private readonly surfaceKeys = new Map<SurfaceId, string>();
  private fire: { flames: THREE.Group; light: THREE.PointLight } | null = null;
  private readonly staticColliders: Box[] = [];
  /** The items, by id. */
  readonly itemGroup = new THREE.Group();
  readonly built = new Map<string, Built>();
  private hemi!: THREE.HemisphereLight;
  private ambient!: THREE.AmbientLight;
  private lighting: Lighting = { ambience: 'normal', master: true, ambient: 1 };
  private items: Item[] = [];
  /** Hidden in build mode (beams, high signs) and the walls that are lowered for the cutaway view. */
  private readonly tall: THREE.Object3D[] = [];
  private readonly walls: THREE.Mesh[] = [];

  constructor() {
    this.shell();
    this.bowling();
    this.signs();
    this.lounge();
    this.bar();
    this.entrance();
    this.adminPanel();
    this.hemi = new THREE.HemisphereLight(0xffe6c8, 0x3a2414, 0.6);
    this.ambient = new THREE.AmbientLight(0x6a4a3a, 0.25);
    this.group.add(this.hemi, this.ambient, this.itemGroup);
    this.staticColliders.push(...this.colliders);
  }

  // ------------------------------------------------------------------ config
  /** Rebuilds what changed: surfaces, items (models, lights, closed signs), colliders and lighting. */
  applyConfig(cfg: HallConfig) {
    for (const [id, s] of Object.entries(cfg.surfaces) as Array<[SurfaceId, Surface]>) this.applySurface(id, s);
    const items = itemsOf(cfg);
    this.items = items;
    const acts = new Map(deriveActivities(items, cfg.acts).map((a) => [a.id, a]));
    const alive = new Set<string>();
    for (const it of items) {
      alive.add(it.id);
      const key = JSON.stringify([it.kind, it.color, it.v, it.fin]);
      let b = this.built.get(it.id);
      if (b && b.key !== key) {
        this.itemGroup.remove(b.obj);
        b = undefined;
      }
      if (!b) {
        const obj = buildModel(it);
        obj.userData.itemId = it.id;
        obj.traverse((m) => (m.userData.itemId = it.id));
        const off = lightOffset(it.kind);
        let light: THREE.PointLight | null = null;
        if (off) {
          const li = info(it.kind).light!;
          light = new THREE.PointLight(WARM, li.int, li.range, 1.4);
          light.position.copy(off);
          obj.add(light);
        }
        b = { obj, key, light, sign: null };
        this.itemGroup.add(obj);
        this.built.set(it.id, b);
      }
      const k = info(it.kind);
      b.obj.position.set(it.x, k.wall ? it.y ?? k.y ?? 0 : 0, it.z);
      b.obj.rotation.set(0, it.r, 0);
      b.obj.scale.setScalar(k.scale ? it.s ?? 1 : 1);
      // A game that is closed or off shows a plate over it.
      const st = acts.get(it.id)?.state ?? 'open';
      if (b.sign) {
        b.obj.remove(b.sign);
        b.sign = null;
      }
      if (k.game && st !== 'open') {
        b.sign = stateSign(st === 'closed' ? 'CERRADO' : 'FUERA DE SERVICIO');
        b.sign.position.set(0, k.wall ? 0.6 : 1.9, 0);
        b.obj.add(b.sign);
      }
    }
    for (const [id, b] of this.built) {
      if (alive.has(id)) continue;
      this.itemGroup.remove(b.obj);
      this.built.delete(id);
    }
    this.colliders.length = 0;
    this.colliders.push(...this.staticColliders);
    for (const it of items) {
      const f = footBox(it);
      if (f) this.colliders.push(box(f.x, f.z, f.w, f.d));
    }
    this.lighting = cfg.lighting;
    this.applyLights(0);
  }

  private applySurface(id: SurfaceId, s: Surface) {
    const mat = this.surfaceMats.get(id);
    if (!mat) return;
    const key = s.mat;
    if (this.surfaceKeys.get(id) !== key) {
      mat.map?.dispose();
      mat.map = surfaceMap(s, id);
      mat.needsUpdate = true;
      this.surfaceKeys.set(id, key);
    }
    mat.color.set(s.color);
    mat.roughness = s.rough;
    mat.metalness = s.mat === 'metal' ? Math.max(0.6, s.metal) : s.metal;
    mat.emissive.set(s.color).multiplyScalar(s.glow * 0.6);
  }

  /** Light colour and level from the item, the master switch and the ambience (`t` animates "fiesta"). */
  private applyLights(t: number) {
    const L = this.lighting;
    const amb = { normal: [0.6, 0.25, 1, 0xffe6c8], noche: [0.22, 0.1, 0.55, 0x8a9ad0], arcade: [0.3, 0.12, 0.85, 0xa88aff], oscuro: [0.07, 0.03, 0.22, 0x8a7a6a], fiesta: [0.3, 0.12, 1, 0xffc0e0] }[L.ambience];
    this.hemi.intensity = (amb[0] as number) * L.ambient;
    this.hemi.color.setHex(amb[3] as number);
    this.ambient.intensity = (amb[1] as number) * L.ambient;
    let i = 0;
    for (const it of this.items) {
      const b = this.built.get(it.id);
      if (!b?.light) continue;
      const li = info(it.kind).light!;
      const on = L.master && it.on !== false;
      b.light.visible = on;
      b.light.intensity = (it.int ?? li.int) * (amb[2] as number);
      const c = b.light.color.set(it.color ?? info(it.kind).color);
      if (L.ambience === 'arcade') c.lerp(new THREE.Color(i % 2 ? 0x4fd8ff : 0xc04fff), 0.6);
      if (L.ambience === 'fiesta') c.setHSL((t * 0.15 + i * 0.17) % 1, 0.9, 0.55);
      if (L.ambience === 'noche') c.lerp(new THREE.Color(0xff9a5a), 0.3);
      i++;
    }
  }

  /** Flickers the fire and runs the party lights (call every frame with the running time in seconds). */
  update(t: number) {
    if (this.lighting.ambience === 'fiesta') this.applyLights(t);
    const f = this.fire;
    if (!f) return;
    const n = Math.sin(t * 9.1) * 0.5 + Math.sin(t * 13.7 + 1.3) * 0.3 + Math.sin(t * 23.3) * 0.2;
    f.light.intensity = 6 + n * 1.6;
    f.flames.children.forEach((m, i) => {
      m.scale.y = 1 + 0.18 * Math.sin(t * (8 + i * 1.7) + i);
      m.scale.x = m.scale.z = 1 + 0.08 * Math.sin(t * (11 + i) + i * 2);
    });
  }

  /** Build mode cutaway: walls down to waist height and no beams or high signs, so the hall reads from above. */
  cutaway(on: boolean) {
    const k = on ? 0.3 : 1;
    for (const w of this.walls) {
      w.scale.y = k;
      w.position.y = (H * k) / 2;
    }
    for (const o of this.tall) o.visible = !on;
  }

  /** Object3D of an item (for picking / highlighting). */
  objectOf(id: string) {
    return this.built.get(id)?.obj ?? null;
  }

  // ------------------------------------------------------------------ the building
  private put(o: THREE.Object3D, x: number, z: number, rotY = 0, block?: [number, number]) {
    o.position.set(x, o.position.y, z);
    o.rotation.y = rotY;
    this.group.add(o);
    if (block) {
      const [w, d] = Math.abs(Math.sin(rotY)) > 0.5 ? [block[1], block[0]] : block;
      this.colliders.push(box(x, z, w, d));
    }
    return o;
  }

  private sign(text: string, h: number, x: number, y: number, z: number, rotY: number) {
    const s = P.woodSign(text, h);
    s.position.set(x, y, z);
    s.rotation.y = rotY;
    this.group.add(s);
    if (y > 2) this.tall.push(s);
    return s;
  }

  private surface(id: SurfaceId, mat: THREE.MeshStandardMaterial) {
    this.surfaceMats.set(id, mat);
    this.surfaceKeys.set(id, id === 'suelo' || id === 'techo' ? 'madera' : 'yeso');
    return mat;
  }

  private shell() {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * HX, 2 * HZ), this.surface('suelo', new THREE.MeshStandardMaterial({ map: woodFloor([20, 17.5]), roughness: 0.5, color: 0xd8ccc0 })));
    floor.rotation.x = -Math.PI / 2;
    floor.userData.surface = 'suelo';
    this.group.add(floor);
    this.surfaceMeshes.push(floor);

    const panelMat = new THREE.MeshStandardMaterial({ map: wainscot([24, 1]), roughness: 0.6 });
    const walls: Array<[SurfaceId, number, number, number, number]> = [
      ['pared-n', 0, -HZ - T / 2, 2 * HX + 2 * T, T],
      ['pared-s', 0, HZ + T / 2, 2 * HX + 2 * T, T],
      ['pared-o', -HX - T / 2, 0, T, 2 * HZ],
      ['pared-e', HX + T / 2, 0, T, 2 * HZ],
    ];
    for (const [id, x, z, w, d] of walls) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), this.surface(id, new THREE.MeshStandardMaterial({ map: plaster([8, 1.2]), roughness: 0.95 })));
      m.position.set(x, H / 2, z);
      m.userData.surface = id;
      this.group.add(m);
      this.walls.push(m);
      this.occluders.push(m);
      this.surfaceMeshes.push(m);
      this.colliders.push(box(x, z, w, d));
      // Wood panelling on the inner face, with a moulded rail on top.
      const p = new THREE.Mesh(new THREE.BoxGeometry(w > d ? w : 0.04, WAINSCOT, w > d ? 0.04 : d), panelMat);
      const inward = (v: number) => v - Math.sign(v) * (T / 2 + 0.02);
      p.position.set(w > d ? x : inward(x), WAINSCOT / 2, w > d ? inward(z) : z);
      p.userData.surface = id;
      this.group.add(p);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w > d ? w : 0.07, 0.05, w > d ? 0.07 : d), std(0x4a2c18, 0.5));
      rail.position.set(p.position.x, WAINSCOT, p.position.z);
      this.group.add(rail);
    }

    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(2 * HX, 2 * HZ), this.surface('techo', new THREE.MeshStandardMaterial({ map: darkWood([6, 6]), roughness: 0.8, color: 0x8a6a55 })));
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = H;
    ceiling.userData.surface = 'techo';
    this.group.add(ceiling);
    this.surfaceMeshes.push(ceiling);
    const beamMat = new THREE.MeshStandardMaterial({ map: darkWood([4, 1]), roughness: 0.7 });
    for (let x = -14; x <= 14; x += 4) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.3, 2 * HZ), beamMat);
      b.position.set(x, H - 0.15, 0);
      this.group.add(b);
      this.tall.push(b);
    }

    // Structural pillars, wood-clad with a brass band.
    for (const s of STATIC_BLOCKS.slice(0, 4)) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, H, 0.6), new THREE.MeshStandardMaterial({ map: darkWood([1, 3]), roughness: 0.6 }));
      p.position.set(s.x, H / 2, s.z);
      this.group.add(p);
      this.occluders.push(p);
      this.colliders.push(box(s.x, s.z, 0.6, 0.6));
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.06, 0.64), std(0xc29a52, 0.3, 0.85));
      band.position.set(s.x, WAINSCOT, s.z);
      this.group.add(band);
    }
    this.sign('VIRTUAL ARCADE', 0.55, 0, 3.3, -HZ + 0.05, 0);
  }

  /** Three short lanes into the north wall; the real simulator opens from here. */
  private bowling() {
    const woodTex = laneWoodTexture('clara', 8);
    woodTex.wrapT = THREE.RepeatWrapping;
    woodTex.repeat.set(1, 3);
    const laneMat = new THREE.MeshPhysicalMaterial({ map: woodTex, roughness: 0.25, clearcoat: 0.8 });
    const z0 = -6.4;
    const z1 = -HZ;
    const len = z0 - z1;
    for (const [i, x] of [-12, -10, -8].entries()) {
      const lane = new THREE.Mesh(new THREE.PlaneGeometry(1.05, len), laneMat);
      lane.rotation.x = -Math.PI / 2;
      lane.position.set(x, 0.012, (z0 + z1) / 2);
      this.group.add(lane);
      for (const s of [-1, 1]) {
        const gutter = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, len, 12, 1, true, 0, Math.PI), std(0x9aa3b5, 0.3, 0.8));
        gutter.rotation.x = Math.PI / 2;
        gutter.rotation.y = Math.PI;
        gutter.position.set(x + s * 0.65, 0.12, (z0 + z1) / 2);
        this.group.add(gutter);
      }
      for (const [px, pz] of rackPositions()) {
        const pin = createPinMesh();
        pin.position.set(x + px, 0.012, -HZ + 1.6 + (pz - HEAD_PIN_Z));
        this.group.add(pin);
      }
      const mask = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.7, 0.1), new THREE.MeshStandardMaterial({ map: darkWood(), roughness: 0.6 }));
      mask.position.set(x, 1.6, -HZ + 2.6);
      this.group.add(mask);
      this.sign(String(i + 1), 0.4, x, 1.6, -HZ + 2.66, 0);
      if (i < 2) {
        const ret = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.7, 0.9), new THREE.MeshStandardMaterial({ map: darkWood(), roughness: 0.5 }));
        ret.position.set(x + 1, 0.35, -5.4);
        this.group.add(ret);
        this.colliders.push(box(x + 1, -5.4, 0.4, 0.9));
        ['#b3122e', '#123d9e'].forEach((c, k) => {
          const b = createBallMesh(c, '#ffffff');
          b.position.set(x + 1, 0.81, -5.65 + k * 0.4);
          this.group.add(b);
        });
      }
    }
    const spot = new THREE.SpotLight(WARM, 30, 9, 0.9, 0.6);
    spot.position.set(-10, 3.6, -HZ + 4);
    spot.target.position.set(-10, 0, -HZ + 1.2);
    this.group.add(spot, spot.target);
    this.colliders.push(box(-10, (z0 + z1) / 2, 6.4, len));
    const approach = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 2.6), laneMat);
    approach.rotation.x = -Math.PI / 2;
    approach.position.set(-10, 0.011, z0 + 1.3);
    this.group.add(approach);
    const foul = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.005, 0.03), std(0x8a1a12, 0.6));
    foul.position.set(-10, 0.015, z0);
    this.group.add(foul);
    this.sign('BOLERA', 0.5, -10, 3.2, -HZ + 0.06, 0);
  }

  /** Zone boards on the walls, and the pool cue rack. */
  private signs() {
    const rack = new THREE.Group();
    rack.add(new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.1), std(0x4a2a17)));
    for (let i = 0; i < 6; i++) {
      const cue = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.015, 1.45, 8), std(0xd9b27a, 0.4));
      cue.position.set(-0.5 + i * 0.2, 0.62, 0.06);
      rack.add(cue);
    }
    rack.position.set(10, 0.4, -HZ + 0.1);
    this.group.add(rack);
    this.sign('BILLAR', 0.45, 10, 3.2, -HZ + 0.06, 0);
    this.sign('AIR HOCKEY', 0.4, HX - 0.06, 3.0, 2.2, -Math.PI / 2);
    for (const r of [0, Math.PI]) this.sign('FUTBOLÍN', 0.36, 0.5, 2.9, -0.2 + (r ? -0.03 : 0.03), r);
    for (const s of [-1, 1]) {
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, H - 3.1), std(0x222222, 0.5, 0.5));
      chain.position.set(0.5 + s * 0.7, (H + 3.1) / 2, -0.2);
      this.group.add(chain);
    }
    this.sign('DARDOS', 0.4, -HX + 0.06, 3.0, 2.5, Math.PI / 2);
    this.sign('RECREATIVAS', 0.38, HX - 0.06, 3.0, 10.1, -Math.PI / 2);
  }

  /** The fireplace (part of the wall) and its light. */
  private lounge() {
    const fp = P.fireplace(H);
    this.put(fp.group, -HX + 0.23, 10.8, Math.PI / 2, [1.8, 1.2]);
    const fireLight = new THREE.PointLight(0xff9a4a, 6, 6, 1.6);
    fireLight.position.set(-HX + 0.9, 0.7, 10.8);
    this.group.add(fireLight);
    this.fire = { flames: fp.flames, light: fireLight };
    this.sign('SALÓN', 0.32, -12.5, 3.25, HZ - 0.06, Math.PI);
  }

  private bar() {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(7.4, H), new THREE.MeshStandardMaterial({ map: brick([6, 4]), roughness: 0.95 }));
    wall.position.set(-4.5, H / 2, HZ - 0.025);
    wall.rotation.y = Math.PI;
    this.group.add(wall);
    this.sign('BAR', 0.45, -4.5, 3.3, HZ - 0.08, Math.PI);
  }

  private entrance() {
    const x = 5.5;
    const frameMat = new THREE.MeshStandardMaterial({ map: darkWood(), roughness: 0.5 });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.7, 0.14), frameMat);
      post.position.set(x + s * 1.32, 1.35, HZ - 0.06);
      this.group.add(post);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.14, 0.14), frameMat);
    top.position.set(x, 2.7, HZ - 0.06);
    this.group.add(top);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.6), new THREE.MeshStandardMaterial({ color: 0x8aa0a8, emissive: 0x6a4a2a, emissiveIntensity: 0.5, roughness: 0.1, metalness: 0.3 }));
    door.position.set(x, 1.3, HZ - 0.02);
    door.rotation.y = Math.PI;
    this.group.add(door);
    const mid = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.6, 0.06), frameMat);
    mid.position.set(x, 1.3, HZ - 0.05);
    this.group.add(mid);
    const mat = P.rug(2.6, 1.4, ['#4a3a2a', '#2a1f16', '#8a6a4a']);
    mat.position.set(x, 0.006, HZ - 0.8);
    this.group.add(mat);
    this.sign('BIENVENIDOS', 0.3, x, 3.1, HZ - 0.06, Math.PI);
  }

  /** Brass plate by the door with a red button: the owner's access to build mode. */
  private adminPanel() {
    const g = new THREE.Group();
    const [c, ctx] = canvas(256, 384);
    ctx.fillStyle = '#2a1d14';
    ctx.fillRect(0, 0, 256, 384);
    ctx.strokeStyle = '#c9a46a';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, 236, 364);
    ctx.fillStyle = '#f1e2c2';
    ctx.textAlign = 'center';
    ctx.font = 'bold 30px Georgia, serif';
    ctx.fillText('ADMINISTRACIÓN', 128, 70);
    ctx.fillStyle = '#c9a46a';
    ctx.font = 'bold 26px "Courier New", monospace';
    ctx.fillText('OWNER ACCESS', 128, 112);
    ctx.font = '20px Georgia, serif';
    ctx.fillStyle = '#e8d6b0';
    ctx.fillText('Solo personal', 128, 330);
    ctx.fillText('autorizado', 128, 356);
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.75, 0.04), std(0xc29a52, 0.3, 0.85)).translateZ(-0.02));
    g.add(new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.66), new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.6 })).translateZ(0.001));
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 24), new THREE.MeshStandardMaterial({ color: 0xc4301c, emissive: 0x801a10, emissiveIntensity: 0.8, roughness: 0.3 }));
    btn.rotation.x = Math.PI / 2;
    btn.position.set(0, -0.03, 0.03);
    g.add(btn);
    g.position.set(ADMIN_PANEL.x, 1.45, ADMIN_PANEL.z);
    g.rotation.y = Math.PI;
    this.group.add(g);
  }
}
