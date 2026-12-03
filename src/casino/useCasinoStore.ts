import { create } from 'zustand';
import { net } from '../net/NetClient';
import { storage } from '../utils/storage';
import { CasinoRoom } from './online/CasinoRoom';
import { START_BALANCE, type CasinoAction, type CasinoServerMessage, type CasinoView } from './online/types';
import type { SpinResult } from './slots';

/**
 * Casino session. Solo play runs a CasinoRoom in the browser (balance kept in
 * localStorage); with friends the same room runs on the server. The UI only
 * reads `view` and calls `send`, so every table works the same in both modes.
 */
export interface SlotOutcome {
  id: number;
  machine: string;
  result: SpinResult;
  bet: number;
}

interface CasinoState {
  mode: 'local' | 'online';
  view: CasinoView | null;
  /** serverTime − localTime, for countdowns and synced animations. */
  offset: number;
  slot: SlotOutcome | null;
  connecting: boolean;
  error: string | null;
  start(): void;
  send(a: CasinoAction): void;
  createOnline(name: string): Promise<void>;
  joinOnline(code: string, name: string): Promise<void>;
  leaveOnline(): void;
}

const LOCAL_ID = 'yo';
let local: CasinoRoom | null = null;
let slotId = 0;

export const serverNow = () => Date.now() + useCasinoStore.getState().offset;

function setView(view: CasinoView) {
  useCasinoStore.setState({ view, offset: view.now - Date.now() });
}

function startLocal(name: string) {
  local?.dispose();
  const saved = storage.get('casino', { credits: START_BALANCE });
  const room = new CasinoRoom({
    code: null,
    onChange: () => {
      // A solo room that's been replaced (e.g. by going online) must not overwrite the view.
      if (local !== room || useCasinoStore.getState().mode !== 'local') return;
      const v = room.view(LOCAL_ID);
      setView(v);
      const me = v.players.find((p) => p.id === LOCAL_ID);
      // Chips sitting at the poker table still belong to you.
      const atPoker = v.poker.seats.find((s) => s.id === LOCAL_ID)?.stack ?? 0;
      if (me) storage.set('casino', { credits: me.balance + atPoker });
    },
    onPrivate: (_id, msg) => {
      if (local !== room) return;
      const m = msg as Extract<CasinoServerMessage, { t: 'c.slotres' }>;
      useCasinoStore.setState({ slot: { id: ++slotId, machine: m.machine, result: m.result, bet: m.bet } });
    },
  });
  local = room;
  room.addPlayer(LOCAL_ID, name, saved.credits);
}

function onServer(m: CasinoServerMessage | { t: string }) {
  if (!m.t.startsWith('c.')) return;
  const s = useCasinoStore.getState();
  switch (m.t) {
    case 'c.joined':
      // Stop the solo room: its timers (e.g. bots finishing a hand) must not touch the online view.
      local?.dispose();
      local = null;
      useCasinoStore.setState({ connecting: false, error: null, mode: 'online', slot: null });
      break;
    case 'c.view':
      if (s.mode === 'online') setView((m as Extract<CasinoServerMessage, { t: 'c.view' }>).view);
      break;
    case 'c.slotres': {
      const r = m as Extract<CasinoServerMessage, { t: 'c.slotres' }>;
      useCasinoStore.setState({ slot: { id: ++slotId, machine: r.machine, result: r.result, bet: r.bet } });
      break;
    }
    case 'c.error':
      useCasinoStore.setState({ connecting: false, error: (m as Extract<CasinoServerMessage, { t: 'c.error' }>).msg });
      break;
  }
}

function lost() {
  if (useCasinoStore.getState().mode !== 'online') return;
  useCasinoStore.setState({ mode: 'local', error: 'Se ha perdido la conexión con el casino' });
  startLocal('Tú');
}

async function connect(): Promise<boolean> {
  useCasinoStore.setState({ connecting: true, error: null });
  try {
    await net.connect(onServer, lost);
    return true;
  } catch (e) {
    useCasinoStore.setState({ connecting: false, error: (e as Error).message });
    return false;
  }
}

export const useCasinoStore = create<CasinoState>((set, get) => ({
  mode: 'local',
  view: null,
  offset: 0,
  slot: null,
  connecting: false,
  error: null,
  start: () => {
    if (!get().view) startLocal('Tú');
  },
  send: (a) => {
    if (get().mode === 'online') net.send(a);
    else local?.handle(LOCAL_ID, a);
  },
  createOnline: async (name) => {
    if (await connect()) net.send({ t: 'c.create', name });
  },
  joinOnline: async (code, name) => {
    if (await connect()) net.send({ t: 'c.join', code, name });
  },
  leaveOnline: () => {
    net.disconnect();
    set({ mode: 'local', view: null, slot: null });
    startLocal('Tú');
  },
}));

/** Your own entry in the current view. */
export function useMe() {
  return useCasinoStore((s) => s.view?.players.find((p) => p.id === s.view?.you) ?? null);
}

export const fmt = (n: number) => Math.round(n).toLocaleString('es-ES');
