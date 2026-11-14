import { info, itemsOf, newId, type HallConfig, type Item, type Kind } from '../world3d/layout';

/** Pure edits of the hall config (each returns a new config). */

export const items = (cfg: HallConfig) => itemsOf(cfg);

export function updateItem(cfg: HallConfig, id: string, patch: Partial<Item>): HallConfig {
  return { ...cfg, items: items(cfg).map((it) => (it.id === id ? { ...it, ...patch } : it)) };
}

export function removeItem(cfg: HallConfig, id: string): HallConfig {
  const acts = { ...cfg.acts };
  delete acts[id];
  return { ...cfg, items: items(cfg).filter((it) => it.id !== id), acts };
}

export function addItem(cfg: HallConfig, kind: Kind, at: Partial<Item>): { cfg: HallConfig; id: string } {
  const list = items(cfg);
  const id = newId(kind, list);
  const k = info(kind);
  const it: Item = { id, kind, x: 0, z: 0, r: 0, ...(k.wall ? { y: k.y ?? 2 } : {}), ...(k.light ? { on: true } : {}), ...at };
  return { cfg: { ...cfg, items: [...list, it] }, id };
}

/** A copy of an item next to the original. */
export function duplicate(cfg: HallConfig, id: string): { cfg: HallConfig; id: string } | null {
  const src = items(cfg).find((it) => it.id === id);
  if (!src) return null;
  const { id: _old, ...rest } = src;
  const k = info(src.kind);
  const step = (k.foot?.[0] ?? 0.8) + 0.2;
  return addItem(cfg, src.kind, { ...rest, x: Math.min(15.5, src.x + Math.cos(src.r) * step), z: src.z - Math.sin(src.r) * step });
}

export const rotateBy = (r: number, d: number) => Math.round(((r + d) % (Math.PI * 2)) * 1000) / 1000;

/** Grid snap (0.25 m) when the grid is on. */
export const snap = (v: number, on: boolean) => (on ? Math.round(v * 4) / 4 : Math.round(v * 100) / 100);
