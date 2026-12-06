import * as THREE from 'three';
import { HEAD_PIN_Z, rackPositions } from '../games/bowling/constants';
import { createPinMesh } from '../games/bowling/scene/pinMesh';
import { canvas, tex } from '../utils/canvas';
import { H, info, type Item, type Kind } from './layout';
import * as P from './props';
import { darkWood, israelFlag } from './textures';

/**
 * 3D models for every catalog kind. Floor items stand on y = 0 at their centre; wall items
 * face +z with their centre at the origin (the hall lifts them to `item.y`); lights are built
 * without their light (the hall adds and drives it).
 */

const std = (color: THREE.ColorRepresentation, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const woodMat = () => new THREE.MeshStandardMaterial({ map: darkWood(), roughness: 0.45 });
const col = (it: Item) => new THREE.Color(it.color ?? info(it.kind).color);

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

/** Arcade cabinets: marquee title and hue for each variant. */
const ARCADE_SKINS: Array<[number, string]> = [[300, 'PINBALL'], [190, 'RACER'], [20, 'INVADERS'], [120, 'BLOCKS'], [0, 'PINBALL'], [250, 'RACER'], [45, 'SNAKE'], [160, 'PLANETA']];
/** Rug styles: size and colours. */
const RUGS: Array<[number, number, [string, string, string]]> = [
  [7.2, 3.6, ['#2f4a5a', '#1f2f3a', '#c9a46a']],
  [3, 4.6, ['#5a2a3a', '#2a1a20', '#d8b98a']],
  [4.2, 3.2, ['#8a3b2a', '#3f2a1e', '#d8b98a']],
  [2.4, 1.6, ['#3a5a3a', '#1f2f1f', '#d8c98a']],
];
const POSTERS = ['¡GRAN TORNEO!', 'HAPPY HOUR', 'BOLOS 2×1', 'NOCHE ARCADE'];
const NEONS = ['ARCADE', 'GAME ON', 'BAR', 'PLAY', '★'];

const loader = new THREE.TextureLoader();
const photos = new Map<string, THREE.Texture>();

/** A photo from public/decor/ in a dark frame, sized to the image, with a credit plaque. */
function photo(file: string, h: number, caption: string) {
  const g = new THREE.Group();
  const frame = mesh(new THREE.BoxGeometry(1, 1, 0.04), std(0x2a1a10, 0.5), 0, 0, -0.02);
  const pic = mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.6 }), 0, 0, 0.002);
  g.add(frame, pic);
  const [c, cg] = canvas(512, 64);
  cg.fillStyle = '#2a1a10';
  cg.fillRect(0, 0, 512, 64);
  cg.fillStyle = '#e8d6b0';
  cg.font = '28px Georgia, serif';
  cg.textAlign = 'center';
  cg.textBaseline = 'middle';
  cg.fillText(caption, 256, 33);
  g.add(mesh(new THREE.PlaneGeometry(0.4, 0.05), new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.6 }), 0, -h / 2 - 0.09, 0.005));
  const fit = (t: THREE.Texture) => {
    const img = t.image as { width: number; height: number };
    const w = (h * img.width) / img.height;
    pic.scale.set(w, h, 1);
    frame.scale.set(w + 0.08, h + 0.08, 1);
    (pic.material as THREE.MeshStandardMaterial).map = t;
    (pic.material as THREE.MeshStandardMaterial).needsUpdate = true;
  };
  pic.scale.set(h * 0.75, h, 1);
  frame.scale.set(h * 0.75 + 0.08, h + 0.08, 1);
  const cached = photos.get(file);
  if (cached) fit(cached);
  else
    loader.load(`./decor/${file}`, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      photos.set(file, t);
      fit(t);
    });
  return g;
}

function flag(map: THREE.Texture, ratio: number, w = 1.1) {
  const g = new THREE.Group();
  const cloth = mesh(new THREE.PlaneGeometry(w, w * ratio, 12, 1), new THREE.MeshStandardMaterial({ map, roughness: 0.9, side: THREE.DoubleSide }), 0, 0, 0.03);
  const p = cloth.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 9) * 0.015); // gentle folds
  const pole = mesh(new THREE.CylinderGeometry(0.015, 0.015, w + 0.16, 10), std(0x5a3820, 0.5), 0, (w * ratio) / 2 + 0.01, 0.04);
  pole.rotation.z = Math.PI / 2;
  g.add(cloth, pole);
  return g;
}

