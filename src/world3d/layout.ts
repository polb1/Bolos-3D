/**
 * The establishment as data: every movable thing in the hall is an `Item` (furniture, games,
 * decoration, lights, partitions). The admin's build mode edits this list; the hall builds it
 * in 3D and the activities (where you press E to play) are derived from the game items, so a
 * table that is moved takes its play spot with it. Pure module (no Three.js): shared with the
 * server, which validates configs with `parseConfig`.
 */

export const HX = 16;
export const HZ = 14;
export const H = 4.2;

export type GamePlace = 'bowling' | 'airhockey' | 'darts' | 'pool' | 'arcade' | 'foosball';
export type Category = 'muebles' | 'decoracion' | 'equipamiento' | 'luces' | 'estructura';

export interface KindInfo {
  name: string;
  cat: Category;
  /** Floor footprint (local w along x, d along z) that blocks walking and placement; none = no collision. */
  foot?: [number, number];
  /** Hangs on a wall (snaps to the nearest wall, has a height). */
  wall?: boolean;
  /** Default height for wall items (centre of the object). */
  y?: number;
  /** Opens a minigame: where to stand (local offset, +z is the front) and how close. */
  game?: GamePlace;
  act?: { dx: number; dz: number; r: number };
  /** Can be resized. */
  scale?: boolean;
  /** Carries a real light (point light), with its default intensity and range. */
  light?: { int: number; range: number };
  /** Default tint (furniture colour, or light colour for lights). */
  color: string;
}

const WOOD = '#ffffff';
const WARM = '#ffcf96';

