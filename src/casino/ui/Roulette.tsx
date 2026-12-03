import { useEffect, useRef, useState } from 'react';
import { audio } from '../../audio/AudioEngine';
import { betKey, colorOf, settle, spin, WHEEL_ORDER, type BetKind, type RouletteBet } from '../roulette';
import { fmt, useCasinoStore } from '../useCasinoStore';
import { ChipPicker, winSound } from './Casino';

const STEP = (Math.PI * 2) / 37;
const SPIN_MS = 5200;
const FILL = { rojo: '#c4121f', negro: '#141821', verde: '#1f8a4c' };

function drawWheel(ctx: CanvasRenderingContext2D, rot: number, size: number) {
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.translate(c, c);
  // Rim
  ctx.beginPath();
  ctx.arc(0, 0, c - 2, 0, Math.PI * 2);
  ctx.fillStyle = '#3a2410';
  ctx.fill();
  ctx.rotate(rot);
  WHEEL_ORDER.forEach((n, i) => {
    const a0 = i * STEP - Math.PI / 2 - STEP / 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, c - 14, a0, a0 + STEP);
    ctx.closePath();
    ctx.fillStyle = FILL[colorOf(n)];
    ctx.fill();
    ctx.strokeStyle = '#d8c48a';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.save();
    ctx.rotate(a0 + STEP / 2 + Math.PI / 2);
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${Math.round(size / 26)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(String(n), 0, -(c - 26));
    ctx.restore();
  });
  // Hub
  const g = ctx.createRadialGradient(0, 0, 4, 0, 0, c * 0.42);
  g.addColorStop(0, '#e8d38a');
  g.addColorStop(1, '#5a3a14');
  ctx.beginPath();
  ctx.arc(0, 0, c * 0.42, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  for (let k = 0; k < 4; k++) {
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#c9a54a';
    ctx.fillRect(-3, -c * 0.4, 6, c * 0.8);
  }
  ctx.restore();
  // Ball resting in the pocket under the pointer.
  ctx.beginPath();
  ctx.arc(c, 26, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#f4f4f4';
  ctx.shadowColor = 'rgba(0,0,0,.5)';
  ctx.shadowBlur = 4;
  ctx.fill();
  ctx.shadowBlur = 0;
}

const OUTSIDE: Array<{ label: string; bet: BetKind; cls?: string }> = [
  { label: '1–18', bet: { kind: 'mitad', low: true } },
  { label: 'PAR', bet: { kind: 'paridad', even: true } },
  { label: 'ROJO', bet: { kind: 'color', color: 'rojo' }, cls: 'red' },
  { label: 'NEGRO', bet: { kind: 'color', color: 'negro' }, cls: 'black' },
  { label: 'IMPAR', bet: { kind: 'paridad', even: false } },
  { label: '19–36', bet: { kind: 'mitad', low: false } },
];

export function Roulette() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const rot = useRef(0);
  const [chip, setChip] = useState(100);
  const [bets, setBets] = useState<RouletteBet[]>([]);
  const [last, setLast] = useState<RouletteBet[]>([]);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<{ n: number; win: number; stake: number } | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const credits = useCasinoStore((s) => s.credits);
  const { bet: takeBet, pay } = useCasinoStore.getState();
  const staked = bets.reduce((s, b) => s + b.amount, 0);

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (ctx) drawWheel(ctx, rot.current, 340);
  }, []);

  const place = (bet: BetKind) => {
    if (spinning) return;
    if (staked + chip > credits) return;
    audio.ui();
    setResult(null);
    setBets((bs) => {
      const k = betKey(bet);
      const i = bs.findIndex((b) => betKey(b.bet) === k);
      if (i < 0) return [...bs, { bet, amount: chip }];
      return bs.map((b, j) => (j === i ? { ...b, amount: b.amount + chip } : b));
    });
  };
  const amountOn = (bet: BetKind) => bets.find((b) => betKey(b.bet) === betKey(bet))?.amount ?? 0;

  const go = () => {
    if (!bets.length || spinning || !takeBet(staked)) return;
    const n = spin();
    const idx = WHEEL_ORDER.indexOf(n);
    const from = rot.current;
    // Land pocket `idx` under the pointer after several turns.
    const base = from - (((from % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));
    const to = base - Math.PI * 2 * 6 - idx * STEP + (Math.random() - 0.5) * STEP * 0.6;
    const t0 = performance.now();
    setSpinning(true);
    setResult(null);
    let lastTick = 0;
    const frame = (now: number) => {
      const k = Math.min(1, (now - t0) / SPIN_MS);
      const e = 1 - Math.pow(1 - k, 4);
      rot.current = from + (to - from) * e;
      const ctx = canvas.current?.getContext('2d');
      if (ctx) drawWheel(ctx, rot.current, 340);
      // Pocket ticks slow down with the wheel.
      const pocket = Math.floor(-rot.current / STEP);
      if (pocket !== lastTick && k < 0.97) {
        lastTick = pocket;
        if (k > 0.55) audio.ui();
      }
      if (k < 1) requestAnimationFrame(frame);
      else {
        const win = settle(bets, n);
        pay(win, staked);
        winSound(win, staked);
        setResult({ n, win, stake: staked });
        setHistory((h) => [n, ...h].slice(0, 14));
        setLast(bets);
        setBets([]);
        setSpinning(false);
      }
    };
    requestAnimationFrame(frame);
  };

  const cell = (bet: BetKind, label: string, cls = '') => {
    const a = amountOn(bet);
    const hit = result && result.n !== undefined && (() => {
      const r = settle([{ bet, amount: 1 }], result.n);
      return r > 0;
    })();
    return (
      <button key={betKey(bet)} className={`rl-cell ${cls}${hit ? ' hit' : ''}`} onClick={() => place(bet)} disabled={spinning}>
        {label}
        {a > 0 && <i className="rl-stack">{a >= 1000 ? `${Math.round(a / 100) / 10}K` : a}</i>}
      </button>
    );
  };

  return (
    <div className="rl">
      <div className="rl-left">
        <div className="rl-wheel">
          <canvas ref={canvas} width={340} height={340} />
          <i className="rl-pointer" />
        </div>
        <div className="rl-history" aria-label="Últimos números">
          {history.map((n, i) => (
            <span key={i} className={'rl-hist ' + colorOf(n)}>
              {n}
            </span>
          ))}
        </div>
        {result && (
          <div className={'cas-result' + (result.win > 0 ? ' win' : '')}>
            <span className={'rl-num ' + colorOf(result.n)}>{result.n}</span>
            {result.win > 0 ? `¡Ganas ${fmt(result.win)}!` : 'Esta vez no'}
          </div>
        )}
      </div>

      <div className="rl-right">
        <div className="rl-board">
          {cell({ kind: 'pleno', n: 0 }, '0', 'green zero')}
          <div className="rl-numbers">
            {[3, 2, 1].map((rowTop) =>
              Array.from({ length: 12 }, (_, col) => {
                const n = col * 3 + rowTop;
                return cell({ kind: 'pleno', n }, String(n), colorOf(n) === 'rojo' ? 'red' : 'black');
              }),
            )}
          </div>
          <div className="rl-cols">
            {([3, 2, 1] as const).map((c) => cell({ kind: 'columna', c }, '2:1'))}
          </div>
          <div className="rl-dozens">
            {([1, 2, 3] as const).map((d) => cell({ kind: 'docena', d }, `${d}ª 12`))}
          </div>
          <div className="rl-outside">{OUTSIDE.map((o) => cell(o.bet, o.label, o.cls))}</div>
        </div>

        <ChipPicker value={chip} onChange={setChip} disabled={spinning} />
        <div className="cas-actions">
          <span className="cas-stake">Apuesta: {fmt(staked)}</span>
          <button className="btn ghost small" disabled={spinning || !bets.length} onClick={() => setBets([])}>
            Borrar
          </button>
          <button
            className="btn small"
            disabled={spinning || !last.length || last.reduce((s, b) => s + b.amount, 0) > credits}
            onClick={() => (setResult(null), setBets(last))}
          >
            Repetir
          </button>
          <button className="btn primary" disabled={spinning || !bets.length} onClick={go}>
            {spinning ? 'Girando…' : 'Girar'}
          </button>
        </div>
        <p className="cas-note">Pleno 35:1 · docena y columna 2:1 · el resto 1:1 · el 0 hace perder las apuestas exteriores</p>
      </div>
    </div>
  );
}
