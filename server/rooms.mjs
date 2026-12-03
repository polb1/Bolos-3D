// Room and team bookkeeping, free of any networking so it can be unit-tested.

export const MAX_PLAYERS = 16;
export const MIN_TEAMS = 2;
export const MAX_TEAMS = 4;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I

export function makeCode(taken, random = Math.random) {
  for (;;) {
    let code = '';
    for (let i = 0; i < 5; i++) code += CODE_CHARS[Math.floor(random() * CODE_CHARS.length)];
    if (!taken.has(code)) return code;
  }
}

export function cleanName(name) {
  const n = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 14);
  return n || 'Jugador';
}

export function createRoom(code, host) {
  return { code, hostId: host.id, teams: 2, state: 'lobby', seed: 0, players: [{ ...host, team: 0 }] };
}

/** New players go to the team with fewest members. */
export function smallestTeam(room) {
  const counts = Array.from({ length: room.teams }, (_, t) => room.players.filter((p) => p.team === t).length);
  return counts.indexOf(Math.min(...counts));
}

export function addPlayer(room, player) {
  if (room.state !== 'lobby') return 'La partida ya ha empezado';
  if (room.players.length >= MAX_PLAYERS) return 'La sala está llena';
  room.players.push({ ...player, team: smallestTeam(room) });
  return null;
}

export function removePlayer(room, id) {
  room.players = room.players.filter((p) => p.id !== id);
  if (room.hostId === id && room.players.length) room.hostId = room.players[0].id;
}

export function setTeams(room, n) {
  room.teams = Math.max(MIN_TEAMS, Math.min(MAX_TEAMS, Math.round(n)));
  for (const p of room.players) if (p.team >= room.teams) p.team = smallestTeam(room);
}

export function setTeam(room, id, team) {
  const p = room.players.find((q) => q.id === id);
  if (p && team >= 0 && team < room.teams) p.team = team;
}

/** Why the room can't start yet, or null. */
export function cannotStart(room) {
  const used = new Set(room.players.map((p) => p.team));
  if (room.players.length < 2) return 'Hacen falta al menos 2 jugadores';
  if (used.size < 2) return 'Hacen falta al menos 2 equipos con jugadores';
  return null;
}

/**
 * Bowling order for team play: first bowler of each team, then the second of
 * each team, and so on (A1, B1, A2, B2…). Each bowler plays a full game.
 */
export function bowlingOrder(room) {
  const byTeam = Array.from({ length: room.teams }, (_, t) => room.players.filter((p) => p.team === t));
  const order = [];
  const longest = Math.max(...byTeam.map((t) => t.length));
  for (let i = 0; i < longest; i++) for (const team of byTeam) if (team[i]) order.push(team[i]);
  return order;
}

/** What every client is allowed to see about the room. */
export function publicRoom(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    teams: room.teams,
    state: room.state,
    players: room.players.map(({ id, name, team }) => ({ id, name, team })),
  };
}
