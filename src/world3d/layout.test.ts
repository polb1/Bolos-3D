import { describe, expect, it } from 'vitest';
import { addItem, duplicate, removeItem, updateItem } from '../build/edit';
import { CATALOG, DEFAULT_CONFIG, DEFAULT_ITEMS, deriveActivities, gameOpen, itemsOf, KINDS, parseConfig, placementOk, snapToWall, toWorld } from './layout';

describe('hall layout', () => {
  it('the original layout has unique ids and every floor piece in a legal spot', () => {
    expect(new Set(DEFAULT_ITEMS.map((i) => i.id)).size).toBe(DEFAULT_ITEMS.length);
    for (const it of DEFAULT_ITEMS) expect(placementOk(it, DEFAULT_ITEMS), it.id).toBe(true);
  });

  it('refuses a piece through a wall, a pillar or another piece', () => {
    const sofa = { id: 's', kind: 'sofa' as const, x: 15.9, z: 0, r: 0 };
    expect(placementOk(sofa, DEFAULT_ITEMS)).toBe(false); // through the east wall
    expect(placementOk({ ...sofa, x: 4, z: -3 }, DEFAULT_ITEMS)).toBe(false); // pillar
    const pool = DEFAULT_ITEMS.find((i) => i.id === 'pool-1')!;
    expect(placementOk({ ...sofa, x: pool.x, z: pool.z }, DEFAULT_ITEMS)).toBe(false);
    expect(placementOk({ ...sofa, x: 0, z: 4 }, DEFAULT_ITEMS)).toBe(true);
  });

  it('a moved or turned table takes its play spot with it, with the admin name and state', () => {
    const cfg = updateItem(DEFAULT_CONFIG, 'airhockey-1', { x: 6, z: 6, r: Math.PI });
    const acts = deriveActivities(itemsOf(cfg), { 'airhockey-1': { name: 'Hockey VIP', state: 'closed' } });
    const f = acts.find((a) => a.id === 'airhockey-1')!;
    expect(f.x).toBeCloseTo(6);
    expect(f.z).toBeCloseTo(6 - 1.05); // turned round: the player stands on the other side
    expect(f.name).toBe('Hockey VIP');
    expect(f.state).toBe('closed');
    expect(acts.filter((a) => Math.hypot(a.x - 13.3, a.z - 1.05) < 0.01)).toHaveLength(0); // nothing left at the old place
    expect(gameOpen({ ...cfg, acts: { 'airhockey-1': { state: 'closed' } } }, 'airhockey-1', 'airhockey')).toBe(false);
    expect(gameOpen(cfg, 'airhockey-1', 'airhockey')).toBe(true);
  });

  it('new equipment is playable where it is installed; removing a piece removes its spot', () => {
    const { cfg, id } = addItem(DEFAULT_CONFIG, 'airhockey', { x: 0, z: 4 });
    expect(deriveActivities(itemsOf(cfg), {}).some((a) => a.id === id && a.place === 'airhockey')).toBe(true);
    const gone = removeItem(cfg, id);
    expect(deriveActivities(itemsOf(gone), {}).some((a) => a.id === id)).toBe(false);
    const dup = duplicate(DEFAULT_CONFIG, 'pool-1')!;
    expect(itemsOf(dup.cfg)).toHaveLength(DEFAULT_ITEMS.length + 1);
  });

  it('wall pieces snap to the closest wall, facing in', () => {
    expect(snapToWall(3, -13.5)).toMatchObject({ z: -13.97, r: 0 });
    expect(snapToWall(15.6, 2)).toMatchObject({ x: 15.97, r: -Math.PI / 2 });
    const p = toWorld({ x: 0, z: 0, r: Math.PI / 2 }, 0, 1);
    expect(p.x).toBeCloseTo(1);
  });

  it('config validation drops junk and keeps good data', () => {
    const c = parseConfig({ items: [{ id: 'a', kind: 'sofa', x: 99, z: 0, r: 0, color: 'red' }, { id: 'a', kind: 'sofa', x: 0, z: 0, r: 0 }, { kind: 'sofa', x: 0, z: 0 }], surfaces: { suelo: { mat: 'oro', color: '#123456' } }, lighting: { ambience: 'disco', master: false }, acts: { 'BAD ID': {}, ok: { name: '<b>x</b>', state: 'nope' } } });
    expect(c.items).toHaveLength(1);
    expect(c.items![0]).toMatchObject({ x: 16, color: CATALOG.sofa.color });
    expect(c.surfaces.suelo).toMatchObject({ mat: 'madera', color: '#123456' });
    expect(c.lighting).toMatchObject({ ambience: 'normal', master: false });
    expect(c.acts).toEqual({ ok: { name: 'bx/b' } });
    expect(parseConfig(null)).toEqual(DEFAULT_CONFIG);
    expect(KINDS.length).toBeGreaterThan(30);
  });
});
