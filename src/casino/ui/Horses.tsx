import { useEffect, useRef, useState } from 'react';
import { audio } from '../../audio/AudioEngine';
import { newRace, pickWinner, raceCurves } from '../horses';
import { fmt, useCasinoStore } from '../useCasinoStore';
import { ChipPicker, winSound } from './Casino';

const RACE_MS = 7000;

export function Horses() {
  const [race, setRace] = useState(() => newRace());
  const [chip, setChip] = useState(100);
  const [stakes, setStakes] = useState<number[]>(() => Array(6).fill(0));
  const [pos, setPos] = useState<number[]>(() => Array(6).fill(0));
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ winner: number; win: number; stake: number } | null>(null);
  const credits = useCasinoStore((s) => s.credits);
  const { bet: takeBet, pay } = useCasinoStore.getState();
  const raf = useRef(0);
  const total = stakes.reduce((a, b) => a + b, 0);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const add = (i: number) => {
    if (running || result || total + chip > credits) return;
    audio.ui();
    setStakes((s) => s.map((v, j) => (j === i ? v + chip : v)));
  };

  const go = () => {
    if (!total || running || !takeBet(total)) return;
    const winner = pickWinner(race.chances);
    const curves = raceCurves(race.horses.length, winner);
    const t0 = performance.now();
    setRunning(true);
    audio.release();
    const frame = (now: number) => {
      const k = Math.min(1, (now - t0) / RACE_MS);
      setPos(curves.map((f) => f(k)));
      if (k < 1) raf.current = requestAnimationFrame(frame);
      else {
        const win = stakes[winner] * race.horses[winner].odds;
        pay(win, total);
        winSound(win, total);
        setResult({ winner, win, stake: total });
        setRunning(false);
      }
    };
    raf.current = requestAnimationFrame(frame);
  };

  const next = () => {
    setRace(newRace());
    setStakes(Array(6).fill(0));
    setPos(Array(6).fill(0));
    setResult(null);
  };

  const order = pos.map((p, i) => [p, i] as const).sort((a, b) => b[0] - a[0]).map(([, i]) => i);

  return (
    <div className="hr">
      <div className="hr-track">
        <i className="hr-finish" />
        {race.horses.map((h, i) => (
          <div key={h.name} className="hr-lane">
            <span className="hr-num" style={{ background: h.color }}>
              {i + 1}
            </span>
            <span className={'hr-horse' + (running ? ' run' : '')} style={{ left: `calc(${pos[i]} * (100% - 84px) + 30px)` }}>
              🏇
            </span>
          </div>
        ))}
      </div>

      {result && (
        <div className={'cas-result' + (result.win > 0 ? ' win' : '')}>
          🏆 Gana <b style={{ color: race.horses[result.winner].color }}>{race.horses[result.winner].name}</b>
          {result.win > 0 ? ` · ¡cobras ${fmt(result.win)}!` : ' · tu caballo no llegó'}
        </div>
      )}

      <div className="hr-board">
        {race.horses.map((h, i) => (
          <button key={h.name} className={'hr-row' + (stakes[i] ? ' on' : '')} onClick={() => add(i)} disabled={running || !!result}>
            <span className="hr-num" style={{ background: h.color }}>
              {i + 1}
            </span>
            <span className="hr-name">{h.name}</span>
            {running && <span className="hr-place">{order.indexOf(i) + 1}º</span>}
            <span className="hr-odds">{h.odds.toFixed(1)}</span>
            <span className="hr-stake">{stakes[i] ? fmt(stakes[i]) : '—'}</span>
          </button>
        ))}
      </div>

      <ChipPicker value={chip} onChange={setChip} disabled={running || !!result} />
      <div className="cas-actions">
        <span className="cas-stake">Apuesta: {fmt(total)}</span>
        {result ? (
          <button className="btn primary" onClick={next}>
            Nueva carrera
          </button>
        ) : (
          <>
            <button className="btn ghost small" disabled={running || !total} onClick={() => setStakes(Array(6).fill(0))}>
              Borrar
            </button>
            <button className="btn primary" disabled={running || !total} onClick={go}>
              {running ? '¡En carrera!' : '¡Salida!'}
            </button>
          </>
        )}
      </div>
      <p className="cas-note">Toca un caballo para apostarle la ficha elegida · cuota decimal: cobras apuesta × cuota</p>
    </div>
  );
}