/** Everything that can be installed. Equipment opens its game wherever it is placed. */
export const CATALOG = {
  // Furniture
  'mesa-baja': { name: 'Mesa baja', cat: 'muebles', foot: [1.1, 0.65], color: WOOD },
  'mesa-alta': { name: 'Mesa alta', cat: 'muebles', foot: [0.7, 0.7], color: WOOD },
  'mesa-auxiliar': { name: 'Mesa auxiliar', cat: 'muebles', foot: [0.5, 0.5], color: WOOD },
  silla: { name: 'Silla', cat: 'muebles', foot: [0.5, 0.5], color: '#7a3b2a' },
  taburete: { name: 'Taburete', cat: 'muebles', foot: [0.4, 0.4], color: '#7a3b2a' },
  sofa: { name: 'Sofá', cat: 'muebles', foot: [2, 0.85], color: '#7a3b2a' },
  sillon: { name: 'Sillón', cat: 'muebles', foot: [0.85, 0.8], color: '#b07a3a' },
  banco: { name: 'Banco', cat: 'muebles', foot: [1.8, 0.5], color: '#6b2f22' },
  mostrador: { name: 'Mostrador', cat: 'muebles', foot: [2.1, 0.8], color: WOOD },
  'barra-larga': { name: 'Barra del bar', cat: 'muebles', foot: [4.7, 0.8], color: WOOD },
  botellero: { name: 'Botellero', cat: 'muebles', foot: [4.6, 0.6], color: WOOD },
  papelera: { name: 'Papelera', cat: 'muebles', foot: [0.35, 0.35], color: '#3a3a3a' },
  estanteria: { name: 'Estantería', cat: 'muebles', wall: true, y: 0, color: WOOD },
  // Decoration
  planta: { name: 'Planta', cat: 'decoracion', foot: [0.5, 0.5], scale: true, color: '#ffffff' },
  cuadro: { name: 'Cuadro', cat: 'decoracion', wall: true, y: 2.2, scale: true, color: '#2a1a10' },
  cartel: { name: 'Cartel', cat: 'decoracion', wall: true, y: 2.1, scale: true, color: '#c4553a' },
  neon: { name: 'Neón', cat: 'decoracion', wall: true, y: 2.6, scale: true, color: '#ff4fa3' },
  reloj: { name: 'Reloj', cat: 'decoracion', wall: true, y: 2.5, scale: true, color: '#4a2c18' },
  espejo: { name: 'Espejo', cat: 'decoracion', wall: true, y: 1.7, scale: true, color: '#c29a52' },
  alfombra: { name: 'Alfombra', cat: 'decoracion', scale: true, color: '#2f4a5a' },
  'bandera-es': { name: 'Bandera de España', cat: 'decoracion', wall: true, y: 2.7, scale: true, color: '#ffffff' },
  'bandera-il': { name: 'Bandera de Israel', cat: 'decoracion', wall: true, y: 2.7, scale: true, color: '#ffffff' },
  'foto-sanchez': { name: 'Foto de Pedro Sánchez', cat: 'decoracion', wall: true, y: 2.2, scale: true, color: '#2a1a10' },
  'emoji-china': { name: 'Emoji con bandera china', cat: 'decoracion', wall: true, y: 2.2, scale: true, color: '#2a1a10' },
  // Equipment (playable wherever it is)
  billar: { name: 'Mesa de billar', cat: 'equipamiento', foot: [2.9, 1.6], game: 'pool', act: { dx: 0, dz: 1.7, r: 1.9 }, color: '#2f7a4a' },
  futbolin: { name: 'Futbolín', cat: 'equipamiento', foot: [1.6, 1.3], game: 'foosball', act: { dx: 0, dz: 1.2, r: 1.6 }, color: WOOD },
  airhockey: { name: 'Air hockey', cat: 'equipamiento', foot: [2.2, 1.15], game: 'airhockey', act: { dx: 0, dz: 1.05, r: 0.75 }, color: '#a8343f' },
  diana: { name: 'Diana', cat: 'equipamiento', wall: true, y: 1.73, game: 'darts', act: { dx: 0, dz: 2.7, r: 1.1 }, color: WOOD },
  arcade: { name: 'Máquina arcade', cat: 'equipamiento', foot: [0.8, 0.8], game: 'arcade', act: { dx: 0, dz: 0.9, r: 0.75 }, color: '#c4553a' },
  bolera: { name: 'Pista de bolos', cat: 'equipamiento', foot: [1.7, 5.4], game: 'bowling', act: { dx: 0, dz: 3.3, r: 1.2 }, color: WOOD },
  // Lights
  'luz-techo': { name: 'Lámpara de techo', cat: 'luces', light: { int: 16, range: 11 }, color: WARM },
  'lampara-billar': { name: 'Lámpara de billar', cat: 'luces', light: { int: 7, range: 4.5 }, color: '#ffe2b0' },
  'lampara-pie': { name: 'Lámpara de pie', cat: 'luces', foot: [0.4, 0.4], light: { int: 3, range: 4 }, color: '#ffc98a' },
  // Structure
  tabique: { name: 'Tabique', cat: 'estructura', foot: [2, 0.14], color: '#efe6d8' },
  columna: { name: 'Columna', cat: 'estructura', foot: [0.6, 0.6], color: WOOD },
} satisfies Record<string, KindInfo>;

export type Kind = keyof typeof CATALOG;
export const KINDS = Object.keys(CATALOG) as Kind[];
export const info = (k: Kind): KindInfo => CATALOG[k];

export interface Item {
  id: string;
  kind: Kind;
  x: number;
  z: number;
  /** Rotation about y (radians). */
  r: number;
  /** Height for wall items. */
  y?: number;
  /** Scale (decoration only). */
  s?: number;
  color?: string;
  /** Variant: painting seed, arcade game, rug style… */
  v?: number;
  /** Lights: on/off and intensity. */
  on?: boolean;
  int?: number;
  /** Finish: original materials, matte, glossy or metallic. */
  fin?: Finish;
}

export const FINISHES = ['original', 'mate', 'brillo', 'metal'] as const;
export type Finish = (typeof FINISHES)[number];

export type SurfaceId = 'suelo' | 'techo' | 'pared-n' | 'pared-s' | 'pared-e' | 'pared-o';
export const SURFACES: SurfaceId[] = ['suelo', 'techo', 'pared-n', 'pared-s', 'pared-e', 'pared-o'];
export const MATERIALS = ['yeso', 'madera', 'ladrillo', 'hormigon', 'metal', 'liso'] as const;
export type MaterialId = (typeof MATERIALS)[number];
export interface Surface {
  mat: MaterialId;
  color: string;
  /** Roughness (1 = matte) and metalness/reflectivity, 0…1. */
  rough: number;
  metal: number;
  /** Self-illumination, 0…1. */
  glow: number;
}

