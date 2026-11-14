import { create } from 'zustand';
import { net, useAdminStore } from '../net/client';
import { DEFAULT_CONFIG, parseConfig, type HallConfig, type Kind, type SurfaceId } from '../world3d/layout';
import { storage } from '../utils/storage';

/**
 * Build mode state ("modo construcción"): the active tool, the selection, the catalog piece
 * being placed, and the edit history. The hall config itself lives in `useAdminStore`
 * (shared with every visitor through the server); here we change it and keep undo/redo.
 *
 * Saving: every change is autosaved (debounced) to the server and to this browser
 * (localStorage), with a list of the last saved versions. The browser copy is also what
 * you see while the server is unreachable.
 */

export type Tool = 'seleccion' | 'construir' | 'decoracion' | 'superficies' | 'iluminacion' | 'juegos';
export type Selection = { type: 'item'; id: string } | { type: 'surface'; id: SurfaceId } | null;

const BACKUP = 'hall.backup';
const HISTORY = 'hall.history';
const MAX_UNDO = 60;
const AUTOSAVE_MS = 1200;

export interface Snapshot {
  at: number;
  label: string;
  cfg: HallConfig;
}

interface BuildState {
  /** Build mode is on (the hall is being edited instead of walked). */
  open: boolean;
  /** The admin password dialog is showing. */
  login: boolean;
  tool: Tool;
  selected: Selection;
  /** Catalog piece following the cursor until it is dropped. */
  placing: Kind | null;
  /** The piece being placed / dragged is in a spot where it cannot go. */
  invalid: boolean;
  grid: boolean;
  /** Right-click menu position (screen px). */
  menu: { x: number; y: number } | null;
  past: HallConfig[];
  future: HallConfig[];
  /** Last time the config reached the server / this browser. */
  savedAt: number | null;
  dirty: boolean;
  /** A browser backup newer than what the server has, offered after login. */
  recover: Snapshot | null;
  set(p: Partial<Omit<BuildState, 'set'>>): void;
}

export const useBuildStore = create<BuildState>((set) => ({
  open: false,
  login: false,
  tool: 'seleccion',
  selected: null,
  placing: null,
  invalid: false,
  grid: true,
  menu: null,
  past: [],
  future: [],
  savedAt: null,
  dirty: false,
  recover: null,
  set: (p) => set(p),
}));

const cfgNow = () => useAdminStore.getState().config;

let timer = 0;

let lastMerge = { key: '', at: 0 };

/**
 * Applies a change and records it for undo (autosaves shortly after). Changes with the same
 * `merge` key in quick succession (a slider being dragged) make a single undo step.
 */
export function commit(cfg: HallConfig, merge = '') {
  const b = useBuildStore.getState();
  const now = performance.now();
  const same = merge && lastMerge.key === merge && now - lastMerge.at < 1500;
  lastMerge = { key: merge, at: now };
  if (same) b.set({ future: [], dirty: true });
  else b.set({ past: [...b.past.slice(-MAX_UNDO + 1), cfgNow()], future: [], dirty: true });
  useAdminStore.setState({ config: cfg });
  clearTimeout(timer);
  timer = window.setTimeout(() => save('Autoguardado'), AUTOSAVE_MS);
}

/** Shows a change without recording it (while dragging); `commit` the final one. */
export function preview(cfg: HallConfig) {
  useAdminStore.setState({ config: cfg });
}

export function undo() {
  const b = useBuildStore.getState();
  const prev = b.past[b.past.length - 1];
  if (!prev) return;
  b.set({ past: b.past.slice(0, -1), future: [cfgNow(), ...b.future], dirty: true, selected: null });
  useAdminStore.setState({ config: prev });
  clearTimeout(timer);
  timer = window.setTimeout(() => save('Autoguardado'), AUTOSAVE_MS);
}

export function redo() {
  const b = useBuildStore.getState();
  const next = b.future[0];
  if (!next) return;
  b.set({ past: [...b.past, cfgNow()], future: b.future.slice(1), dirty: true, selected: null });
  useAdminStore.setState({ config: next });
  clearTimeout(timer);
  timer = window.setTimeout(() => save('Autoguardado'), AUTOSAVE_MS);
}

/** Sends the config to the server (everyone sees it) and keeps a copy in this browser. */
export function save(label = 'Guardado manual') {
  clearTimeout(timer);
  const cfg = cfgNow();
  net.sendConfig(cfg);
  const snap: Snapshot = { at: Date.now(), label, cfg };
  storage.set(BACKUP, snap);
  const hist = history().filter((h) => h.label !== 'Autoguardado' || label !== 'Autoguardado' || Date.now() - h.at > 60_000);
  storage.set(HISTORY, [snap, ...hist].slice(0, 12));
  useBuildStore.getState().set({ savedAt: snap.at, dirty: false });
}

/** Saved versions in this browser, newest first. */
export function history(): Snapshot[] {
  const raw = storage.getRaw<unknown>(HISTORY, []);
  return Array.isArray(raw) ? raw.filter((h) => h && typeof h.at === 'number').map((h) => ({ at: h.at, label: String(h.label ?? ''), cfg: parseConfig(h.cfg) })) : [];
}

export function backup(): Snapshot | null {
  const raw = storage.getRaw<{ at?: unknown; label?: unknown; cfg?: unknown } | null>(BACKUP, null);
  return raw && typeof raw.at === 'number' ? { at: raw.at, label: String(raw.label ?? ''), cfg: parseConfig(raw.cfg) } : null;
}

/** Back to the original hall (undoable). */
export function restoreDefaults() {
  commit(DEFAULT_CONFIG);
}

/** Loads a saved version (undoable). */
export function loadSnapshot(s: Snapshot) {
  commit(s.cfg);
  useBuildStore.getState().set({ recover: null });
}

/** Admin logged in: enter build mode; offer the browser copy if the server lost the layout (e.g. after a restart). */
export function enterBuild() {
  const b = backup();
  const server = cfgNow();
  const offer = b && server.items === null && b.cfg.items !== null ? b : null;
  useBuildStore.getState().set({ open: true, login: false, tool: 'seleccion', selected: null, placing: null, menu: null, recover: offer });
}

/** "Volver al establecimiento": save, leave build mode, keep everything. */
export function exitBuild() {
  if (useBuildStore.getState().dirty) save('Al salir');
  useBuildStore.getState().set({ open: false, selected: null, placing: null, menu: null, recover: null });
}

// While the server has not answered (or is down), show this browser's last saved hall.
const local = backup();
if (local) useAdminStore.setState({ config: local.cfg });
