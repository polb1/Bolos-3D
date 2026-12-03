// Bolera 3D room server: serves the built site and relays room/turn messages over WebSocket.
// Run with `npm start` (after `npm run build`); in development Vite proxies /ws here.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import {
  addPlayer,
  bowlingOrder,
  cannotStart,
  cleanName,
  createRoom,
  makeCode,
  publicRoom,
  removePlayer,
  setTeam,
  setTeams,
} from './rooms.mjs';
// Shared TypeScript game logic (run with tsx): the same casino room the browser uses for solo play.
import { CasinoRoom } from '../src/casino/online/CasinoRoom.ts';
import { START_BALANCE } from '../src/casino/online/types.ts';

const PORT = Number(process.env.PORT) || 8787;
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
};

const http = createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200).end('ok');
    return;
  }
  const path = normalize(decodeURIComponent((req.url ?? '/').split('?')[0])).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST, path);
  if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  if (!existsSync(file)) {
    res.writeHead(404).end('Ejecuta "npm run build" antes de "npm start".');
    return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});

const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 64 * 1024 });
/** @type {Map<string, ReturnType<typeof createRoom>>} */
const rooms = new Map();
const sockets = new Map(); // player id → socket
/** @type {Map<string, CasinoRoom>} */
const casinos = new Map();
const takenCodes = () => new Set([...rooms.keys(), ...casinos.keys()]);

function openCasino(code) {
  const casino = new CasinoRoom({
    code,
    onChange: () => {
      for (const id of casino.players.keys()) {
        const ws = sockets.get(id);
        if (ws) send(ws, { t: 'c.view', view: casino.view(id) });
      }
    },
    onPrivate: (id, msg) => send(sockets.get(id), msg),
  });
  casinos.set(code, casino);
  return casino;
}

function send(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function broadcast(room, msg, exceptId) {
  for (const p of room.players) if (p.id !== exceptId) send(sockets.get(p.id), msg);
}

function syncRoom(room) {
  broadcast(room, { t: 'room', room: publicRoom(room) });
}

wss.on('connection', (ws) => {
  const id = randomUUID();
  sockets.set(id, ws);
  let room = null;
  let casino = null;
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));

  const leave = () => {
    if (!room) return;
    const r = room;
    room = null;
    removePlayer(r, id);
    if (!r.players.length) {
      rooms.delete(r.code);
      return;
    }
    if (r.state === 'playing') broadcast(r, { t: 'left', id });
    syncRoom(r);
  };

  const leaveCasino = () => {
    if (!casino) return;
    const c = casino;
    casino = null;
    c.removePlayer(id);
    if (!c.humanCount) {
      c.dispose();
      for (const [code, x] of casinos) if (x === c) casinos.delete(code);
    }
  };

  ws.on('message', (raw) => {
    let m;
    try {
      m = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (typeof m?.t === 'string' && m.t.startsWith('c.')) {
      if (m.t === 'c.create') {
        leaveCasino();
        const code = makeCode(takenCodes());
        casino = openCasino(code);
        send(ws, { t: 'c.joined', you: id, code });
        casino.addPlayer(id, cleanName(m.name), START_BALANCE);
      } else if (m.t === 'c.join') {
        const target = casinos.get(String(m.code ?? '').toUpperCase().trim());
        if (!target) return send(ws, { t: 'c.error', msg: 'No existe ningún casino con ese código' });
        if (target.humanCount >= 16) return send(ws, { t: 'c.error', msg: 'El casino está lleno' });
        if (target === casino) return;
        leaveCasino();
        casino = target;
        send(ws, { t: 'c.joined', you: id, code: String(m.code).toUpperCase().trim() });
        casino.addPlayer(id, cleanName(m.name), START_BALANCE);
      } else if (m.t === 'c.leave') leaveCasino();
      else if (casino) casino.handle(id, m);
      return;
    }
    const isHost = room && room.hostId === id;
    switch (m.t) {
      case 'create': {
        leave();
        const code = makeCode(takenCodes());
        room = createRoom(code, { id, name: cleanName(m.name) });
        rooms.set(code, room);
        send(ws, { t: 'joined', you: id, room: publicRoom(room) });
        break;
      }
      case 'join': {
        const target = rooms.get(String(m.code ?? '').toUpperCase().trim());
        if (!target) return send(ws, { t: 'error', msg: 'No existe ninguna sala con ese código' });
        if (target === room) return;
        const err = addPlayer(target, { id, name: cleanName(m.name) });
        if (err) return send(ws, { t: 'error', msg: err });
        leave();
        room = target;
        send(ws, { t: 'joined', you: id, room: publicRoom(room) });
        syncRoom(room);
        break;
      }
      case 'name':
        if (room) {
          const p = room.players.find((q) => q.id === id);
          if (p) p.name = cleanName(m.name);
          syncRoom(room);
        }
        break;
      case 'team':
        if (room?.state === 'lobby') {
          setTeam(room, id, Number(m.team));
          syncRoom(room);
        }
        break;
      case 'teams':
        if (isHost && room.state === 'lobby') {
          setTeams(room, Number(m.n));
          syncRoom(room);
        }
        break;
      case 'start': {
        if (!isHost || room.state !== 'lobby') return;
        const err = cannotStart(room);
        if (err) return send(ws, { t: 'error', msg: err });
        room.state = 'playing';
        room.seed = Math.floor(Math.random() * 2 ** 31);
        const order = bowlingOrder(room).map(({ id: pid, name, team }) => ({ id: pid, name, team }));
        syncRoom(room);
        broadcast(room, { t: 'start', seed: room.seed, teams: room.teams, players: order });
        break;
      }
      // Turn traffic is relayed as-is; the bowler's client is the authority for its own throw.
      case 'throw':
      case 'result':
        if (room?.state === 'playing') broadcast(room, { t: m.t, from: id, data: m.data }, id);
        break;
      case 'lobby':
        if (isHost && room.state === 'playing') {
          room.state = 'lobby';
          syncRoom(room);
        }
        break;
      case 'leave':
        leave();
        break;
    }
  });

  ws.on('close', () => {
    leave();
    leaveCasino();
    sockets.delete(id);
  });
});

// Drop dead connections so their seats free up.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 15000);

http.listen(PORT, () => console.log(`Bolera 3D: http://localhost:${PORT} (salas en /ws)`));