export const AMBIENCES = ['normal', 'noche', 'arcade', 'oscuro', 'fiesta'] as const;
export type Ambience = (typeof AMBIENCES)[number];
export interface Lighting {
  ambience: Ambience;
  /** Master switch for every light item. */
  master: boolean;
  /** General (ambient) light level, 0…2. */
  ambient: number;
}

export type ActState = 'open' | 'closed' | 'off';
export interface ActConfig {
  name?: string;
  state?: ActState;
}

export interface HallConfig {
  v: 2;
  /** null = the original layout. */
  items: Item[] | null;
  surfaces: Record<SurfaceId, Surface>;
  lighting: Lighting;
  /** Per activity id: custom name and open / closed / off. */
  acts: Record<string, ActConfig>;
}

export const DEFAULT_SURFACES: Record<SurfaceId, Surface> = {
  suelo: { mat: 'madera', color: '#d8ccc0', rough: 0.5, metal: 0, glow: 0 },
  techo: { mat: 'madera', color: '#8a6a55', rough: 0.8, metal: 0, glow: 0 },
  'pared-n': { mat: 'yeso', color: '#ffffff', rough: 0.95, metal: 0, glow: 0 },
  'pared-s': { mat: 'yeso', color: '#ffffff', rough: 0.95, metal: 0, glow: 0 },
  'pared-e': { mat: 'yeso', color: '#ffffff', rough: 0.95, metal: 0, glow: 0 },
  'pared-o': { mat: 'yeso', color: '#ffffff', rough: 0.95, metal: 0, glow: 0 },
};

export const DEFAULT_CONFIG: HallConfig = {
  v: 2,
  items: null,
  surfaces: DEFAULT_SURFACES,
  lighting: { ambience: 'normal', master: true, ambient: 1 },
  acts: {},
};

const P2 = Math.PI / 2;
const PI = Math.PI;

/** The hall as it was designed: this is what "restore" goes back to. */
export const DEFAULT_ITEMS: Item[] = (() => {
  const L: Item[] = [];
  let n = 0;
  const add = (kind: Kind, x: number, z: number, r = 0, extra: Partial<Item> = {}, id?: string) => L.push({ id: id ?? `${kind}-${++n}`, kind, x, z, r, ...extra });
  // Bowling benches.
  add('banco', -11.5, -2.6, PI);
  add('banco', -8.5, -2.6, PI);
  // Pool tables with their lamps.
  [7.5, 12.5].forEach((x, i) => {
    add('billar', x, -10.6, 0, {}, `pool-${i + 1}`);
    add('lampara-billar', x, -10.6, 0, { on: true });
  });
  add('airhockey', 13.3, 0, 0, { color: '#a8343f' }, 'airhockey-1');
  add('airhockey', 13.3, 4.4, 0, { color: '#3a6bb0' }, 'airhockey-2');
  add('futbolin', -1.6, 0, 0, {}, 'foosball-1');
  add('futbolin', 2.6, 0, 0, {}, 'foosball-2');
  [0, 2.5, 5].forEach((z, i) => add('diana', -HX + 0.07, z, P2, { y: 1.73 }, `darts-${i + 1}`));
  for (const z of [1.25, 3.75]) add('mesa-alta', -11.4, z);
  for (let i = 0; i < 4; i++) add('arcade', HX - 0.45, 8.6 + i, -P2, { v: i }, `arcade-${i + 1}`);
  for (let i = 0; i < 2; i++) add('arcade', 10.2 + i, HZ - 0.45, PI, { v: 4 + i }, `arcade-${i + 5}`);
  // Lounge corner.
  add('alfombra', -13, 10.8, 0, { v: 2 });
  add('sofa', -12.9, 12.9, PI, { color: '#5b6b3a' });
  add('sofa', -11.3, 10.8, -P2, { color: '#7a3b2a' });
  add('sillon', -13.5, 8.9, -0.35, { color: '#b07a3a' });
  add('mesa-baja', -13.2, 10.8, P2);
  add('lampara-pie', -15.2, 12.9, 0, { on: true });
  add('mesa-auxiliar', -11.3, 12.9);
  add('estanteria', -HX + 0.03, 7.6, P2, { y: 0 });
  add('cuadro', -12.5, HZ - 0.03, PI, { y: 2.3, v: 21, s: 1.2 });
  add('luz-techo', -13, 11.2, 0, { on: true, int: 8 });
  // Bar.
  add('barra-larga', -4.5, 11.4, PI);
  add('botellero', -4.5, HZ - 0.3, PI);
  for (let i = 0; i < 5; i++) add('taburete', -6.4 + i * 0.95, 10.5);
  add('luz-techo', -6, 11.4, 0, { on: false });
  add('luz-techo', -4.5, 11.4, 0, { on: true, int: 10 });
  add('luz-techo', -3, 11.4, 0, { on: false });
  // Pictures, flags and plants.
  const art: Array<[number, number, number, number]> = [
    [3, 2.5, -HZ + 0.03, 0], [5, -3, -HZ + 0.03, 0], [8, -HX + 0.03, -4, P2], [13, -HX + 0.03, -8.5, P2], [15, HX - 0.03, -4.5, -P2], [9, 0.5, HZ - 0.03, PI], [27, 10, HZ - 0.03, PI],
  ];
  for (const [v, x, z, r] of art) add('cuadro', x, z, r, { y: 2.2, v });
  add('bandera-il', 14, -HZ + 0.03, 0, { y: 2.7 });
  add('foto-sanchez', 12.6, -HZ + 0.03, 0, { y: 2.2 });
  add('emoji-china', 15.3, -HZ + 0.03, 0, { y: 2.2 });
  for (const [x, z] of [[-15.4, 13.5], [-9.4, 13.3], [-15.2, -2.2], [7.8, 13.2], [15.2, -2.6], [15.2, 6.9], [-3.3, -3.6], [3.3, -3.6]]) add('planta', x, z);
  add('alfombra', 0.5, 0.2, 0, { v: 0 });
  add('alfombra', 13.4, 10.3, P2, { v: 1 });
  // Ceiling lamps: the lit ones and the decorative ones.
  for (const [x, z] of [[0.5, 0], [0.5, 6.5], [0.5, -6.5], [8, 3], [-7, 3.5], [11, 9.5]]) add('luz-techo', x, z, 0, { on: true });
  for (const [x, z] of [[-1.6, 0], [2.6, 0], [6, 3], [9.5, 9.5], [6.5, -3.5]]) add('luz-techo', x, z, 0, { on: false });
  return L;
})();

