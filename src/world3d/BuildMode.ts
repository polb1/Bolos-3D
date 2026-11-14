import * as THREE from 'three';
import { addItem, duplicate, items, removeItem, rotateBy, snap, updateItem } from '../build/edit';
import { commit, preview, redo, undo, useBuildStore } from '../build/store';
import { useAdminStore } from '../net/client';
import { buildModel } from './catalog';
import type { Hall } from './Hall';
import { H, HX, HZ, info, placementOk, snapToWall, type HallConfig, type Item, type Kind, type SurfaceId } from './layout';

const cfg = () => useAdminStore.getState().config;
const store = () => useBuildStore.getState();

/**
 * The owner's build mode, in the style of a life-sim build mode: a top-down camera over the
 * hall; click to select, drag to move (snapped to a grid, refused where it would go through
 * a wall or another piece), R to turn, Supr to delete, right click for a menu, and catalog
 * pieces that follow the cursor until dropped.
 */
export class BuildMode {
  /** Camera orbit: point looked at, turn, tilt and distance. */
  private target = new THREE.Vector3(0, 0, 2);
  private yaw = 0;
  private pitch = 1.05;
  private dist = 18;
  private readonly ray = new THREE.Raycaster();
  private readonly floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly keys = new Set<string>();
  private readonly box = new THREE.Box3Helper(new THREE.Box3(), 0xf5c542);
  private ghost: { kind: Kind; obj: THREE.Object3D; item: Item } | null = null;
  private drag: { id: number; item?: string; start?: HallConfig; dx: number; dz: number; pan?: { x: number; y: number }; moved: boolean } | null = null;
  private gridHelper = new THREE.GridHelper(2 * HX, (2 * HX) * 4, 0xf5c542, 0x6b5641);

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly dom: HTMLCanvasElement,
    private readonly hall: Hall,
  ) {
    this.box.visible = false;
    (this.gridHelper.material as THREE.Material).transparent = true;
    (this.gridHelper.material as THREE.Material).opacity = 0.25;
    this.gridHelper.position.y = 0.02;
    this.gridHelper.scale.z = HZ / HX;
    this.gridHelper.visible = false;
    scene.add(this.box, this.gridHelper);
  }

  get active() {
    return store().open;
  }

  /** Called when build mode turns on: start over the player. */
  enter(_x: number, _z: number) {
    this.target.set(0, 0, 0.5);
    this.dist = 26;
    this.pitch = 1.1;
    this.yaw = 0;
    this.hall.cutaway(true);
    this.keys.clear();
    this.drag = null;
  }

  leave() {
    this.hall.cutaway(false);
    this.box.visible = false;
    this.gridHelper.visible = false;
    this.clearGhost();
    this.keys.clear();
  }

  // ------------------------------------------------------------------ frame
  update(dt: number) {
    const s = store();
    // Pan with WASD / arrows (camera-relative), turn with Q/E.
    const k = this.keys;
    const fx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const fz = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const sp = (6 + this.dist * 0.5) * dt;
    this.target.x += (Math.cos(this.yaw) * fx - Math.sin(this.yaw) * fz) * sp;
    this.target.z += (-Math.sin(this.yaw) * fx - Math.cos(this.yaw) * fz) * sp;
    if (k.has('KeyQ')) this.yaw += dt * 1.6;
    if (k.has('KeyE')) this.yaw -= dt * 1.6;
    this.target.x = THREE.MathUtils.clamp(this.target.x, -HX, HX);
    this.target.z = THREE.MathUtils.clamp(this.target.z, -HZ, HZ);
    const c = this.camera;
    c.position.set(
      this.target.x + Math.sin(this.yaw) * Math.cos(this.pitch) * this.dist,
      Math.min(H * 6, Math.sin(this.pitch) * this.dist),
      this.target.z + Math.cos(this.yaw) * Math.cos(this.pitch) * this.dist,
    );
    c.lookAt(this.target);
    this.gridHelper.visible = s.grid && (s.tool === 'construir' || s.tool === 'decoracion' || s.tool === 'seleccion' || !!s.placing);
    // Selection box (red when the piece cannot go there).
    const sel = s.selected?.type === 'item' ? this.hall.objectOf(s.selected.id) : null;
    const target = this.ghost?.obj ?? sel;
    if (target) {
      this.box.box.setFromObject(target);
      this.box.visible = true;
      (this.box.material as THREE.LineBasicMaterial).color.set(s.invalid ? 0xff4a3a : 0xf5c542);
    } else this.box.visible = false;
    // The catalog piece follows the store.
    if (s.placing && this.ghost?.kind !== s.placing) this.makeGhost(s.placing);
    if (!s.placing && this.ghost) this.clearGhost();
  }

  // ------------------------------------------------------------------ ghost (catalog piece being placed)
  private makeGhost(kind: Kind) {
    this.clearGhost();
    const k = info(kind);
    const item: Item = { id: '__ghost', kind, x: this.target.x, z: this.target.z, r: 0, ...(k.wall ? { y: k.y ?? 2 } : {}), ...(kind === 'cuadro' ? { v: Math.floor(Math.random() * 60) } : {}) };
    const obj = buildModel(item);
    obj.traverse((m) => {
      if (m instanceof THREE.Mesh) {
        m.material = (m.material as THREE.Material).clone();
        (m.material as THREE.Material).transparent = true;
        (m.material as THREE.Material).opacity = 0.65;
      }
    });
    this.scene.add(obj);
    this.ghost = { kind, obj, item };
    this.placeGhost(item.x, item.z);
  }

  private clearGhost() {
    if (!this.ghost) return;
    this.scene.remove(this.ghost.obj);
    this.ghost = null;
  }

  private placeGhost(x: number, z: number) {
    const g = this.ghost!;
    const k = info(g.kind);
    if (k.wall) {
      const w = snapToWall(x, z);
      Object.assign(g.item, { x: snap(w.x, store().grid), z: w.z, r: w.r });
    } else Object.assign(g.item, { x: snap(x, store().grid), z: snap(z, store().grid) });
    g.obj.position.set(g.item.x, k.wall ? g.item.y ?? 0 : 0, g.item.z);
    g.obj.rotation.y = g.item.r;
    const ok = placementOk(g.item, items(cfg()));
    if (ok === store().invalid) store().set({ invalid: !ok });
  }

  // ------------------------------------------------------------------ picking
  private pointer(e: { clientX: number; clientY: number }) {
    const r = this.dom.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
  }

  private floorAt(e: { clientX: number; clientY: number }) {
    this.pointer(e);
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.floor, p) ? p : null;
  }

  /** The item under the cursor (lights only in the lighting tool, games first in the games tool). */
  private itemAt(e: { clientX: number; clientY: number }) {
    this.pointer(e);
    const hit = this.ray.intersectObject(this.hall.itemGroup, true).find((h) => h.object.userData.itemId && h.object.visible && !(h.object instanceof THREE.Sprite));
    return (hit?.object.userData.itemId as string | undefined) ?? null;
  }

  private surfaceAt(e: { clientX: number; clientY: number }) {
    this.pointer(e);
    const hit = this.ray.intersectObjects(this.hall.surfaceMeshes, false)[0];
    return (hit?.object.userData.surface as SurfaceId | undefined) ?? null;
  }

  // ------------------------------------------------------------------ input (forwarded by the world)
  onPointerDown(e: PointerEvent) {
    const s = store();
    if (s.menu) s.set({ menu: null });
    if (e.button === 2) {
      const id = this.itemAt(e);
      if (id) s.set({ selected: { type: 'item', id }, menu: { x: e.clientX, y: e.clientY } });
      return;
    }
    if (this.ghost) {
      // Drop the catalog piece.
      if (s.invalid) return;
      const g = this.ghost.item;
      const { id: _g, ...rest } = g;
      const { cfg: next, id } = addItem(cfg(), this.ghost.kind, rest);
      commit(next);
      s.set({ placing: e.shiftKey ? s.placing : null, selected: { type: 'item', id }, invalid: false });
      if (e.shiftKey) this.makeGhost(this.ghost.kind); // keep placing copies with Shift
      return;
    }
    if (s.tool === 'superficies') {
      const id = this.surfaceAt(e);
      s.set({ selected: id ? { type: 'surface', id } : null });
      if (!id) this.drag = { id: e.pointerId, dx: 0, dz: 0, pan: { x: e.clientX, y: e.clientY }, moved: false };
      return;
    }
    const id = this.itemAt(e);
    if (id) {
      const it = items(cfg()).find((i) => i.id === id)!;
      const p = this.floorAt(e) ?? new THREE.Vector3(it.x, 0, it.z);
      s.set({ selected: { type: 'item', id } });
      this.drag = { id: e.pointerId, item: id, start: cfg(), dx: it.x - p.x, dz: it.z - p.z, moved: false };
      this.dom.setPointerCapture?.(e.pointerId);
    } else {
      s.set({ selected: null });
      this.drag = { id: e.pointerId, dx: 0, dz: 0, pan: { x: e.clientX, y: e.clientY }, moved: false };
    }
  }

  onPointerMove(e: PointerEvent) {
    if (this.ghost) {
      const p = this.floorAt(e);
      if (p) this.placeGhost(p.x, p.z);
      return;
    }
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    if (d.pan) {
      // Drag on empty floor pans the view.
      const k = this.dist / 700;
      const mx = (e.clientX - d.pan.x) * k;
      const my = (e.clientY - d.pan.y) * k;
      this.target.x -= Math.cos(this.yaw) * mx + Math.sin(this.yaw) * my;
      this.target.z -= -Math.sin(this.yaw) * mx + Math.cos(this.yaw) * my;
      d.pan = { x: e.clientX, y: e.clientY };
      return;
    }
    const p = this.floorAt(e);
    if (!p || !d.item || !d.start) return;
    const it = items(d.start).find((i) => i.id === d.item)!;
    const k = info(it.kind);
    let patch: Partial<Item>;
    if (k.wall) {
      const w = snapToWall(p.x + d.dx, p.z + d.dz);
      patch = { x: snap(w.x, store().grid), z: snap(w.z, false), r: w.r };
    } else patch = { x: snap(p.x + d.dx, store().grid), z: snap(p.z + d.dz, store().grid) };
    d.moved = true;
    const next = updateItem(d.start, d.item, patch);
    preview(next);
    const ok = placementOk({ ...it, ...patch }, items(next));
    if (ok === store().invalid) store().set({ invalid: !ok });
  }

  onPointerUp(e: PointerEvent) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    this.drag = null;
    if (!d.item || !d.start || !d.moved) return;
    const moved = cfg();
    preview(d.start);
    // A piece dropped where it cannot go goes back where it was.
    if (!store().invalid) commit(moved);
    store().set({ invalid: false });
  }

  onWheel(e: WheelEvent) {
    e.preventDefault();
    if (this.ghost && (e.altKey || e.ctrlKey)) return;
    this.dist = THREE.MathUtils.clamp(this.dist * (e.deltaY > 0 ? 1.12 : 0.89), 3, 34);
    if (e.shiftKey) this.pitch = THREE.MathUtils.clamp(this.pitch + Math.sign(e.deltaY) * 0.05, 0.45, 1.5);
  }

  /** Two-finger pinch on touch screens. */
  zoom(f: number) {
    this.dist = THREE.MathUtils.clamp(this.dist * f, 3, 34);
  }

  turn(d: number) {
    this.yaw += d;
  }

  tilt(d: number) {
    this.pitch = THREE.MathUtils.clamp(this.pitch + d, 0.45, 1.5);
  }

  onKeyDown(e: KeyboardEvent) {
    const s = store();
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.code === 'KeyZ') return e.preventDefault(), undo();
    if (ctrl && (e.code === 'KeyY' || (e.shiftKey && e.code === 'KeyZ'))) return e.preventDefault(), redo();
    if (ctrl && e.code === 'KeyD') return e.preventDefault(), this.duplicate();
    if (e.code === 'Escape') {
      if (s.menu) s.set({ menu: null });
      else if (s.placing) s.set({ placing: null, invalid: false });
      else s.set({ selected: null });
      return;
    }
    if (e.code === 'KeyR' && !e.repeat) return this.rotate(e.shiftKey ? Math.PI / 12 : Math.PI / 4);
    if (e.code === 'Delete' || e.code === 'Backspace') return this.remove();
    if (e.code === 'KeyG' && !e.repeat) return s.set({ grid: !s.grid });
    this.keys.add(e.code);
    if (e.code.startsWith('Arrow')) e.preventDefault();
  }

  onKeyUp(e: KeyboardEvent) {
    this.keys.delete(e.code);
  }

  blur() {
    this.keys.clear();
  }

  // ------------------------------------------------------------------ actions (keys, toolbar, context menu)
  rotate(d: number) {
    if (this.ghost) {
      if (!info(this.ghost.kind).wall) {
        this.ghost.item.r = rotateBy(this.ghost.item.r, d);
        this.placeGhost(this.ghost.item.x, this.ghost.item.z);
      }
      return;
    }
    const sel = store().selected;
    if (sel?.type !== 'item') return;
    const it = items(cfg()).find((i) => i.id === sel.id);
    if (!it || info(it.kind).wall) return;
    const next = { ...it, r: rotateBy(it.r, d) };
    if (placementOk(next, items(cfg()))) commit(updateItem(cfg(), it.id, { r: next.r }));
    else store().set({ invalid: true }), window.setTimeout(() => store().set({ invalid: false }), 400);
  }

  remove() {
    const sel = store().selected;
    if (sel?.type !== 'item') return;
    commit(removeItem(cfg(), sel.id));
    store().set({ selected: null, menu: null });
  }

  duplicate() {
    const sel = store().selected;
    if (sel?.type !== 'item') return;
    const r = duplicate(cfg(), sel.id);
    if (!r) return;
    const it = items(r.cfg).find((i) => i.id === r.id)!;
    if (!placementOk(it, items(r.cfg))) {
      // Find a free spot nearby.
      for (let k = 1; k < 12; k++) {
        const a = k * 1.3;
        const cand = { ...it, x: it.x + Math.cos(a) * k * 0.6, z: it.z + Math.sin(a) * k * 0.6 };
        if (placementOk(cand, items(r.cfg))) {
          commit(updateItem(r.cfg, r.id, { x: snap(cand.x, false), z: snap(cand.z, false) }));
          store().set({ selected: { type: 'item', id: r.id }, menu: null });
          return;
        }
      }
    }
    commit(r.cfg);
    store().set({ selected: { type: 'item', id: r.id }, menu: null });
  }

  /** Centre the view on the selection (toolbar). */
  focus() {
    const sel = store().selected;
    if (sel?.type !== 'item') return;
    const it = items(cfg()).find((i) => i.id === sel.id);
    if (it) this.target.set(it.x, 0, it.z);
  }
}
