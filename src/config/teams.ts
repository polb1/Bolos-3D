/** Team names and colours, in the reference's palette. */
export const TEAMS = [
  { name: 'Lima', color: '#d8f24a' },
  { name: 'Cian', color: '#6ee8fa' },
  { name: 'Oro', color: '#ffd23f' },
  { name: 'Coral', color: '#ff7a8a' },
] as const;

export const teamOf = (i: number | undefined) => TEAMS[(i ?? 0) % TEAMS.length];
