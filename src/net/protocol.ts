/** Messages exchanged with server/index.mjs. */

export interface RoomPlayer {
  id: string;
  name: string;
  team: number;
}

export interface PublicRoom {
  code: string;
  hostId: string;
  teams: number;
  state: 'lobby' | 'playing';
  players: RoomPlayer[];
}

/** The bowler's actual delivery, sent so everyone sees the same ball roll. */
export interface ThrowData {
  x: number;
  z: number;
  angle: number;
  speed: number;
  spin: number;
  mass: number;
}

/** The bowler's verdict for the delivery: the score comes from their simulation. */
export interface ResultData {
  pins: number;
  foul: boolean;
  gutter: boolean;
  standing: Array<{ index: number; x: number; z: number }>;
  wobbled: number[];
}

export type ServerMessage =
  | { t: 'joined'; you: string; room: PublicRoom }
  | { t: 'room'; room: PublicRoom }
  | { t: 'start'; seed: number; teams: number; players: RoomPlayer[] }
  | { t: 'throw'; from: string; data: ThrowData }
  | { t: 'result'; from: string; data: ResultData }
  | { t: 'left'; id: string }
  | { t: 'error'; msg: string };

export type ClientMessage =
  | { t: 'create'; name: string }
  | { t: 'join'; code: string; name: string }
  | { t: 'name'; name: string }
  | { t: 'team'; team: number }
  | { t: 'teams'; n: number }
  | { t: 'start' }
  | { t: 'throw'; data: ThrowData }
  | { t: 'result'; data: ResultData }
  | { t: 'lobby' }
  | { t: 'leave' };
