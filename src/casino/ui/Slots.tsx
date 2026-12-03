import { useEffect, useRef, useState } from 'react';
import { audio } from '../../audio/AudioEngine';
import { MACHINES, randomGlyph, spinMachine, totalBet, type Machine, type SpinResult } from '../slots';
import { fmt, useCasinoStore } from '../useCasinoStore';
import { winSound } from './Casino';

const LINE_BETS = [1, 5, 10, 50, 100, 500];
const REEL_MS = 900; // first reel stops after this, the rest follow
const REEL_GAP = 260;

const glyphOf = (m: Machine, id: string) => m.symbols.find((s) => s.id === id)!.glyph;

export function Slots() {
  const [mid, setMid] = useState(MACHINES[0].id);
  const m = MACHINES.find((x) => x.id === mid)!;
  const [lineBet, setLineBet] = useState(10);
  const [shown, setShown] = useState<string[][]>(() => Array.from({ length: m.reels }, () => Array.from({ length: m.rows }, () => randomGlyph(m))));
  const [spinningReels, setSpinningReels] = useState(0);
  const [res, setRes] = useState<SpinResult | null>(null);
  const credits = useCasinoStore((s) => s.credits);
  const { bet: takeBet, pay } = useCasinoStore.getState();
  const timers = useRef<number[]>([]);
  const bet = totalBet(m, lineBet);
  const busy = spinningReels > 0;

  useEffect(() => () => timers.current.forEach(clearInterval), []);

  const pickMachine = (id: string) => {
    if (busy) return;
    const next = MACHINES.find((x) => x.id === id)!;
    setMid(id);
    setRes(null);
    setShown(Array.from({ length: next.reels }, () => Array.from({ length: next.rows }, () => randomGlyph(next))));
  };

  const go = () => {
    if (busy || !takeBet(bet)) return;
    const result = spinMachine(m, lineBet);
    setRes(null);
    setSpinningReels(m.reels);
    audio.release();
    // Each reel blurs through random symbols, then stops on the result, left to right.
    for (let r = 0; r < m.reels; r++) {
      const blur = window.setInterval(() => {
        setShown((g) => g.map((col, i) => (i === r ? col.map(() => randomGlyph(m)) : col)));
      }, 70);
      timers.current.push(blur);
      window.setTimeout(() => {
        clearInterval(blur);
        audio.impact('ball-wall', 200);
        setShown((g) => g.map((col, i) => (i === r ? result.grid[r].map((id) => glyphOf(m, id)) : col)));
        setSpinningReels((n) => n - 1);
        if (r === m.reels - 1) {
          setRes(result);
          pay(result.total, bet);
          winSound(result.total, bet);
        }
      }, REEL_MS + r * REEL_GAP);
    }
  };

  // Cells that belong to a winning line glow.
  const lit = new Set<string>();
  res?.wins.forEach((w) => m.lines[w.line].slice(0, w.count).forEach((row, reel) => lit.add(`${reel}-${row}`)));

  return (
    <div className="sl" style={{ ['--accent' as string]: m.accent }}>
      <div className="setup-tabs sl-tabs" role="tablist">
        {MACHINES.map((x) => (
          <button key={x.id} role="tab" aria-selected={x.id === mid} className={'setup-tab' + (x.id === mid ? ' active' : '')} onClick={() => pickMachine(x.id)}>
            {x.name}
          </button>
        ))}
      </div>
      <p className="cas-note">{m.tagline}</p>

      <div className="sl-machine">
        <div className="sl-reels" style={{ gridTemplateColumns: `repeat(${m.reels}, 1fr)` }}>
          {shown.map((col, r) => (
            <div key={r} className={'sl-reel' + (busy && r >= m.reels - spinningReels ? ' blur' : '')}>
              {col.map((g, row) => (
                <span key={row} className={'sl-cell' + (lit.has(`${r}-${row}`) ? ' lit' : '')}>
                  {g}
                </span>
              ))}
            </div>
          ))}
        </div>
        <div className={'sl-win' + (res && res.total > 0 ? ' on' : '')}>
          {res ? (res.total > 0 ? `¡PREMIO ${fmt(res.total)}!` : 'Sin premio') : `${m.lines.length} ${m.lines.length === 1 ? 'línea' : 'líneas'}`}
        </div>
      </div>

      <div className="cas-chips" role="radiogroup" aria-label="Apuesta por línea">
        {LINE_BETS.map((b) => (
          <button key={b} role="radio" aria-checked={lineBet === b} disabled={busy} className={'cas-chip' + (lineBet === b ? ' on' : '')} onClick={() => setLineBet(b)}>
            {b}
          </button>
        ))}
      </div>
      <div className="cas-actions">
        <span className="cas-stake">
          {fmt(lineBet)} × {m.lines.length} = {fmt(bet)}
        </span>
        <button className="btn primary xl" disabled={busy || bet > credits} onClick={go}>
          {busy ? '…' : 'GIRAR'}
        </button>
      </div>

      <details className="sl-pay">
        <summary>Tabla de premios (× apuesta por línea)</summary>
        <div className="sl-pay-grid">
          {m.symbols.map((s) => (
            <div key={s.id}>
              <span>{s.glyph}</span>
              {Object.entries(s.pays)
                .map(([k, v]) => `${k}× ${v}`)
                .join(' · ')}
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
