import { create } from 'zustand';
import { net } from '../../net/client';
import { storage } from '../../utils/storage';
import { Casino, START_CHIPS, type CasinoAction, type CasinoView } from './engine';

export type Station = 'lobby' | 'roulette' | 'blackjack' | 'poker' | 'horses' | 'slots';
export const STATIONS: Array<[Station, string]> = [
  ['roulette', 'Ruleta'],
  ['blackjack', 'Blackjack'],
  ['poker', 'Póker'],
  ['horses', 'Carreras'],
  ['slots', 'Tragaperras'],
];

interface CasinoState {
  view: CasinoView | null;
  /** performance.now() when the view arrived (timers count down from there). */
  at: number;
  station: Station;
  /** Chip value used for the next bet. */
  chip: number;
  online: boolean;
  set(p: Partial<Omit<CasinoState, 'set'>>): void;
}
export const useCasinoStore = create<CasinoState>((set) => ({ view: null, at: 0, station: 'lobby', chip: 50, online: false, set: (p) => set(p) }));

/** Milliseconds left on a table timer, counted down locally since the view arrived. */
export const leftNow = (left: number, at: number) => Math.max(0, left - (performance.now() - at));

const WALLET = 'casino.chips';
const ME = 'yo';

/**
 * Talks to the tables: the room server when online (shared with everyone in the room),
 * otherwise a casino running in this browser (bots at the poker table, nobody else).
 */
class CasinoConn {
  private local: Casino | null = null;
  private timer = 0;

  private got = (v: CasinoView) => {
    useCasinoStore.setState({ view: v, at: performance.now() });
    const mine = v.poker.seats.find((s) => s?.id === v.me.id);
    storage.set(WALLET, v.me.chips + (mine?.stack ?? 0)); // what you take home if you close the tab
  };

  enter(name: string) {
    this.leave();
    const saved = storage.getRaw<unknown>(WALLET, START_CHIPS);
    const chips = typeof saved === 'number' && Number.isFinite(saved) && saved >= 0 ? Math.floor(saved) : START_CHIPS;
    const online = net.online;
    useCasinoStore.setState({ view: null, online, station: 'lobby' });
    if (online) {
      net.casinoListener = this.got;
      net.sendCasino({ a: 'join', name, chips });
    } else {
      this.local = new Casino(Date.now());
      this.local.act(ME, { a: 'join', name, chips }, Date.now());
      this.timer = window.setInterval(() => this.pump(), 250);
      this.pump();
    }
  }

  private pump() {
    const k = this.local;
    if (!k) return;
    const now = Date.now();
    k.tick(now);
    if (k.dirty) (k.dirty = false), this.got(k.view(ME, now));
  }

  act(a: CasinoAction) {
    if (this.local) {
      this.local.act(ME, a, Date.now());
      this.pump();
    } else net.sendCasino(a);
  }

  leave() {
    if (this.local) this.local.act(ME, { a: 'leave' }, Date.now());
    else if (net.casinoListener) net.sendCasino({ a: 'leave' });
    net.casinoListener = null;
    clearInterval(this.timer);
    this.local = null;
  }
}

export const casino = new CasinoConn();
