import { useEffect, useRef, useState } from 'react';
import { audio } from '../../audio/AudioEngine';
import { weighted } from '../rng';
import { MACHINES, totalBet, type Machine } from '../slots';
import { fmt, useCasinoStore, useMe } from '../useCasinoStore';
import { winSound } from './Casino';
import { hasSprite, Px } from './pixel';

const LINE_BETS = [1, 5, 10, 50, 100, 500];
const REEL_MS = 700; // the first reel stops this long after the result arrives
const REEL_GAP = 240;

const randomId = (m: Machine) => m.symbols[weighted(m.symbols.map((s) => s.weight), Math.random)].id;
const randomGrid = (m: Machine) => Array.from({ length: m.reels }, () => Array.from({ length: m.rows }, () => randomId(m)));

function Symbol({ id, m }: { id: string; m: Machine }) {
  return hasSprite(id) ? <Px name={id} scale={m.reels > 3 ? 4 : 5} title={id} /> : <span>{m.symbols.find((s) => s.id === id)?.glyph}</span>;
}

export function Slots() {
  const send = useCasinoStore((s) => s.send);
  const outcome = useCasinoStore((s) => s.slot);
  const me = useMe();
  const [mid, setMid] = useState(MACHINES[0].id);
  const m = MACHINES.find((x) => x.id === mid)!;
  const [lineBet, setLineBet] = useState(10);
  const [grid, setGrid] = useState(() => randomGrid(m));
  const [spinning, setSpinning] = useState(0); // reels still turning
  const [shown, setShown] = useState<typeof outcome>(null);
  const waiting = useRef<number | null>(null);
  const timers = useRef<number[]>([]);
  const bet = totalBet(m, lineBet);
  const busy = spinning > 0 || waiting.current !== null;

  useEffect(() => () => timers.current.forEach((t) => clearInterval(t)), []);

  // The room's result arrived: stop the reels on it, left to right.
  useEffect(() => {
    if (!outcome || waiting.current === null || outcome.id <= waiting.current || outcome.machine !== m.id) return;
    waiting.current = null;
    for (let r = 0; r < m.reels; r++) {
      timers.current.push(
        window.setTimeout(() => {
          clearInterval(timers.current[r]);
          audio.impact('ball-wall', 200);
          setGrid((g) => g.map((col, i) => (i === r ? outcome.result.grid[r] : col)));
          setSpinning((n) => n - 1);
          if (r === m.reels - 1) {
            setShown(outcome);
            winSound(outcome.result.total, outcome.bet);
          }
        }, REEL_MS + r * REEL_GAP),
      );
    }
  }, [outcome, m]);

  const pick = (id: string) => {
    if (busy) return;
    const next = MACHINES.find((x) => x.id === id)!;
    setMid(id);
    setShown(null);
    setGrid(randomGrid(next));
  };

  const go = () => {
    if (busy || !me || bet > me.balance) return;
    timers.current.forEach((t) => clearInterval(t));
    timers.current = [];
    setShown(null);
    setSpinning(m.reels);
    audio.release();
    waiting.current = outcome?.id ?? 0;
    for (let r = 0; r < m.reels; r++) {
      timers.current[r] = window.setInterval(() => setGrid((g) => g.map((col, i) => (i === r ? col.map(() => randomId(m)) : col))), 80);
    }
    send({ t: 'c.slot', machine: m.id, lineBet });
  };

  const res = shown?.machine === m.id ? shown.result : null;
  const lit = new Set<string>();
  res?.wins.forEach((w) => m.lines[w.line].slice(0, w.count).forEach((row, reel) => lit.add(`${reel}-${row}`)));

  return (
    <div className="sl" style={{ ['--accent' as string]: m.accent }}>
      <div className="pxtabs" role="tablist">
        {MACHINES.map((x) => (
          <button key={x.id} role="tab" aria-selected={x.id === mid} className={'pxtab' + (x.id === mid ? ' on' : '')} onClick={() => pick(x.id)}>
            {x.name.toUpperCase()}
          </button>
        ))}
      </div>
      <p className="cas-note">{m.tagline.toUpperCase()}</p>

      <div className="sl-machine">
        <div className="sl-lights" aria-hidden />
        <div className="sl-reels" style={{ gridTemplateColumns: `repeat(${m.reels}, 1fr)` }}>
          {grid.map((col, r) => (
            <div key={r} className={'sl-reel' + (spinning && r >= m.reels - spinning ? ' blur' : '')}>
              {col.map((id, row) => (
                <span key={row} className={'sl-cell' + (lit.has(`${r}-${row}`) ? ' lit' : '')}>
                  <Symbol id={id} m={m} />
                </span>
              ))}
            </div>
          ))}
        </div>
        <div className={'sl-win' + (res && res.total > 0 ? ' on' : '')}>
          {res ? (res.total > 0 ? `PREMIO ${fmt(res.total)}` : 'SIN PREMIO') : `${m.lines.length} ${m.lines.length === 1 ? 'LÍNEA' : 'LÍNEAS'}`}
        </div>
      </div>

      <div className="cas-chips" role="radiogroup" aria-label="Apuesta por línea">
        {LINE_BETS.map((b) => (
          <button key={b} role="radio" aria-checked={lineBet === b} disabled={busy} className={'pxchip' + (lineBet === b ? ' on' : '')} style={{ ['--c' as string]: m.accent }} onClick={() => setLineBet(b)}>
            {b}
          </button>
        ))}
      </div>
      <div className="cas-actions">
        <span className="cas-stake">
          {fmt(lineBet)} × {m.lines.length} = {fmt(bet)}
        </span>
        <button className="pxbtn primary xl" disabled={busy || !me || bet > me.balance} onClick={go}>
          {busy ? '…' : 'GIRAR'}
        </button>
      </div>

      <details className="sl-pay">
        <summary>TABLA DE PREMIOS (× APUESTA POR LÍNEA)</summary>
        <div className="sl-pay-grid">
          {m.symbols.map((s) => (
            <div key={s.id}>
              <Symbol id={s.id} m={{ ...m, reels: 5 }} />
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
