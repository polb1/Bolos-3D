import { gameRef } from '../game/instance';
import { useGameStore } from '../store/useGameStore';
import { net } from './NetClient';
import type { ServerMessage } from './protocol';

/** Routes server messages to the store (lobby) and the game (turns). */
function handle(raw: ServerMessage | { t: string }) {
  if (raw.t.startsWith('c.')) return; // casino messages are handled by the casino store
  const m = raw as ServerMessage;
  const st = useGameStore.getState();
  switch (m.t) {
    case 'joined':
      st.setOnline({ you: m.you, room: m.room, error: null, connecting: false, inMatch: false });
      st.setScreen('lobby');
      break;
    case 'room': {
      st.setOnline({ room: m.room });
      // The host took everyone back to the room after a match.
      if (m.room.state === 'lobby' && st.online?.inMatch) {
        st.setOnline({ inMatch: false });
        gameRef.current?.toLobby();
      }
      break;
    }
    case 'start':
      gameRef.current?.startOnline(m.seed, m.players);
      break;
    case 'throw':
      gameRef.current?.remoteThrow(m.data);
      break;
    case 'result':
      gameRef.current?.remoteResult(m.data);
      break;
    case 'left':
      gameRef.current?.playerLeft(m.id);
      break;
    case 'error':
      st.setOnline({ error: m.msg, connecting: false });
      break;
  }
}

function lost() {
  const st = useGameStore.getState();
  if (!st.online) return;
  gameRef.current?.quitToMenu();
  useGameStore.getState().setOnline({ error: 'Se ha perdido la conexión con la sala', connecting: false });
  useGameStore.getState().setScreen('online');
}

async function connect(): Promise<boolean> {
  const st = useGameStore.getState();
  st.setOnline({ connecting: true, error: null });
  try {
    await net.connect(handle, lost);
    return true;
  } catch (e) {
    st.setOnline({ connecting: false, error: (e as Error).message });
    return false;
  }
}

export async function createRoom(name: string) {
  if (await connect()) net.send({ t: 'create', name });
}

export async function joinRoom(code: string, name: string) {
  if (await connect()) net.send({ t: 'join', code, name });
}

export function leaveRoom() {
  net.disconnect();
  useGameStore.getState().setOnline(null);
  useGameStore.getState().setScreen('menu');
}