function spainFlag() {
  const [c, g] = canvas(450, 300);
  g.fillStyle = '#aa151b';
  g.fillRect(0, 0, 450, 300);
  g.fillStyle = '#f1bf00';
  g.fillRect(0, 75, 450, 150);
  return tex(c);
}

function clock(color: THREE.Color) {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#f4ead8';
  g.beginPath();
  g.arc(128, 128, 124, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#2a1a10';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 30px Georgia, serif';
  for (let i = 1; i <= 12; i++) g.fillText(String(i), 128 + Math.sin((i * Math.PI) / 6) * 95, 128 - Math.cos((i * Math.PI) / 6) * 95);
  const grp = new THREE.Group();
  const rim = mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 40), std(color, 0.5));
  rim.rotation.x = Math.PI / 2;
  grp.add(rim, mesh(new THREE.CircleGeometry(0.21, 40), new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.7 }), 0, 0, 0.026));
  const now = new Date();
  for (const [len, turn] of [[0.11, ((now.getHours() % 12) + now.getMinutes() / 60) / 12], [0.17, now.getMinutes() / 60]]) {
    const hand = mesh(new THREE.BoxGeometry(0.012, len, 0.004), std(0x111111), 0, 0, 0.03);
    hand.geometry.translate(0, len / 2, 0);
    hand.rotation.z = -turn * Math.PI * 2;
    grp.add(hand);
  }
  return grp;
}

/** Printed poster on a wall. */
function poster(color: THREE.Color, v: number) {
  const [c, g] = canvas(300, 420);
  g.fillStyle = '#' + color.getHexString();
  g.fillRect(0, 0, 300, 420);
  g.fillStyle = '#f6ecd6';
  g.fillRect(16, 16, 268, 388);
  g.fillStyle = '#' + color.getHexString();
  g.font = 'bold 44px Georgia, serif';
  g.textAlign = 'center';
  const words = POSTERS[v % POSTERS.length].split(' ');
  words.forEach((w, i) => g.fillText(w, 150, 150 + i * 56));
  g.font = '22px Georgia, serif';
  g.fillStyle = '#3a2a1e';
  g.fillText('Virtual Arcade', 150, 370);
  const grp = new THREE.Group();
  grp.add(mesh(new THREE.PlaneGeometry(0.6, 0.84), new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.8 })));
  return grp;
}

/** Neon tube lettering on a dark backing board (glows; it is a sign, not a light). */
function neon(color: THREE.Color, v: number) {
  const text = NEONS[v % NEONS.length];
  const [c, g] = canvas(512, 160);
  g.clearRect(0, 0, 512, 160);
  g.font = 'bold 96px "Brush Script MT", "Segoe Script", cursive';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = '#' + color.getHexString();
  g.shadowBlur = 24;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 6;
  g.strokeText(text, 256, 84);
  g.fillStyle = '#' + color.getHexString();
  g.fillText(text, 256, 84);
  const grp = new THREE.Group();
  grp.add(mesh(new THREE.BoxGeometry(1.25, 0.42, 0.03), std(0x15121a, 0.6), 0, 0, -0.015));
  const m = new THREE.MeshBasicMaterial({ map: tex(c), transparent: true, toneMapped: false, color: new THREE.Color(1.6, 1.6, 1.6) });
  grp.add(mesh(new THREE.PlaneGeometry(1.2, 0.375), m, 0, 0, 0.002));
  return grp;
}

function chair(color: THREE.Color) {
  const g = new THREE.Group();
  const w = woodMat();
  g.add(mesh(new THREE.BoxGeometry(0.44, 0.05, 0.42), std(color, 0.85), 0, 0.46, 0));
  g.add(mesh(new THREE.BoxGeometry(0.44, 0.42, 0.04), w, 0, 0.7, -0.2));
  for (const x of [-0.19, 0.19]) for (const z of [-0.18, 0.18]) g.add(mesh(new THREE.BoxGeometry(0.04, 0.45, 0.04), w, x, 0.225, z));
  return g;
}

