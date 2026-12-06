import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { parseClient, parseServer, type ServerMsg } from '../src/net/protocol.ts';
import { startServer } from './server.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 18787;
let srv: ReturnType<typeof startServer>;

beforeAll(() => {
  process.env.ADMIN_PASSWORD = 'secreto';
  srv = startServer(PORT, join(tmpdir(), `hall-config-${process.pid}.json`));
});
afterAll(() => srv.close());

/** A test client that queues every parsed server message. */
function client(room = 'test') {
  const ws = new WebSocket(`ws://localhost:${PORT}/?sala=${room}`);
  const inbox: ServerMsg[] = [];
  const waiters: Array<() => void> = [];
  ws.on('message', (b) => {
    const m = parseServer(b.toString());
    if (m) inbox.push(m);
    waiters.splice(0).forEach((w) => w());
  });
  const next = async <T extends ServerMsg['t']>(t: T): Promise<Extract<ServerMsg, { t: T }>> => {
    for (;;) {
      const i = inbox.findIndex((m) => m.t === t);
      if (i >= 0) return inbox.splice(i, 1)[0] as Extract<ServerMsg, { t: T }>;
      await new Promise<void>((r) => waiters.push(r));
    }
  };
  const open = new Promise<void>((r) => ws.on('open', () => r()));
  const send = (m: object) => ws.send(JSON.stringify(m));
  return { ws, inbox, next, open, send };
}

describe('protocol', () => {
  it('rejects junk and clamps values', () => {
    expect(parseClient('nope')).toBeNull();
    expect(parseClient(JSON.stringify({ t: 'pos', x: 'a', y: 1, dir: 0, place: 'world' }))).toBeNull();
    expect(parseClient(JSON.stringify({ t: 'pos', x: 5, y: 5, dir: 0, place: 'moon' }))).toBeNull();
    expect(parseClient(JSON.stringify({ t: 'pos', x: 1e9, y: -4, dir: 9, place: 'world' }))).toMatchObject({ x: 100, y: 0, dir: 3 });
    expect(parseClient(JSON.stringify({ t: 'hello', name: '  <b>Ana\u0007</b>muy-larga-de-verdad ', outfit: 99 }))).toEqual({
      t: 'hello',
      name: 'bAna/bmuy-larga-',
      outfit: 3,
    });
    expect(parseClient('x'.repeat(5000))).toBeNull();
  });
});

describe('room server', () => {
  it('two players in the same room see each other join, move and leave', async () => {
    const a = client();
    await a.open;
    a.send({ t: 'hello', name: 'Ana', outfit: 1 });
    const wa = await a.next('welcome');
    expect(wa.peers).toEqual([]);

    const b = client();
    await b.open;
    b.send({ t: 'hello', name: 'Bea', outfit: 2 });
    const wb = await b.next('welcome');
    expect(wb.peers.map((p) => p.name)).toEqual(['Ana']);
    expect((await a.next('join')).peer).toMatchObject({ name: 'Bea', outfit: 2 });

    b.send({ t: 'pos', x: 10, y: 12, dir: 2, moving: true, place: 'world' });
    expect(await a.next('pos')).toMatchObject({ id: wb.id, x: 10, y: 12, dir: 2, moving: true });

    a.send({ t: 'game', data: { puck: [1, 2] } });
    expect(await b.next('game')).toEqual({ t: 'game', id: wa.id, data: { puck: [1, 2] } });

    b.ws.close();
    expect(await a.next('leave')).toEqual({ t: 'leave', id: wb.id });
    a.ws.close();
  });

  it('keeps rooms apart and ignores clients that never said hello', async () => {
    const a = client('sala-a');
    const b = client('sala-b');
    const lurker = client('sala-a');
    await Promise.all([a.open, b.open, lurker.open]);
    lurker.send({ t: 'pos', x: 1, y: 1, dir: 0, moving: false, place: 'world' });
    a.send({ t: 'hello', name: 'A', outfit: 0 });
    b.send({ t: 'hello', name: 'B', outfit: 0 });
    expect((await a.next('welcome')).peers).toEqual([]);
    expect((await b.next('welcome')).peers).toEqual([]);
    await new Promise((r) => setTimeout(r, 50));
    expect(a.inbox.filter((m) => m.t !== 'config')).toEqual([]); // the hall config always comes after the welcome
    [a, b, lurker].forEach((c) => c.ws.close());
  });
});

describe('admin', () => {
  it('only the right password can change the hall config, and everyone receives it', async () => {
    const a = client('adm1');
    const b = client('adm2');
    await Promise.all([a.open, b.open]);
    a.send({ t: 'hello', name: 'A', outfit: 0 });
    b.send({ t: 'hello', name: 'B', outfit: 0 });
    expect((await a.next('config')).cfg.items).toBeNull();
    await b.next('config');
    a.send({ t: 'config', cfg: { items: [] } });
    a.send({ t: 'admin', key: 'mal' });
    expect((await a.next('admin')).ok).toBe(false);
    a.send({ t: 'admin', key: 'secreto' });
    expect((await a.next('admin')).ok).toBe(true);
    const items = [{ id: 'planta-1', kind: 'planta', x: 1, z: 2, r: 0 }, { id: 'x', kind: 'bomba', x: 0, z: 0, r: 0 }, ...Array.from({ length: 150 }, (_, i) => ({ id: `silla-${i}`, kind: 'silla', x: i / 10, z: -3, r: 0 }))];
    a.send({ t: 'config', cfg: { items, acts: { 'pool-1': { state: 'closed', name: 'Mesa VIP' } }, lighting: { ambience: 'fiesta' } } });
    const got = await b.next('config'); // another room gets it too (a big config fits)
    expect(got.cfg.items?.map((d) => d.kind).slice(0, 2)).toEqual(['planta', 'silla']);
    expect(got.cfg.items).toHaveLength(151);
    expect(got.cfg.acts['pool-1']).toEqual({ state: 'closed', name: 'Mesa VIP' });
    expect(got.cfg.lighting.ambience).toBe('fiesta');
    a.ws.close();
    b.ws.close();
  });
});

describe('casino', () => {
  it('runs one set of tables per room: both players see the same roulette bets', async () => {
    const a = client('cas');
    const b = client('cas');
    await Promise.all([a.open, b.open]);
    a.send({ t: 'hello', name: 'Ana', outfit: 0 });
    b.send({ t: 'hello', name: 'Bea', outfit: 0 });
    await Promise.all([a.next('welcome'), b.next('welcome')]);
    a.send({ t: 'casino', act: { a: 'join', name: 'Ana', chips: 500 } });
    b.send({ t: 'casino', act: { a: 'join', name: 'Bea', chips: 2000 } });
    a.send({ t: 'casino', act: { a: 'rbet', kind: 'red', n: 0, amount: 100 } });
    for (;;) {
      const v = (await b.next('casino')).v;
      if (v.roulette.bets.length) {
        expect(v.roulette.bets[0]).toMatchObject({ name: 'Ana', kind: 'red', amount: 100 });
        expect(v.me.chips).toBe(2000);
        break;
      }
    }
    a.ws.close();
    b.ws.close();
  });
});
