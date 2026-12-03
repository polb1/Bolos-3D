import { useEffect, useRef, useState } from 'react';
import { audio } from '../../audio/AudioEngine';
import { TIMING } from '../online/types';
import { betKey, colorOf, wins, WHEEL_ORDER, type BetKind } from '../roulette';
import { fmt, serverNow, useCasinoStore, useMe } from '../useCasinoStore';
import { ChipPicker, Countdown, useNames, winSound } from './Casino';

const STEP = (Math.PI * 2) / 37;
const RES = 112; // the wheel is drawn at this resolution and scaled up: real pixels
const RGB = { rojo: [232, 48, 60], negro: [20, 24, 33], verde: [31, 160, 80] } as const;

/** Per-pixel wheel: pockets, gold frets, wooden rim and hub. */
function drawWheel(ctx: CanvasRenderingContext2D, rot: number) {
  const img = ctx.createImageData(RES, RES);
  const c = RES / 2;
  for (let y = 0; y < RES; y++)
    for (let x = 0; x < RES; x++) {
      const dx = x + 0.5 - c;
      const dy = y + 0.5 - c;
      const r = Math.hypot(dx, dy) / c;
      let col: readonly number[] | null = null;
      if (r > 1) col = null;
      else if (r > 0.92) col = [90, 58, 26];
      else if (r > 0.88) col = [255, 210, 63];
      else if (r > 0.5) {
        const a = (Math.atan2(dy, dx) + Math.PI / 2 - rot + Math.PI * 4 + STEP / 2) % (Math.PI * 2);
        const i = Math.floor(a / STEP) % 37;
        const edge = (a / STEP) % 1;
        col = edge < 0.08 ? [255, 210, 63] : RGB[colorOf(WHEEL_ORDER[i])];
        if (r > 0.82 && edge >= 0.08) col = col.map((v) => Math.min(255, v + 25));
      } else if (r > 0.46) col = [255, 210, 63];
      else if (r > 0.16) {
        // Wooden cone with a turret cross.
        const a = Math.atan2(dy, dx) - rot;
        const cross = Math.abs(Math.sin(a * 2)) < 0.12;
        col = cross ? [255, 210, 63] : r > 0.3 ? [120, 78, 34] : [150, 100, 44];
      } else col = [255, 225, 120];
      if (!col) continue;
      const o = (y * RES + x) * 4;
      img.data[o] = col[0];
      img.data[o + 1] = col[1];
      img.data[o + 2] = col[2];
      img.data[o + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  // Ball resting under the pointer.
  ctx.fillStyle = '#fff';
  ctx.fillRect(c - 2, 7, 4, 4);
  ctx.fillStyle = '#c8d0e0';
  ctx.fillRect(c, 9, 2, 2);
}

const OUTSIDE: Array<{ label: string; bet: BetKind; cls?: string }> = [
  { label: '1-18', bet: { kind: 'mitad', low: true } },
  { label: 'PAR', bet: { kind: 'paridad', even: true } },
  { label: 'ROJO', bet: { kind: 'color', color: 'rojo' }, cls: 'red' },
  { label: 'NEGRO', bet: { kind: 'color', color: 'negro' }, cls: 'black' },
  { label: 'IMPAR', bet: { kind: 'paridad', even: false } },
  { label: '19-36', bet: { kind: 'mitad', low: false } },
];

const ease = (k: number) => 1 - Math.pow(1 - k, 4);

export function Roulette() {
  const table = useCasinoStore((s) => s.view!.ruleta);
  const you = useCasinoStore((s) => s.view!.you);
  const send = useCasinoStore((s) => s.send);
  const me = useMe();
  const name = useNames();
  const canvas = useRef<HTMLCanvasElement>(null);
  const rest = useRef(0);
  const [chip, setChip] = useState(100);
  const [shown, setShown] = useState<number | null>(null);

  const spinning = table.phase === 'girando';
  const mine = table.bets.find((b) => b.id === you)?.bets ?? [];
  const staked = mine.reduce((s, b) => s + b.amount, 0);
  const ready = table.ready.includes(you);

  // Animate towards the server's result, in sync with everyone's clock.
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    if (!spinning || table.result === null || table.spinStart === null) {
      drawWheel(ctx, rest.current);
      return;
    }
    const idx = WHEEL_ORDER.indexOf(table.result);
    const from = rest.current;
    const base = from - (((from % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));
    const to = base - Math.PI * 2 * 6 - idx * STEP;
    let raf = 0;
    let lastPocket = 0;
    setShown(null);
    const frame = () => {
      const k = Math.min(1, (serverNow() - table.spinStart!) / TIMING.spin);
      const rot = from + (to - from) * ease(k);
      drawWheel(ctx, rot);
      const pocket = Math.floor(-rot / STEP);
      if (pocket !== lastPocket && k > 0.5 && k < 0.97) audio.ui();
      lastPocket = pocket;
      if (k < 1) raf = requestAnimationFrame(frame);
      else {
        rest.current = to;
        setShown(table.result);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [spinning, table.result, table.spinStart]);

  // Payout sound once the round settles.
  const myLast = table.last.find((p) => p.id === you);
  const lastKey = table.history[0];
  useEffect(() => {
    if (myLast) winSound(myLast.win, myLast.stake);
  }, [lastKey]);

  const place = (bet: BetKind) => {
    if (spinning || !me || chip > me.balance) return;
    audio.ui();
    send({ t: 'c.rbet', bet, amount: chip });
  };

  const totals = new Map<string, { all: number; mine: number }>();
  for (const { id, bets } of table.bets)
    for (const b of bets) {
      const k = betKey(b.bet);
      const t = totals.get(k) ?? { all: 0, mine: 0 };
      t.all += b.amount;
      if (id === you) t.mine += b.amount;
      totals.set(k, t);
    }
  const result = spinning ? shown : table.history[0] ?? null;

  const cell = (bet: BetKind, label: string, cls = '') => {
    const t = totals.get(betKey(bet));
    const hit = result !== null && !spinning && wins(bet, result);
    return (
      <button key={betKey(bet)} className={`rl-cell ${cls}${hit ? ' hit' : ''}`} onClick={() => place(bet)} disabled={spinning}>
        {label}
        {t && <i className={'rl-stack' + (t.mine ? ' mine' : '')}>{t.all >= 1000 ? `${Math.round(t.all / 100) / 10}K` : t.all}</i>}
      </button>
    );
  };

  return (
    <div className="rl">
      <div className="rl-left">
        <div className="rl-wheel">
          <canvas ref={canvas} width={RES} height={RES} />
          <i className="rl-pointer" />
        </div>
        <div className="rl-history" aria-label="Últimos números">
          {table.history.map((n, i) => (
            <span key={i} className={'rl-hist ' + colorOf(n)}>
              {n}
            </span>
          ))}
        </div>
        {result !== null && !spinning && myLast && (
          <div className={'cas-result' + (myLast.win > 0 ? ' win' : '')}>
            <span className={'rl-num ' + colorOf(result)}>{result}</span>
            {myLast.win > 0 ? `¡GANAS ${fmt(myLast.win)}!` : 'ESTA VEZ NO'}
          </div>
        )}
        {spinning && shown !== null && (
          <div className="cas-result">
            <span className={'rl-num ' + colorOf(shown)}>{shown}</span>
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
          <div className="rl-cols">{([3, 2, 1] as const).map((c) => cell({ kind: 'columna', c }, '2:1'))}</div>
          <div className="rl-dozens">{([1, 2, 3] as const).map((d) => cell({ kind: 'docena', d }, `${d}ª 12`))}</div>
          <div className="rl-outside">{OUTSIDE.map((o) => cell(o.bet, o.label, o.cls))}</div>
        </div>

        <ChipPicker value={chip} onChange={setChip} disabled={spinning} />
        <div className="cas-actions">
          <span className="cas-stake">APUESTA {fmt(staked)}</span>
          <Countdown deadline={table.deadline} label="GIRA EN" />
          <button className="pxbtn ghost small" disabled={spinning || !staked} onClick={() => send({ t: 'c.rclear' })}>
            BORRAR
          </button>
          <button className="pxbtn primary" disabled={spinning || !staked || ready} onClick={() => (audio.ui(), send({ t: 'c.rready' }))}>
            {spinning ? 'GIRANDO…' : ready ? 'ESPERANDO…' : 'GIRAR'}
          </button>
        </div>
        {table.bets.length > 0 && (
          <ul className="cas-bettors">
            {table.bets.map((b) => (
              <li key={b.id}>
                {name(b.id)} · {fmt(b.bets.reduce((s, x) => s + x.amount, 0))} {table.ready.includes(b.id) ? '✔' : ''}
              </li>
            ))}
          </ul>
        )}
        <p className="cas-note">PLENO 35:1 · DOCENA Y COLUMNA 2:1 · RESTO 1:1 · GIRA CUANDO TODOS PULSAN GIRAR O AL ACABAR LA CUENTA</p>
      </div>
    </div>
  );
}
