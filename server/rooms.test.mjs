import { describe, expect, it } from 'vitest';
import { addPlayer, bowlingOrder, cannotStart, cleanName, createRoom, makeCode, removePlayer, setTeam, setTeams } from './rooms.mjs';

const room = (n) => {
  const r = createRoom('ABCDE', { id: 'p0', name: 'P0' });
  for (let i = 1; i < n; i++) addPlayer(r, { id: `p${i}`, name: `P${i}` });
  return r;
};

describe('rooms', () => {
  it('codes avoid ambiguous characters and taken codes', () => {
    const code = makeCode(new Set());
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
    let calls = 0;
    const seq = () => (calls++ < 5 ? 0 : 0.5);
    expect(makeCode(new Set(['AAAAA']), seq)).not.toBe('AAAAA');
  });

  it('auto-balances teams on join (4v4)', () => {
    const r = room(8);
    const counts = [0, 1].map((t) => r.players.filter((p) => p.team === t).length);
    expect(counts).toEqual([4, 4]);
  });

  it('bowling order alternates teams', () => {
    const r = room(5); // 3 v 2
    expect(bowlingOrder(r).map((p) => p.team)).toEqual([0, 1, 0, 1, 0]);
  });

  it('supports more teams and moves players off removed teams', () => {
    const r = room(6);
    setTeams(r, 3);
    setTeam(r, 'p5', 2);
    expect(r.players.find((p) => p.id === 'p5').team).toBe(2);
    setTeams(r, 2);
    expect(r.players.every((p) => p.team < 2)).toBe(true);
    setTeams(r, 99);
    expect(r.teams).toBe(4);
  });

  it('needs two teams with players to start', () => {
    const r = room(1);
    expect(cannotStart(r)).toBeTruthy();
    addPlayer(r, { id: 'x', name: 'X' });
    expect(cannotStart(r)).toBeNull();
    setTeam(r, 'x', 0);
    expect(cannotStart(r)).toBeTruthy();
  });

  it('caps the room and locks it once playing', () => {
    const r = room(16);
    expect(addPlayer(r, { id: 'late', name: 'L' })).toBeTruthy();
    const s = room(2);
    s.state = 'playing';
    expect(addPlayer(s, { id: 'late', name: 'L' })).toBeTruthy();
  });

  it('host passes on when the host leaves', () => {
    const r = room(3);
    removePlayer(r, 'p0');
    expect(r.hostId).toBe('p1');
  });

  it('cleans names', () => {
    expect(cleanName('  Ana   María  ')).toBe('Ana María');
    expect(cleanName('')).toBe('Jugador');
    expect(cleanName('x'.repeat(40))).toHaveLength(14);
  });
});