/** Fixed parts of the building that block placement (pillars, the bowling lanes and ball returns, the fireplace). */
export const STATIC_BLOCKS: Array<{ x: number; z: number; w: number; d: number }> = [
  ...[[-4, -3], [4, -3], [-4, 6.5], [4, 6.5]].map(([x, z]) => ({ x, z, w: 0.6, d: 0.6 })),
  { x: -10, z: (-6.4 - HZ) / 2, w: 6.4, d: HZ - 6.4 },
  { x: -11, z: -5.4, w: 0.4, d: 0.9 },
  { x: -9, z: -5.4, w: 0.4, d: 0.9 },
  { x: -HX + 0.23, z: 10.8, w: 1.2, d: 1.8 },
];

/** Activities that are not items: the bowling alley (part of the building) and the owner's door panel. */
export const ADMIN_PANEL = { x: 3.4, z: HZ - 0.06 };
export const STATIC_ACTS = [
  { id: 'bowling', name: 'Bolera', x: -10, z: -4.6, radius: 2.2, place: 'bowling' as GamePlace, color: '#e8b04a' },
];

export const GAME_NAMES: Record<GamePlace, string> = { bowling: 'Bolera', airhockey: 'Air hockey', darts: 'Dardos', pool: 'Billar', arcade: 'Recreativa', foosball: 'Futbolín' };
const GAME_COLORS: Record<GamePlace, string> = { bowling: '#e8b04a', airhockey: '#d9705a', darts: '#e0a050', pool: '#7fb0a0', arcade: '#b08ac0', foosball: '#8fb86a' };

export interface DerivedActivity {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
  place: GamePlace | null;
  color: string;
  state: ActState;
}

/** Local offset → world, for an item at (x, z) turned by r. */
export function toWorld(it: { x: number; z: number; r: number }, dx: number, dz: number) {
  const c = Math.cos(it.r);
  const s = Math.sin(it.r);
  return { x: it.x + c * dx + s * dz, z: it.z - s * dx + c * dz };
}

