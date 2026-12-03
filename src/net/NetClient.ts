import type { CasinoClientMessage, CasinoServerMessage } from '../casino/online/types';
import type { ClientMessage, ServerMessage } from './protocol';

type Handler = (m: ServerMessage | CasinoServerMessage) => void;

/** Thin WebSocket wrapper for the room server (same host, path /ws). */
export class NetClient {
  private ws: WebSocket | null = null;
  private handler: Handler | null = null;
  private onClose: (() => void) | null = null;

  get connected() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  connect(handler: Handler, onClose: () => void): Promise<void> {
    this.handler = handler;
    this.onClose = onClose;
    if (this.connected) return Promise.resolve();
    const url = import.meta.env.VITE_ROOM_SERVER ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error('No se pudo conectar con el servidor de salas'));
      ws.onmessage = (e) => {
        try {
          this.handler?.(JSON.parse(String(e.data)) as ServerMessage);
        } catch (err) {
          console.error(err);
        }
      };
      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
          this.onClose?.();
        }
      };
    });
  }

  send(m: ClientMessage | CasinoClientMessage) {
    if (this.connected) this.ws!.send(JSON.stringify(m));
  }

  /** Leaves the room and closes the socket without triggering the "connection lost" path. */
  disconnect() {
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'leave' } satisfies ClientMessage));
      ws.close();
    }
  }
}

export const net = new NetClient();