function bin(color: THREE.Color) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.55, 20, 1, true), std(color, 0.4, 0.6), 0, 0.275, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.01, 20), std(0x111111), 0, 0.01, 0));
  g.add(mesh(new THREE.TorusGeometry(0.16, 0.01, 6, 24).rotateX(Math.PI / 2), std(0x888888, 0.3, 0.8), 0, 0.55, 0));
  return g;
}

/** A short bowling lane you can install: approach at +z, pins at -z. */
function lane() {
  const g = new THREE.Group();
  const lm = new THREE.MeshPhysicalMaterial({ color: 0xe8c48a, roughness: 0.25, clearcoat: 0.8 });
  const top = mesh(new THREE.PlaneGeometry(1.05, 5.2), lm, 0, 0.012, 0);
  top.rotation.x = -Math.PI / 2;
  g.add(top);
  for (const s of [-1, 1]) {
    const gutter = mesh(new THREE.CylinderGeometry(0.12, 0.12, 5.2, 12, 1, true, 0, Math.PI), std(0x9aa3b5, 0.3, 0.8), s * 0.65, 0.12, 0);
    gutter.rotation.set(Math.PI / 2, Math.PI, 0);
    g.add(gutter);
  }
  for (const [px, pz] of rackPositions()) {
    const pin = createPinMesh();
    pin.position.set(px, 0.012, -2.1 + (pz - HEAD_PIN_Z));
    g.add(pin);
  }
  g.add(mesh(new THREE.BoxGeometry(1.7, 0.6, 0.1), woodMat(), 0, 1.5, -2.2));
  return g;
}

function partition(color: THREE.Color) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(2, H, 0.14), std(color, 0.95), 0, H / 2, 0));
  g.add(mesh(new THREE.BoxGeometry(2.01, 1.1, 0.16), new THREE.MeshStandardMaterial({ map: darkWood([2, 1]), roughness: 0.6 }), 0, 0.55, 0));
  return g;
}

