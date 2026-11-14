import * as THREE from 'three';
import { buildModel } from './catalog';
import { info, type Kind } from './layout';

/** Catalog thumbnails: each piece rendered once in a small studio scene, cached as an image URL. */
let r: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera } | null = null;
const cache = new Map<Kind, string>();

function studio() {
  if (r) return r;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(160, 120);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff2e0, 0x3a2414, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(3, 5, 4);
  scene.add(sun);
  r = { renderer, scene, camera: new THREE.PerspectiveCamera(35, 160 / 120, 0.01, 100) };
  return r;
}

/** Data URL of a 160×120 picture of `kind`. */
export function thumbnail(kind: Kind): string {
  const hit = cache.get(kind);
  if (hit) return hit;
  try {
    const { renderer, scene, camera } = studio();
    const k = info(kind);
    const obj = buildModel({ id: 'thumb', kind, x: 0, z: 0, r: k.wall ? 0 : -0.6, v: kind === 'cuadro' ? 5 : 0 });
    scene.add(obj);
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    const d = Math.max(size.x, size.y, size.z) * 1.7 + 0.2;
    camera.position.set(centre.x + (k.wall ? 0 : d * 0.55), centre.y + d * (k.wall ? 0.05 : 0.45), centre.z + d * 0.85);
    camera.lookAt(centre);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL();
    scene.remove(obj);
    cache.set(kind, url);
    return url;
  } catch {
    return '';
  }
}
