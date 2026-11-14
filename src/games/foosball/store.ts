import { create } from 'zustand';
import { storage } from '../../utils/storage';

export type FoosScreen = 'menu' | 'controls' | 'playing' | 'paused' | 'end';
export type FoosCam = 'jugador' | 'lateral' | 'cenital';

/** Settings kept between visits. */
interface Prefs {
  level: number;
  goalsToWin: number;
  /** Mouse / finger sensitivity, 0.5…2. */
  sens: number;
  /** Rods you are not using follow the ball on their own to block (they never shoot). */
  assist: boolean;
  cam: FoosCam;
}
const PREFS = 'foos.prefs';
const saved = storage.get<Prefs>(PREFS, { level: 1, goalsToWin: 5, sens: 1, assist: true, cam: 'jugador' });

interface FoosState extends Prefs {
  screen: FoosScreen;
  score: [number, number];
  /** Match time in seconds (stops while paused and after goals). */
  time: number;
  /** Index (0…3) of the rod you control: goalie, defence, midfield, attack. */
  active: number;
  /** Rod picked by hand (stays) or by the game (follows the ball). */
  auto: boolean;
  banner: { text: string; mine: boolean; n: number } | null;
  result: string;
  set(p: Partial<Omit<FoosState, 'set' | 'setPref'>>): void;
  setPref(p: Partial<Prefs>): void;
}

export const useFoosStore = create<FoosState>((set, get) => ({
  ...saved,
  screen: 'menu',
  score: [0, 0],
  time: 0,
  active: 2,
  auto: true,
  banner: null,
  result: '',
  set: (p) => set(p),
  setPref: (p) => {
    set(p);
    const { level, goalsToWin, sens, assist, cam } = get();
    storage.set(PREFS, { level, goalsToWin, sens, assist, cam });
  },
}));

export const MY_RODS = [0, 1, 3, 5] as const;
export const MY_ROD_NAMES = ['Portero', 'Defensa', 'Medios', 'Delanteros'];
