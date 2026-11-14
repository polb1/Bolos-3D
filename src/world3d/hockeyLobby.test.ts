import { describe, expect, it } from 'vitest';
import { setLayout, SPOTS, spotAt } from './activities';
import { DEFAULT_CONFIG, DEFAULT_ITEMS } from './layout';

describe('online air hockey circles', () => {
  const tables = DEFAULT_ITEMS.filter((i) => i.id === 'airhockey-1' || i.id === 'airhockey-2');

  it('has a blue and a red circle at the ends of every table', () => {
    setLayout(DEFAULT_CONFIG);
    expect(SPOTS).toHaveLength(tables.length * 2);
    for (const [i, t] of tables.entries()) {
      expect(spotAt(t.x - 1.65, t.z)).toMatchObject({ table: i, side: 'blue' });
      expect(spotAt(t.x + 1.65, t.z)).toMatchObject({ table: i, side: 'red' });
    }
    expect(spotAt(tables[0].x, tables[0].z)).toBeNull(); // on the table itself
  });

  it('keeps the circles inside the hall (wall at x = 16)', () => {
    for (const s of SPOTS) expect(s.x + 0.55).toBeLessThan(16 - 0.3);
  });

  it('the circles follow a moved table', () => {
    setLayout({ ...DEFAULT_CONFIG, items: DEFAULT_ITEMS.map((i) => (i.id === 'airhockey-1' ? { ...i, x: 5, z: -2 } : i)) });
    expect(spotAt(5 - 1.65, -2)).toMatchObject({ table: 0, side: 'blue' });
    setLayout(DEFAULT_CONFIG);
  });
});
