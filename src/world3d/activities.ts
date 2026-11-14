import type { Place } from '../world/worldStore';
import { ADMIN_PANEL, DEFAULT_CONFIG, deriveActivities, hockeySpots, itemsOf, type ActState, type HallConfig } from './layout';

/** A circle at one end of an air hockey table: blue = home (hosts the match), red = visitor. */
export interface Spot {
  key: string;
  table: number;
  side: 'blue' | 'red';
  x: number;
  z: number;
}

export const SPOT_R = 0.55;
/** Online air hockey circles; they follow the first two tables (refilled by `setLayout`). */
export const SPOTS: Spot[] = [];

export const spotAt = (x: number, z: number) => SPOTS.find((s) => Math.hypot(s.x - x, s.z - z) <= SPOT_R) ?? null;

/** Something the player can walk up to and use. */
export interface Activity {
  id: string;
  name: string;
  /** Where the player must stand (floor x, z). */
  x: number;
  z: number;
  radius: number;
  /** Layer to switch to; null for the owner's panel. */
  place: Place | null;
  color: string;
  state: ActState;
}

/** The owner's panel by the door: opens the admin login. */
export const ADMIN_ID = 'admin';
const ADMIN_ACT: Activity = { id: ADMIN_ID, name: 'Administración', x: ADMIN_PANEL.x, z: ADMIN_PANEL.z - 0.9, radius: 0.9, place: null, color: '#c9a46a', state: 'open' };

/**
 * The 3D hall's interactive spots, derived from the layout: every game item has its own,
 * so moving a table moves its spot. Refilled in place by `setLayout`.
 */
export const ACTIVITIES: Activity[] = [];

/** Recomputes the activities and air hockey circles from a hall config. */
export function setLayout(cfg: HallConfig) {
  const items = itemsOf(cfg);
  ACTIVITIES.length = 0;
  ACTIVITIES.push(ADMIN_ACT, ...deriveActivities(items, cfg.acts));
  SPOTS.length = 0;
  SPOTS.push(...hockeySpots(items));
}
setLayout(DEFAULT_CONFIG);

/** Closest activity whose radius contains the point, or null ("off" games are invisible). */
export function nearestActivity(x: number, z: number): Activity | null {
  let best: Activity | null = null;
  let bestD = Infinity;
  for (const a of ACTIVITIES) {
    if (a.state === 'off') continue;
    const d = Math.hypot(a.x - x, a.z - z);
    if (d <= a.radius && d < bestD) {
      best = a;
      bestD = d;
    }
  }
  return best;
}
