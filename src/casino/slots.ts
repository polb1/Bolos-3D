import { cryptoRand, weighted, type Rand } from './rng';

/**
 * Slot machines on a virtual reel: every cell is drawn independently from the
 * machine's symbol weights, so the exact return-to-player can be computed.
 * Wins pay left to right along each payline (min. `minRun` matching symbols).
 */
export interface SlotSymbol {
  id: string;
  glyph: string;
  weight: number;
  /** pays[k] = line-bet multiplier for k matching symbols from the left. */
  pays: Record<number, number>;
}

export interface Machine {
  id: string;
  name: string;
  tagline: string;
  reels: number;
  rows: number;
  /** Each payline: the row index used on every reel. */
  lines: number[][];
  symbols: SlotSymbol[];
  accent: string;
}

const row = (r: number, reels: number) => Array(reels).fill(r);

export const MACHINES: Machine[] = [
  {
    id: 'frutas',
    name: 'Frutas Clásicas',
    tagline: '3 rodillos · 1 línea · cerezas que pagan solas',
    reels: 3,
    rows: 1,
    lines: [row(0, 3)],
    accent: '#ff7a8a',
    symbols: [
      { id: 'cereza', glyph: '🍒', weight: 10, pays: { 1: 1, 2: 2, 3: 10 } },
      { id: 'limon', glyph: '🍋', weight: 12, pays: { 3: 10 } },
      { id: 'naranja', glyph: '🍊', weight: 10, pays: { 3: 18 } },
      { id: 'uva', glyph: '🍇', weight: 7, pays: { 3: 32 } },
      { id: 'campana', glyph: '🔔', weight: 4, pays: { 3: 80 } },
      { id: 'siete', glyph: '7️⃣', weight: 2, pays: { 3: 450 } },
    ],
  },
  {
    id: 'diamantes',
    name: 'Diamantes',
    tagline: '3×3 · 5 líneas con diagonales',
    reels: 3,
    rows: 3,
    lines: [row(1, 3), row(0, 3), row(2, 3), [0, 1, 2], [2, 1, 0]],
    accent: '#6ee8fa',
    symbols: [
      { id: 'zafiro', glyph: '🔷', weight: 14, pays: { 3: 7 } },
      { id: 'esmeralda', glyph: '🟩', weight: 11, pays: { 3: 13 } },
      { id: 'rubi', glyph: '🔴', weight: 9, pays: { 3: 22 } },
      { id: 'corona', glyph: '👑', weight: 4, pays: { 3: 80 } },
      { id: 'diamante', glyph: '💎', weight: 2, pays: { 3: 450 } },
    ],
  },
  {
    id: 'neon',
    name: 'Lima Neón',
    tagline: '5×3 · 10 líneas · premios desde 3 iguales',
    reels: 5,
    rows: 3,
    lines: [
      row(1, 5), row(0, 5), row(2, 5),
      [0, 1, 2, 1, 0], [2, 1, 0, 1, 2],
      [0, 0, 1, 2, 2], [2, 2, 1, 0, 0],
      [1, 0, 0, 0, 1], [1, 2, 2, 2, 1],
      [0, 1, 1, 1, 0],
    ],
    accent: '#d8f24a',
    symbols: [
      { id: 'bolo', glyph: '🎳', weight: 16, pays: { 3: 6, 4: 20, 5: 60 } },
      { id: 'dado', glyph: '🎲', weight: 14, pays: { 3: 9, 4: 30, 5: 100 } },
      { id: 'trebol', glyph: '🍀', weight: 11, pays: { 3: 15, 4: 50, 5: 200 } },
      { id: 'estrella', glyph: '⭐', weight: 8, pays: { 3: 30, 4: 100, 5: 400 } },
      { id: 'rayo', glyph: '⚡', weight: 5, pays: { 3: 60, 4: 250, 5: 1250 } },
      { id: 'corona', glyph: '👑', weight: 3, pays: { 3: 125, 4: 600, 5: 5000 } },
    ],
  },
];

export interface LineWin {
  line: number;
  symbol: string;
  count: number;
  amount: number;
}

export interface SpinResult {
  /** grid[reel][row] = symbol id */
  grid: string[][];
  wins: LineWin[];
  total: number;
}

export const totalBet = (m: Machine, lineBet: number) => lineBet * m.lines.length;

function evaluateLine(m: Machine, grid: string[][], line: number[]): { symbol: string; count: number; mult: number } | null {
  const first = grid[0][line[0]];
  let count = 1;
  while (count < m.reels && grid[count][line[count]] === first) count++;
  const sym = m.symbols.find((s) => s.id === first)!;
  const mult = sym.pays[count] ?? 0;
  return mult > 0 ? { symbol: first, count, mult } : null;
}

export function evaluate(m: Machine, grid: string[][], lineBet: number): SpinResult {
  const wins: LineWin[] = [];
  m.lines.forEach((line, i) => {
    const w = evaluateLine(m, grid, line);
    if (w) wins.push({ line: i, symbol: w.symbol, count: w.count, amount: w.mult * lineBet });
  });
  return { grid, wins, total: wins.reduce((s, w) => s + w.amount, 0) };
}

export function spinMachine(m: Machine, lineBet: number, rand: Rand = cryptoRand): SpinResult {
  const weights = m.symbols.map((s) => s.weight);
  const grid = Array.from({ length: m.reels }, () => Array.from({ length: m.rows }, () => m.symbols[weighted(weights, rand)].id));
  return evaluate(m, grid, lineBet);
}

export function randomGlyph(m: Machine, rand: Rand = Math.random) {
  return m.symbols[weighted(m.symbols.map((s) => s.weight), rand)].glyph;
}

/**
 * Exact return-to-player: every line has independent cells, so each line's
 * expected multiplier is Σ p^k·(1−p) (or p^R for a full line) × pay.
 */
export function rtp(m: Machine): number {
  const total = m.symbols.reduce((s, x) => s + x.weight, 0);
  let line = 0;
  for (const s of m.symbols) {
    const p = s.weight / total;
    for (let k = 1; k <= m.reels; k++) {
      const pay = s.pays[k] ?? 0;
      if (!pay) continue;
      line += Math.pow(p, k) * (k < m.reels ? 1 - p : 1) * pay;
    }
  }
  return line; // per unit of line bet = per unit of total bet
}
