/**
 * Room server for the online hall: everyone who opens the game with the same
 * `?sala=` (default "local") shares one room, sees the others walk around and
 * can exchange minigame messages. It only relays validated state; it runs no game logic.
 *
 * Run: npm run server   (PORT env, default 8787)
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { scryptSync, timingSafeEqual } from 'node:crypto';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { Casino } from '../src/games/casino/engine.ts';
import { cleanRoom, DEFAULT_CONFIG, MAX_CONFIG_BYTES, MAX_PLAYERS, parseClient, parseConfig, type HallConfig, type Peer, type ServerMsg } from '../src/net/protocol.ts';

interface Client {
  ws: WebSocket;
  peer: Peer | null; // null until it says hello
  room: string;
  /** Messages in the current one-second window (simple flood guard). */
  burst: number;
  /** Answered the last keepalive ping. */
  alive: boolean;
  /** Logged in with the admin password, and failed attempts so far. */
  admin: boolean;
  tries: number;
  /** Inside the casino (gets its table views). */
  casino: boolean;
}

/** The owner's password, stored only as a salted scrypt hash (the repo is public). */
const ADMIN_SALT = '2fbfce60829369f477187b4abce39cc5';
const ADMIN_HASH = Buffer.from('17a72a6939a63787789a41cdfd0e3cbed55b3c635cb80bb8a6df0dfbbc1bd9af', 'hex');

/** Constant-time password check: the owner's password, or ADMIN_PASSWORD when the host sets one. */
function isAdminKey(key: string, pass = process.env.ADMIN_PASSWORD ?? '') {
  if (typeof key !== 'string' || key.length > 128) return false;
  const a = Buffer.from(key);
  const b = Buffer.from(pass);
  if (pass.length > 0 && a.length === b.length && timingSafeEqual(a, b)) return true;
  return timingSafeEqual(scryptSync(key, ADMIN_SALT, 32, { N: 16384 }), ADMIN_HASH);
}

const MAX_PER_SECOND = 90; // online air hockey sends ~30 state updates/s on top of hall moves

const DIST = join(import.meta.dirname, '..', 'dist');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.avif': 'image/avif',
};

/** Serves the built game (dist/) so one host gives both the page and the room on the same domain. */
const serveStatic = async (req: IncomingMessage, res: ServerResponse) => {
  let path: string;
  try {
    path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  } catch {
    return res.writeHead(400).end();
  }
  const file = normalize(join(DIST, path === '/' ? 'index.html' : path));
  if (!file.startsWith(DIST + sep)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    const cache = file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': cache }).end(body);
  } catch {
    res.writeHead(404).end('No encontrado (¿has hecho npm run build?)');
  }
};

