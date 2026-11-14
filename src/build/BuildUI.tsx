import { useEffect, useMemo, useRef, useState } from 'react';
import { net, useAdminStore, useNetStore } from '../net/client';
import { worldRef } from '../world/instance';
import { ACTIVITIES } from '../world3d/activities';
import type { BuildMode } from '../world3d/BuildMode';
import {
  AMBIENCES, CATALOG, DEFAULT_SURFACES, FINISHES, info, KINDS, MATERIALS, SURFACES,
  type ActState, type Ambience, type Category, type HallConfig, type Item, type Kind, type MaterialId, type Surface, type SurfaceId,
} from '../world3d/layout';
import { thumbnail } from '../world3d/thumbs';
import { items, updateItem } from './edit';
import { backup, commit, enterBuild, exitBuild, history, loadSnapshot, redo, restoreDefaults, save, undo, useBuildStore, type Snapshot, type Tool } from './store';
import './build.css';

const bm = (): BuildMode | null => {
  const w = worldRef.current as unknown as { build?: BuildMode } | null;
  return w?.build ?? null;
};
const cfgNow = () => useAdminStore.getState().config;

const SURFACE_NAMES: Record<SurfaceId, string> = { suelo: 'Suelo', techo: 'Techo', 'pared-n': 'Pared norte', 'pared-s': 'Pared sur', 'pared-e': 'Pared este', 'pared-o': 'Pared oeste' };
const MATERIAL_NAMES: Record<MaterialId, string> = { yeso: 'Yeso', madera: 'Madera', ladrillo: 'Ladrillo', hormigon: 'Hormigón', metal: 'Metal', liso: 'Liso' };
const AMBIENCE_NAMES: Record<Ambience, string> = { normal: 'Normal', noche: 'Nocturno', arcade: 'Arcade', oscuro: 'Oscuro', fiesta: 'Fiesta' };
const FINISH_NAMES = { original: 'Original', mate: 'Mate', brillo: 'Brillo', metal: 'Metálico' };
const STATE_NAMES: Record<ActState, string> = { open: 'Abierto', closed: 'Cerrado', off: 'Desactivado' };
const CAT_NAMES: Record<Category, string> = { muebles: 'Mobiliario', decoracion: 'Decoración', equipamiento: 'Equipamiento', luces: 'Iluminación', estructura: 'Estructura' };
const PALETTE = ['#ffffff', '#f3e6d0', '#d8ccc0', '#9a9a9a', '#3a3a3a', '#111111', '#7a3b2a', '#c4553a', '#e8b04a', '#5b6b3a', '#2f4a5a', '#3a6bb0', '#6a3a8a', '#ff4fa3'];
/** Variants a piece can cycle through ("Cambiar diseño"). */
const VARIANTS: Partial<Record<Kind, number>> = { cuadro: 60, cartel: 5, neon: 5, arcade: 8, alfombra: 4 };