/** Every place to play, following the items, with the admin's names and states. */
export function deriveActivities(items: Item[], acts: Record<string, ActConfig>): DerivedActivity[] {
  const out: DerivedActivity[] = STATIC_ACTS.map((a) => ({ ...a, name: acts[a.id]?.name || a.name, state: acts[a.id]?.state ?? 'open' }));
  for (const it of items) {
    const k = info(it.kind);
    if (!k.game || !k.act) continue;
    const p = toWorld(it, k.act.dx, k.act.dz);
    const base = it.kind === 'airhockey' ? 'Air Hockey · contra la IA' : GAME_NAMES[k.game];
    out.push({ id: it.id, name: acts[it.id]?.name || base, x: p.x, z: p.z, radius: k.act.r, place: k.game, color: GAME_COLORS[k.game], state: acts[it.id]?.state ?? 'open' });
  }
  return out;
}

/** Axis-aligned box of an item's footprint (rotated), or null if it does not block. */
export function footBox(it: Item) {
  const f = info(it.kind).foot;
  if (!f) return null;
  const s = info(it.kind).scale ? it.s ?? 1 : 1;
  const c = Math.abs(Math.cos(it.r));
  const n = Math.abs(Math.sin(it.r));
  return { x: it.x, z: it.z, w: (f[0] * c + f[1] * n) * s, d: (f[0] * n + f[1] * c) * s };
}

const overlap = (a: { x: number; z: number; w: number; d: number }, b: { x: number; z: number; w: number; d: number }, m = 0.02) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 - m && Math.abs(a.z - b.z) < (a.d + b.d) / 2 - m;

/** Can `it` stand where it is? Inside the walls, clear of the building and of other floor items. */
export function placementOk(it: Item, items: Item[]) {
  const k = info(it.kind);
  if (k.wall) return Math.abs(it.x) <= HX + 0.01 && Math.abs(it.z) <= HZ + 0.01;
  if (Math.abs(it.x) > HX || Math.abs(it.z) > HZ) return false;
  const b = footBox(it);
  if (!b) return true;
  if (Math.abs(b.x) + b.w / 2 > HX + 0.01 || Math.abs(b.z) + b.d / 2 > HZ + 0.01) return false;
  if (STATIC_BLOCKS.some((s) => overlap(b, s))) return false;
  return !items.some((o) => {
    if (o.id === it.id) return false;
    const ob = footBox(o);
    return ob ? overlap(b, ob) : false;
  });
}

/** Where a wall item goes when dropped near (x, z): on the closest wall, facing into the room. */
export function snapToWall(x: number, z: number) {
  const c = (v: number, m: number) => Math.min(m - 0.4, Math.max(-m + 0.4, v));
  const walls = [
    { d: z + HZ, x: c(x, HX), z: -HZ + 0.03, r: 0 },
    { d: HZ - z, x: c(x, HX), z: HZ - 0.03, r: PI },
    { d: x + HX, x: -HX + 0.03, z: c(z, HZ), r: P2 },
    { d: HX - x, x: HX - 0.03, z: c(z, HZ), r: -P2 },
  ];
  return walls.sort((a, b) => a.d - b.d)[0];
}

// ------------------------------------------------------------------ validation (network / storage)
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
const hex = (v: unknown, def: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : def);
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max) : '');
export const MAX_ITEMS = 220;

function parseItem(v: unknown): Item | null {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const x = num(o.x, -HX, HX);
  const z = num(o.z, -HZ, HZ);
  if (!(KINDS as string[]).includes(o.kind as string) || x === null || z === null) return null;
  const id = typeof o.id === 'string' && /^[a-z0-9-]{1,32}$/.test(o.id) ? o.id : null;
  if (!id) return null;
  const kind = o.kind as Kind;
  const it: Item = { id, kind, x: r3(x), z: r3(z), r: r3(num(o.r, -50, 50) ?? 0) };
  const y = num(o.y, 0, H);
  if (y !== null) it.y = r3(y);
  const s = num(o.s, 0.3, 3);
  if (s !== null) it.s = r3(s);
  if (typeof o.color === 'string') it.color = hex(o.color, info(kind).color);
  const vv = num(o.v, 0, 999);
  if (vv !== null) it.v = Math.round(vv);
  if (typeof o.on === 'boolean') it.on = o.on;
  const int = num(o.int, 0, 80);
  if (int !== null) it.int = r3(int);
  if ((FINISHES as readonly string[]).includes(o.fin as string) && o.fin !== 'original') it.fin = o.fin as Finish;
  return it;
}

