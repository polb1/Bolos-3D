import { create } from 'zustand';
import { storage } from '../utils/storage';

/** Play credits only: no real money. The balance can always be topped up. */
export const START_CREDITS = 10_000;
export const REFILL = 10_000;

interface Saved {
  credits: number;
  biggestWin: number;
  wagered: number;
}

interface CasinoState extends Saved {
  /** Last change, for the floating "+120" / "−50" feedback. */
  delta: { id: number; amount: number } | null;
  /** Takes a stake; false if there aren't enough credits. */
  bet(amount: number): boolean;
  /** Pays out a return (stake included). */
  pay(amount: number, stake?: number): void;
  refill(): void;
}

let deltaId = 0;
const saved = storage.get<Saved>('casino', { credits: START_CREDITS, biggestWin: 0, wagered: 0 });

export const useCasinoStore = create<CasinoState>((set, get) => {
  const save = () => {
    const { credits, biggestWin, wagered } = get();
    storage.set('casino', { credits, biggestWin, wagered });
  };
  return {
    ...saved,
    delta: null,
    bet: (amount) => {
      if (amount <= 0 || amount > get().credits) return false;
      set({ credits: get().credits - amount, wagered: get().wagered + amount, delta: { id: ++deltaId, amount: -amount } });
      save();
      return true;
    },
    pay: (amount, stake = 0) => {
      if (amount <= 0) return;
      set({
        credits: get().credits + amount,
        biggestWin: Math.max(get().biggestWin, amount - stake),
        delta: { id: ++deltaId, amount },
      });
      save();
    },
    refill: () => {
      set({ credits: get().credits + REFILL, delta: { id: ++deltaId, amount: REFILL } });
      save();
    },
  };
});

export const fmt = (n: number) => Math.round(n).toLocaleString('es-ES');