/** The model for an item (without lights). */
export function buildModel(it: Item): THREE.Object3D {
  const c = col(it);
  const v = it.v ?? 0;
  const hex = c.getHex();
  const k: Kind = it.kind;
  let o: THREE.Object3D;
  switch (k) {
    case 'mesa-baja': o = P.coffeeTable(); break;
    case 'mesa-alta': {
      const t = new THREE.Group();
      t.add(mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.04, 24), woodMat(), 0, 1.05, 0));
      t.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.05, 10), std(0x2a2a2a, 0.4, 0.6), 0, 0.52, 0));
      t.add(mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.03, 20), std(0x2a2a2a, 0.4, 0.6)));
      o = t;
      break;
    }
    case 'mesa-auxiliar': o = P.sideTable(); break;
    case 'silla': o = chair(c); break;
    case 'taburete': o = P.barStool(); break;
    case 'sofa': o = P.sofa(hex); break;
    case 'sillon': o = P.armchair(hex); break;
    case 'banco': o = P.bench(hex); break;
    case 'mostrador': o = P.barCounter(2); break;
    case 'barra-larga': o = P.barCounter(4.6); break;
    case 'botellero': o = P.backBar(4.6); break;
    case 'papelera': o = bin(c); break;
    case 'estanteria': o = P.bookshelf(1.8, 2.2); break;
    case 'planta': o = P.plant(); break;
    case 'cuadro': o = P.frame(v); break;
    case 'cartel': o = poster(c, v); break;
    case 'neon': o = neon(c, v); break;
    case 'reloj': o = clock(c); break;
    case 'espejo': {
      const g = new THREE.Group();
      g.add(mesh(new THREE.BoxGeometry(0.7, 1.1, 0.04), std(c, 0.3, 0.85), 0, 0, -0.02));
      g.add(mesh(new THREE.PlaneGeometry(0.6, 1), std(0xdfe6ea, 0.03, 1), 0, 0, 0.002));
      o = g;
      break;
    }
    case 'alfombra': {
      const [w, d, cols] = RUGS[v % RUGS.length];
      const g = new THREE.Group();
      g.add(P.rug(w, d, cols));
      o = g;
      break;
    }
    case 'bandera-es': o = flag(spainFlag(), 2 / 3); break;
    case 'bandera-il': o = flag(israelFlag(), 8 / 11); break;
    case 'foto-sanchez': o = photo('sanchez.jpg', 0.8, 'Foto: La Moncloa (CC BY)'); break;
    case 'emoji-china': o = photo('emoji-flag.avif', 0.6, 'Imagen: Freepik'); break;
    case 'casino': {
      // Double doors in red leather with brass studs, a lit sign above.
      const g = new THREE.Group();
      g.add(mesh(new THREE.BoxGeometry(1.9, 2.6, 0.12), std(0x2a140a, 0.5), 0, 1.3, 0.02));
      for (const s of [-1, 1]) {
        g.add(mesh(new THREE.BoxGeometry(0.78, 2.3, 0.05), std(hex, 0.55), s * 0.41, 1.17, 0.09));
        g.add(mesh(new THREE.SphereGeometry(0.035, 10, 8), std(0xd9b45a, 0.25, 0.9), s * 0.08, 1.15, 0.13));
      }
      const sign = P.woodSign('CASINO', 0.42);
      sign.position.set(0, 2.95, 0.08);
      g.add(sign);
      o = g;
      break;
    }
    case 'billar': o = P.poolTable(); break;
    case 'airhockey': o = P.airHockeyTable(hex); break;
    case 'diana': {
      const g = new THREE.Group();
      const cab = P.dartCabinet();
      cab.position.y = -1.73;
      g.add(cab);
      // The oche, 2.37 m out on the floor.
      g.add(mesh(new THREE.BoxGeometry(0.6, 0.01, 0.04), std(0xc29a52, 0.3, 0.85), 0, -1.72, 2.37));
      o = g;
      break;
    }
    case 'arcade': {
      const [hue, title] = ARCADE_SKINS[v % ARCADE_SKINS.length];
      o = P.arcadeCabinet(v + 3, hue, title);
      break;
    }
    case 'bolera': o = lane(); break;
    case 'luz-techo': {
      const g = new THREE.Group();
      const p = P.pendant(0x3b2a1e, 1.2);
      p.position.y = H;
      g.add(p);
      o = g;
      break;
    }
    case 'lampara-billar': {
      const g = new THREE.Group();
      const l = P.poolLamp();
      l.position.y = 2.35;
      g.add(l);
      o = g;
      break;
    }
    case 'lampara-pie': o = P.floorLamp(); break;
    case 'tabique': o = partition(c); break;
    case 'columna': {
      const g = new THREE.Group();
      g.add(mesh(new THREE.BoxGeometry(0.6, H, 0.6), new THREE.MeshStandardMaterial({ map: darkWood([1, 3]), roughness: 0.6 }), 0, H / 2, 0));
      g.add(mesh(new THREE.BoxGeometry(0.64, 0.06, 0.64), std(0xc29a52, 0.3, 0.85), 0, 1.1, 0));
      o = g;
      break;
    }
    default: {
      const never: never = k;
      throw new Error(`Sin modelo para ${never}`);
    }
  }
  // Admin tint and finish: own copies of the materials so nothing shared changes.
  const tinted = it.color && !['sofa', 'sillon', 'banco', 'airhockey', 'silla', 'papelera', 'cartel', 'neon', 'reloj', 'espejo', 'tabique'].includes(k) && !info(k).light;
  if (tinted || it.fin) {
    const tint = new THREE.Color(it.color ?? '#ffffff');
    o.traverse((m) => {
      if (!(m instanceof THREE.Mesh) || !(m.material instanceof THREE.MeshStandardMaterial)) return;
      const mat = m.material.clone();
      if (tinted) mat.color.multiply(tint);
      if (it.fin === 'mate') (mat.roughness = 0.95), (mat.metalness = 0);
      if (it.fin === 'brillo') (mat.roughness = 0.12), (mat.metalness = Math.max(mat.metalness, 0.1));
      if (it.fin === 'metal') (mat.roughness = 0.25), (mat.metalness = 0.9);
      m.material = mat;
    });
  }
  return o;
}

/** Where an item's light sits (local), or null if it has none. */
export function lightOffset(kind: Kind): THREE.Vector3 | null {
  if (kind === 'luz-techo') return new THREE.Vector3(0, H - 1.5, 0);
  if (kind === 'lampara-billar') return new THREE.Vector3(0, 2.1, 0);
  if (kind === 'lampara-pie') return new THREE.Vector3(0, 1.5, 0);
  return null;
}