export function startServer(port = 8787, configFile = process.env.CONFIG_FILE ?? join(import.meta.dirname, '..', 'data', 'hall-config.json')) {
  // The admin's hall config, shared by every room; kept on disk so a restart keeps it.
  let config: HallConfig = DEFAULT_CONFIG;
  try {
    config = parseConfig(JSON.parse(readFileSync(configFile, 'utf8')));
  } catch {
    /* first run: defaults */
  }
  const saveConfig = () => mkdir(dirname(configFile), { recursive: true }).then(() => writeFile(configFile, JSON.stringify(config))).catch((e) => console.error('No se pudo guardar la configuración', e));
  const rooms = new Map<string, Set<Client>>();
  // One casino per room, run here so nobody can fake a card or a result.
  const casinos = new Map<string, Casino>();
  const server = createServer(serveStatic);
  const wss = new WebSocketServer({ server, maxPayload: MAX_CONFIG_BYTES });
  server.listen(port);
  let nextId = 1;

  const send = (c: Client, m: ServerMsg) => c.ws.readyState === c.ws.OPEN && c.ws.send(JSON.stringify(m));
  const others = (c: Client) => [...(rooms.get(c.room) ?? [])].filter((o) => o !== c && o.peer);
  const broadcast = (c: Client, m: ServerMsg) => others(c).forEach((o) => send(o, m));

  const timer = setInterval(() => rooms.forEach((set) => set.forEach((c) => (c.burst = 0))), 1000);
  // Keepalive: proxies drop idle sockets, and a phone that lost signal must free its seat.
  const casinoTick = setInterval(() => {
    const now = Date.now();
    casinos.forEach((k, room) => {
      k.tick(now);
      if (!k.dirty) return;
      k.dirty = false;
      rooms.get(room)?.forEach((c) => c.casino && c.peer && send(c, { t: 'casino', v: k.view(c.peer.id, now) }));
    });
  }, 250);
  const ping = setInterval(() => rooms.forEach((set) => set.forEach((c) => (c.alive ? ((c.alive = false), c.ws.ping()) : c.ws.terminate()))), 20000);

  wss.on('connection', (ws, req) => {
    const room = cleanRoom(new URL(req.url ?? '/', 'http://x').searchParams.get('sala'));
    const set = rooms.get(room) ?? new Set<Client>();
    if (set.size >= MAX_PLAYERS) {
      ws.send(JSON.stringify({ t: 'full' } satisfies ServerMsg));
      ws.close();
      return;
    }
    rooms.set(room, set);
    const c: Client = { ws, peer: null, room, burst: 0, alive: true, admin: false, tries: 0, casino: false };
    set.add(c);
    ws.on('pong', () => (c.alive = true));

    ws.on('message', (buf) => {
      if (++c.burst > MAX_PER_SECOND) return;
      const m = parseClient(buf.toString());
      if (!m) return;
      if (m.t === 'hello') {
        if (c.peer) return;
        c.peer = { id: `p${nextId++}`, name: m.name, outfit: m.outfit, x: 21.5, y: 27.2, dir: 3, moving: false, place: 'world' };
        send(c, { t: 'welcome', id: c.peer.id, room, peers: others(c).map((o) => o.peer!) });
        broadcast(c, { t: 'join', peer: c.peer });
        send(c, { t: 'config', cfg: config });
      } else if (!c.peer) return;
      else if (m.t === 'pos') {
        const { t: _, ...pos } = m;
        Object.assign(c.peer, pos);
        broadcast(c, { t: 'pos', id: c.peer.id, ...pos });
      } else if (m.t === 'game') broadcast(c, { t: 'game', id: c.peer.id, data: m.data });
      else if (m.t === 'admin') {
        // A few tries per connection: guessing means reconnecting each time.
        c.admin = ++c.tries <= 5 && isAdminKey(m.key);
        send(c, { t: 'admin', ok: c.admin });
      } else if (m.t === 'casino') {
        let k = casinos.get(room);
        if (!k) casinos.set(room, (k = new Casino(Date.now())));
        if (m.act.a === 'join') c.casino = true;
        k.act(c.peer.id, m.act, Date.now());
        if (m.act.a === 'leave') c.casino = false;
      } else if (m.t === 'config' && c.admin) {
        config = m.cfg;
        void saveConfig();
        rooms.forEach((set) => set.forEach((o) => o.peer && send(o, { t: 'config', cfg: config })));
      }
    });

    ws.on('close', () => {
      set.delete(c);
      if (c.peer) broadcast(c, { t: 'leave', id: c.peer.id });
      if (c.peer && c.casino) casinos.get(room)?.act(c.peer.id, { a: 'leave' }, Date.now());
      if (!set.size) rooms.delete(room), casinos.delete(room);
    });
    ws.on('error', () => ws.close());
  });

  return {
    wss,
    rooms,
    close: () =>
      new Promise<void>((done) => {
        clearInterval(timer);
        clearInterval(ping);
        clearInterval(casinoTick);
        wss.clients.forEach((ws) => ws.terminate());
        wss.close(() => server.close(() => done()));
      }),
  };
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const port = Number(process.env.PORT) || 8787;
  startServer(port);
  console.log(`Sala online escuchando en ws://localhost:${port}  (?sala=nombre para salas distintas)`);
}