function parseSurface(v: unknown, def: Surface): Surface {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return {
    mat: (MATERIALS as readonly string[]).includes(o.mat as string) ? (o.mat as MaterialId) : def.mat,
    color: hex(o.color, def.color),
    rough: num(o.rough, 0, 1) ?? def.rough,
    metal: num(o.metal, 0, 1) ?? def.metal,
    glow: num(o.glow, 0, 1) ?? def.glow,
  };
}

/** Validates a hall config from the network or storage; anything malformed falls back to the defaults. */
export function parseConfig(v: unknown): HallConfig {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  let items: Item[] | null = null;
  if (Array.isArray(o.items)) {
    const seen = new Set<string>();
    items = [];
    for (const raw of o.items.slice(0, MAX_ITEMS)) {
      const it = parseItem(raw);
      if (it && !seen.has(it.id)) {
        seen.add(it.id);
        items.push(it);
      }
    }
  }
  const so = (o.surfaces && typeof o.surfaces === 'object' ? o.surfaces : {}) as Record<string, unknown>;
  const surfaces = Object.fromEntries(SURFACES.map((id) => [id, parseSurface(so[id], DEFAULT_SURFACES[id])])) as Record<SurfaceId, Surface>;
  const lo = (o.lighting && typeof o.lighting === 'object' ? o.lighting : {}) as Record<string, unknown>;
  const lighting: Lighting = {
    ambience: (AMBIENCES as readonly string[]).includes(lo.ambience as string) ? (lo.ambience as Ambience) : 'normal',
    master: lo.master !== false,
    ambient: num(lo.ambient, 0, 2) ?? 1,
  };
  const acts: Record<string, ActConfig> = {};
  const ao = (o.acts && typeof o.acts === 'object' ? o.acts : {}) as Record<string, unknown>;
  for (const [id, a] of Object.entries(ao).slice(0, MAX_ITEMS)) {
    if (!/^[a-z0-9-]{1,32}$/.test(id) || !a || typeof a !== 'object') continue;
    const e = a as Record<string, unknown>;
    const c: ActConfig = {};
    const name = clean(e.name, 28);
    if (name) c.name = name;
    if (e.state === 'closed' || e.state === 'off' || e.state === 'open') c.state = e.state;
    acts[id] = c;
  }
  return { v: 2, items, surfaces, lighting, acts };
}

/** The items in effect (the original layout when the config has none). */
export const itemsOf = (cfg: HallConfig) => cfg.items ?? DEFAULT_ITEMS;

/** A fresh id for a new item of `kind`. */
export function newId(kind: Kind, items: Item[]) {
  let i = items.length + 1;
  const ids = new Set(items.map((it) => it.id));
  while (ids.has(`${kind}-n${i}`)) i++;
  return `${kind}-n${i}`;
}

/** Air hockey online circles at both ends of the first two tables (they follow the tables). */
export function hockeySpots(items: Item[]) {
  return ['airhockey-1', 'airhockey-2'].flatMap((id, table) => {
    const it = items.find((i) => i.id === id);
    if (!it) return [];
    const b = toWorld(it, -1.65, 0);
    const r = toWorld(it, 1.65, 0);
    return [
      { key: `${table}b`, table, side: 'blue' as const, x: b.x, z: b.z },
      { key: `${table}r`, table, side: 'red' as const, x: r.x, z: r.z },
    ];
  });
}

/** Can this activity be played? (The pixel hall uses its own ids: it falls back to "any game of that kind is open".) */
export function gameOpen(cfg: HallConfig, id: string, place: GamePlace) {
  const acts = deriveActivities(itemsOf(cfg), cfg.acts);
  const own = acts.find((a) => a.id === id);
  if (own) return own.state === 'open';
  return acts.some((a) => a.place === place && a.state === 'open');
}