const TOOLS: Array<{ id: Tool; name: string; icon: string; cats?: Category[] }> = [
  { id: 'seleccion', name: 'Seleccionar', icon: 'M5 3l14 8-6 2 4 7-3 1-4-7-5 4z' },
  { id: 'construir', name: 'Construir', icon: 'M3 21h18M5 21V10l7-6 7 6v11M9 21v-6h6v6', cats: ['muebles', 'equipamiento', 'estructura'] },
  { id: 'decoracion', name: 'Decoración', icon: 'M12 3c3 4 6 6 6 10a6 6 0 0 1-12 0c0-4 3-6 6-10z', cats: ['decoracion'] },
  { id: 'superficies', name: 'Paredes y suelo', icon: 'M4 20l4-16h8l4 16zM6 14h12M7 9h10' },
  { id: 'iluminacion', name: 'Iluminación', icon: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3 11v2h6v-2a6 6 0 0 0-3-11z', cats: ['luces'] },
  { id: 'juegos', name: 'Juegos', icon: 'M6 9h12a3 3 0 0 1 3 3v3a3 3 0 0 1-5 2l-1-1H9l-1 1a3 3 0 0 1-5-2v-3a3 3 0 0 1 3-3zM8 11v3M6.5 12.5h3M15 12h.01M17 14h.01' },
];

function Icon({ d, size = 22 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** Kelvin → hex (Tanner Helland's approximation), for the light "temperature" slider. */
function kelvin(k: number) {
  const t = k / 100;
  const c = (v: number) => Math.round(Math.min(255, Math.max(0, v)));
  const r = t <= 66 ? 255 : c(329.7 * Math.pow(t - 60, -0.1332));
  const g = t <= 66 ? c(99.47 * Math.log(t) - 161.12) : c(288.12 * Math.pow(t - 60, -0.0755));
  const b = t >= 66 ? 255 : t <= 19 ? 0 : c(138.52 * Math.log(t - 10) - 305.04);
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

const setItem = (id: string, patch: Partial<Item>, merge = '') => commit(updateItem(cfgNow(), id, patch), merge && `${id}:${merge}`);
const setSurface = (id: SurfaceId, patch: Partial<Surface>, merge = '') =>
  commit({ ...cfgNow(), surfaces: { ...cfgNow().surfaces, [id]: { ...cfgNow().surfaces[id], ...patch } } }, merge && `${id}:${merge}`);
const setAct = (id: string, patch: { name?: string; state?: ActState }, merge = '') =>
  commit({ ...cfgNow(), acts: { ...cfgNow().acts, [id]: { ...cfgNow().acts[id], ...patch } } }, merge && `act:${id}:${merge}`);
const setLighting = (patch: Partial<HallConfig['lighting']>, merge = '') => commit({ ...cfgNow(), lighting: { ...cfgNow().lighting, ...patch } }, merge && `light:${merge}`);

function Swatches({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  return (
    <div className="bu-swatches">
      {PALETTE.map((c) => (
        <button key={c} className={'bu-swatch' + (c === value ? ' on' : '')} style={{ background: c }} aria-label={`Color ${c}`} onClick={() => onPick(c)} />
      ))}
      <label className="bu-swatch custom" title="Color personalizado">
        <input type="color" value={value} onChange={(e) => onPick(e.target.value)} aria-label="Color personalizado" />
      </label>
    </div>
  );
}

function Slider({ label, value, min, max, step, onChange, fmt }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string }) {
  return (
    <label className="bu-slider">
      <span>
        {label} <b>{fmt ? fmt(value) : value.toFixed(2)}</b>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

// ------------------------------------------------------------------ catalog
function Catalog({ cats }: { cats: Category[] }) {
  const placing = useBuildStore((s) => s.placing);
  const [cat, setCat] = useState<Category>(cats[0]);
  useEffect(() => setCat(cats[0]), [cats]);
  const kinds = KINDS.filter((k) => info(k).cat === cat);
  return (
    <div className="bu-catalog">
      {cats.length > 1 && (
        <div className="bu-tabs">
          {cats.map((c) => (
            <button key={c} className={c === cat ? 'on' : ''} onClick={() => setCat(c)}>
              {CAT_NAMES[c]}
            </button>
          ))}
        </div>
      )}
      <div className="bu-cards">
        {kinds.map((k) => (
          <button key={k} className={'bu-card' + (placing === k ? ' on' : '')} onClick={() => useBuildStore.getState().set({ placing: placing === k ? null : k, selected: null })} title={`Colocar: ${CATALOG[k].name}`}>
            <Thumb kind={k} />
            <span>{CATALOG[k].name}</span>
            {info(k).game && <em>Jugable</em>}
          </button>
        ))}
      </div>
      {placing && <p className="bu-hint">Mueve el ratón por el local y haz clic para colocar · R gira · Mayús+clic coloca otro · ESC cancela</p>}
    </div>
  );
}

function Thumb({ kind }: { kind: Kind }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    // Render on the next frame so opening the catalog never blocks.
    const id = requestAnimationFrame(() => setSrc(thumbnail(kind)));
    return () => cancelAnimationFrame(id);
  }, [kind]);
  return src ? <img src={src} alt="" width={96} height={72} /> : <div className="bu-thumb-wait" />;
}

// ------------------------------------------------------------------ properties
function ItemPanel({ it }: { it: Item }) {
  const k = info(it.kind);
  const acts = useAdminStore((s) => s.config.acts);
  const act = k.game ? ACTIVITIES.find((a) => a.id === it.id) : null;
  const variants = VARIANTS[it.kind];
  const nudge = (dx: number, dz: number) => setItem(it.id, k.wall ? { x: it.x + dx } : { x: it.x + dx, z: it.z + dz }, 'nudge');
  return (
    <>
      <h3>{k.name}</h3>
      {act && (
        <section>
          <h4>Actividad</h4>
          <input className="bu-text" value={acts[it.id]?.name ?? act.name} maxLength={28} onChange={(e) => setAct(it.id, { name: e.target.value }, 'name')} aria-label="Nombre de la actividad" />
          <StateButtons id={it.id} />
        </section>
      )}
      <section>
        <h4>Posición</h4>
        <div className="bu-nudge">
          <button onClick={() => bm()?.rotate(Math.PI / 4)} title="Girar 45° (R)" disabled={k.wall}>⟳</button>
          <button onClick={() => nudge(0, -0.25)} disabled={k.wall} aria-label="Mover al fondo">▲</button>
          <button onClick={() => bm()?.rotate(-Math.PI / 4)} title="Girar al otro lado" disabled={k.wall}>⟲</button>
          <button onClick={() => nudge(-0.25, 0)} aria-label="Mover a la izquierda">◀</button>
          <button onClick={() => bm()?.focus()} title="Centrar la vista">◎</button>
          <button onClick={() => nudge(0.25, 0)} aria-label="Mover a la derecha">▶</button>
          <span />
          <button onClick={() => nudge(0, 0.25)} disabled={k.wall} aria-label="Mover hacia delante">▼</button>
        </div>
        {k.wall && <Slider label="Altura" value={it.y ?? k.y ?? 2} min={0} max={3.8} step={0.05} fmt={(v) => `${v.toFixed(2)} m`} onChange={(v) => setItem(it.id, { y: v }, 'y')} />}
        {k.scale && <Slider label="Tamaño" value={it.s ?? 1} min={0.4} max={2.5} step={0.05} fmt={(v) => `${Math.round(v * 100)} %`} onChange={(v) => setItem(it.id, { s: v }, 's')} />}
      </section>
      {k.light ? (
        <LightProps it={it} />
      ) : (
        <section>
          <h4>Color</h4>
          <Swatches value={it.color ?? k.color} onPick={(c) => setItem(it.id, { color: c }, 'color')} />
          <h4>Acabado</h4>
          <div className="bu-row">
            {FINISHES.map((f) => (
              <button key={f} className={(it.fin ?? 'original') === f ? 'on' : ''} onClick={() => setItem(it.id, { fin: f === 'original' ? undefined : f })}>
                {FINISH_NAMES[f]}
              </button>
            ))}
          </div>
          {variants && (
            <button className="bu-wide" onClick={() => setItem(it.id, { v: ((it.v ?? 0) + 1) % variants })}>
              Cambiar diseño
            </button>
          )}
        </section>
      )}
      <div className="bu-row actions">
        <button onClick={() => bm()?.duplicate()}>Duplicar</button>
        <button className="danger" onClick={() => bm()?.remove()}>Eliminar</button>
      </div>
    </>
  );
}

function StateButtons({ id }: { id: string }) {
  const st = useAdminStore((s) => s.config.acts[id]?.state ?? 'open');
  return (
    <div className="bu-row">
      {(['open', 'closed', 'off'] as const).map((s) => (
        <button key={s} className={(st === s ? 'on ' : '') + s} onClick={() => setAct(id, { state: s })}>
          {STATE_NAMES[s]}
        </button>
      ))}
    </div>
  );
}

function LightProps({ it }: { it: Item }) {
  const k = info(it.kind);
  const on = it.on !== false;
  return (
    <section>
      <h4>Luz</h4>
      <div className="bu-row">
        <button className={on ? 'on' : ''} onClick={() => setItem(it.id, { on: !on })}>
          {on ? 'Encendida' : 'Apagada'}
        </button>
      </div>
      <Slider label="Intensidad" value={it.int ?? k.light!.int} min={0} max={60} step={0.5} fmt={(v) => v.toFixed(1)} onChange={(v) => setItem(it.id, { int: v }, 'int')} />
      <TempSlider id={it.id} />
      <h4>Color de la luz</h4>
      <Swatches value={it.color ?? k.color} onPick={(c) => setItem(it.id, { color: c }, 'color')} />
    </section>
  );
}

function TempSlider({ id }: { id: string }) {
  const [k, setK] = useState(3000);
  return <Slider label="Temperatura" value={k} min={1800} max={9000} step={100} fmt={(v) => `${v} K`} onChange={(v) => (setK(v), setItem(id, { color: kelvin(v) }, 'temp'))} />;
}

function SurfacePanel({ id }: { id: SurfaceId }) {
  const s = useAdminStore((st) => st.config.surfaces[id]);
  const walls = SURFACES.filter((w) => w.startsWith('pared'));
  return (
    <>
      <h3>{SURFACE_NAMES[id]}</h3>
      <section>
        <h4>Material</h4>
        <div className="bu-row wrap">
          {MATERIALS.map((m) => (
            <button key={m} className={s.mat === m ? 'on' : ''} onClick={() => setSurface(id, { mat: m, ...(m === 'metal' ? { metal: 0.8, rough: 0.35 } : {}) })}>
              {MATERIAL_NAMES[m]}
            </button>
          ))}
        </div>
        <h4>Color</h4>
        <Swatches value={s.color} onPick={(c) => setSurface(id, { color: c }, 'color')} />
        <Slider label="Brillo" value={1 - s.rough} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)} %`} onChange={(v) => setSurface(id, { rough: 1 - v }, 'rough')} />
        <Slider label="Reflejos" value={s.metal} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)} %`} onChange={(v) => setSurface(id, { metal: v }, 'metal')} />
        <Slider label="Luz propia" value={s.glow} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)} %`} onChange={(v) => setSurface(id, { glow: v }, 'glow')} />
      </section>
      <div className="bu-row actions">
        {id.startsWith('pared') && (
          <button onClick={() => commit({ ...cfgNow(), surfaces: { ...cfgNow().surfaces, ...Object.fromEntries(walls.map((w) => [w, { ...s }])) } })}>Aplicar a todas las paredes</button>
        )}
        <button onClick={() => setSurface(id, DEFAULT_SURFACES[id])}>Original</button>
      </div>
    </>
  );
}

function LightingPanel() {
  const L = useAdminStore((s) => s.config.lighting);
  const config = useAdminStore((s) => s.config);
  const list = useMemo(() => items(config).filter((i) => info(i.kind).light), [config]);
  return (
    <>
      <h3>Iluminación</h3>
      <section>
        <h4>Ambiente</h4>
        <div className="bu-row wrap">
          {AMBIENCES.map((a) => (
            <button key={a} className={L.ambience === a ? 'on' : ''} onClick={() => setLighting({ ambience: a })}>
              {AMBIENCE_NAMES[a]}
            </button>
          ))}
        </div>
        <div className="bu-row">
          <button className={L.master ? 'on' : ''} onClick={() => setLighting({ master: !L.master })}>
            {L.master ? 'Todas encendidas' : 'Todas apagadas'}
          </button>
        </div>
        <Slider label="Luz general" value={L.ambient} min={0} max={2} step={0.05} fmt={(v) => `${Math.round(v * 100)} %`} onChange={(v) => setLighting({ ambient: v }, 'ambient')} />
      </section>
      <section>
        <h4>Luces del local ({list.length})</h4>
        <ul className="bu-list">
          {list.map((it) => (
            <li key={it.id}>
              <button className="link" onClick={() => (useBuildStore.getState().set({ selected: { type: 'item', id: it.id } }), bm()?.focus())}>
                {CATALOG[it.kind].name}
              </button>
              <button className={'pill' + (it.on !== false ? ' on' : '')} onClick={() => setItem(it.id, { on: it.on === false })}>
                {it.on !== false ? 'ON' : 'OFF'}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <p className="bu-hint">Pulsa una lámpara del local para cambiar su color, intensidad o moverla. Añade más desde el catálogo de abajo.</p>
    </>
  );
}

function GamesPanel() {
  const cfg = useAdminStore((s) => s.config);
  const acts = useMemo(() => ACTIVITIES.filter((a) => a.place), [cfg]);
  return (
    <>
      <h3>Gestión de juegos</h3>
      <p className="bu-hint">Cerrar o desactivar no quita la máquina del local: solo impide jugar. Para moverla, selecciónala y arrástrala.</p>
      <ul className="bu-games">
        {acts.map((a) => (
          <li key={a.id}>
            <input className="bu-text" value={cfg.acts[a.id]?.name ?? a.name} maxLength={28} onChange={(e) => setAct(a.id, { name: e.target.value }, 'name')} aria-label={`Nombre de ${a.name}`} />
            <StateButtons id={a.id} />
            {a.id !== 'bowling' && (
              <button className="link" onClick={() => (useBuildStore.getState().set({ selected: { type: 'item', id: a.id } }), bm()?.focus())}>
                Seleccionar en el local
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function Properties() {
  const sel = useBuildStore((s) => s.selected);
  const tool = useBuildStore((s) => s.tool);
  const cfg = useAdminStore((s) => s.config);
  const it = sel?.type === 'item' ? items(cfg).find((i) => i.id === sel.id) : null;
  let body: React.ReactNode = null;
  if (it) body = <ItemPanel it={it} />;
  else if (sel?.type === 'surface') body = <SurfacePanel id={sel.id} />;
  else if (tool === 'iluminacion') body = <LightingPanel />;
  else if (tool === 'juegos') body = <GamesPanel />;
  else if (tool === 'superficies') body = <p className="bu-hint big">Haz clic en una pared, en el suelo o en el techo para cambiar su material y color.</p>;
  else body = <p className="bu-hint big">Haz clic en cualquier objeto para seleccionarlo. Arrástralo para moverlo, R para girarlo, Supr para quitarlo y clic derecho para más opciones.</p>;
  return (
    <aside className="bu-props" aria-label="Propiedades">
      {body}
    </aside>
  );
}

function ContextMenu() {
  const menu = useBuildStore((s) => s.menu);
  if (!menu) return null;
  const close = () => useBuildStore.getState().set({ menu: null });
  const act = (fn: () => void) => () => (fn(), close());
  return (
    <div className="bu-menu" style={{ left: Math.min(menu.x, window.innerWidth - 190), top: Math.min(menu.y, window.innerHeight - 220) }} role="menu">
      <button role="menuitem" onClick={act(() => bm()?.rotate(Math.PI / 4))}>Girar 45°</button>
      <button role="menuitem" onClick={act(() => bm()?.rotate(Math.PI / 12))}>Girar 15°</button>
      <button role="menuitem" onClick={act(() => bm()?.duplicate())}>Duplicar</button>
      <button role="menuitem" onClick={act(() => bm()?.focus())}>Centrar vista</button>
      <button role="menuitem" className="danger" onClick={act(() => bm()?.remove())}>Eliminar</button>
      <button role="menuitem" onClick={close}>Cancelar</button>
    </div>
  );
}

function SaveMenu({ onClose }: { onClose: () => void }) {
  const list = history();
  const ago = (t: number) => new Date(t).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return (
    <div className="bu-history" role="dialog" aria-label="Historial de cambios">
      <h4>Versiones guardadas</h4>
      {list.length === 0 && <p className="bu-hint">Aún no hay versiones guardadas en este navegador.</p>}
      <ul>
        {list.map((h: Snapshot) => (
          <li key={h.at}>
            <span>
              {h.label} · {ago(h.at)}
            </span>
            <button onClick={() => (loadSnapshot(h), onClose())}>Recuperar</button>
          </li>
        ))}
      </ul>
      <button className="danger bu-wide" onClick={() => (restoreDefaults(), onClose())}>
        Restaurar el local original
      </button>
    </div>
  );
}

function TopBar() {
  const { past, future, dirty, savedAt, grid } = useBuildStore();
  const status = useNetStore((s) => s.status);
  const [hist, setHist] = useState(false);
  return (
    <header className="bu-top">
      <div className="bu-title">
        <b>MODO CONSTRUCCIÓN</b>
        <small>{status !== 'online' ? 'Sin conexión: se guarda solo en este navegador' : dirty ? 'Cambios sin guardar…' : savedAt ? `Guardado ${new Date(savedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}` : 'Todo guardado'}</small>
      </div>
      <div className="bu-top-actions">
        <button onClick={undo} disabled={!past.length} title="Deshacer (Ctrl+Z)">↶ Deshacer</button>
        <button onClick={redo} disabled={!future.length} title="Rehacer (Ctrl+Y)">↷ Rehacer</button>
        <button className={grid ? 'on' : ''} onClick={() => useBuildStore.getState().set({ grid: !grid })} title="Cuadrícula (G)">Cuadrícula</button>
        <button onClick={() => save()} title="Guardar ahora">Guardar</button>
        <button onClick={() => setHist(!hist)} aria-expanded={hist}>Historial</button>
        <button className="bu-exit" onClick={exitBuild}>VOLVER AL ESTABLECIMIENTO</button>
      </div>
      {hist && <SaveMenu onClose={() => setHist(false)} />}
    </header>
  );
}

function Recover() {
  const rec = useBuildStore((s) => s.recover);
  if (!rec) return null;
  return (
    <div className="bu-recover" role="alert">
      El servidor se ha reiniciado y ha perdido el local. Tu última versión guardada en este navegador es del {new Date(rec.at).toLocaleString('es-ES')}.
      <button onClick={() => (loadSnapshot(rec), save('Recuperado'))}>Recuperarla</button>
      <button className="ghost" onClick={() => useBuildStore.getState().set({ recover: null })}>No</button>
    </div>
  );
}

function Toolbar() {
  const tool = useBuildStore((s) => s.tool);
  const t = TOOLS.find((x) => x.id === tool)!;
  return (
    <footer className="bu-bottom">
      {t.cats && <Catalog cats={t.cats} />}
      <nav className="bu-tools" aria-label="Herramientas">
        {TOOLS.map((x) => (
          <button key={x.id} className={x.id === tool ? 'on' : ''} onClick={() => useBuildStore.getState().set({ tool: x.id, placing: null, selected: null, invalid: false })}>
            <Icon d={x.icon} />
            <span>{x.name}</span>
          </button>
        ))}
        <span className="bu-sep" />
        <button onClick={() => bm()?.turn(Math.PI / 4)} title="Girar la vista (Q)">
          <Icon d="M4 12a8 8 0 1 0 3-6.2M4 4v4h4" />
          <span>Girar vista</span>
        </button>
        <button onClick={() => bm()?.tilt(0.15)} title="Vista más cenital">
          <Icon d="M12 4v16M6 10l6-6 6 6" />
          <span>Cenital</span>
        </button>
        <button onClick={() => bm()?.tilt(-0.15)} title="Vista más baja">
          <Icon d="M12 4v16M6 14l6 6 6-6" />
          <span>Baja</span>
        </button>
      </nav>
      <p className="bu-keys">Clic: seleccionar · Arrastrar: mover · R: girar · Supr: eliminar · Clic derecho: menú · G: cuadrícula · Ctrl+Z / Ctrl+Y · WASD: desplazar · Q/E: girar · Rueda: zoom</p>
    </footer>
  );
}

/** Build mode overlay (only while it is on). */
export function BuildUI() {
  const open = useBuildStore((s) => s.open);
  if (!open) return null;
  return (
    <div className="bu-root">
      <TopBar />
      <Recover />
      <Properties />
      <Toolbar />
      <ContextMenu />
    </div>
  );
}

/** Password dialog from the owner's panel by the door. */
export function AdminLogin() {
  const login = useBuildStore((s) => s.login);
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (login) {
      setPw('');
      setMsg('');
      setTimeout(() => input.current?.focus(), 30);
    }
  }, [login]);
  if (!login) return null;
  const close = () => useBuildStore.getState().set({ login: false });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pw || busy) return;
    setBusy(true);
    net.adminLogin(pw, (ok) => {
      setBusy(false);
      if (ok) enterBuild();
      else setMsg(net.online ? 'Acceso denegado' : 'Sin conexión con el servidor: el modo administrador necesita la sala online');
    });
  };
  return (
    <div className="screen bu-login-bg" onKeyDown={(e) => e.key === 'Escape' && close()}>
      <form className="panel bu-login" onSubmit={submit}>
        <div className="bu-badge">OWNER ACCESS</div>
        <h2>Administración</h2>
        <p className="tagline">Introduce la contraseña del propietario para entrar en el modo construcción.</p>
        <input ref={input} type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Contraseña" aria-label="Contraseña de administrador" maxLength={64} />
        {msg && <p className="bu-denied" role="alert">{msg}</p>}
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? 'Comprobando…' : 'Entrar'}
        </button>
        <button className="btn ghost" type="button" onClick={close}>
          Cancelar
        </button>
        {backup() && <small className="bu-hint">Hay una copia del local guardada en este navegador.</small>}
      </form>
    </div>
  );
}
