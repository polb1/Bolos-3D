import { useEffect, useMemo, useState } from 'react';
import { audio } from '../../audio/AudioEngine';
import { raceCurves } from '../horses';
import { TIMING } from '../online/types';
import { seeded } from '../rng';
import { fmt, serverNow, useCasinoStore, useMe } from '../useCasinoStore';
import { ChipPicker, Countdown, useNames, winSound } from './Casino';
import { Px } from './pixel';

export function Horses() {
  const table = useCasinoStore((s) => s.view!.caballos);
  const you = useCasinoStore((s) => s.view!.you);
  const send = useCasinoStore((s) => s.send);
  const me = useMe();
  const name = useNames();
  const [chip, setChip] = useState(100);
  const [k, setK] = useState(0);
  const [frame, setFrame] = useState(0);

  const racing = table.phase === 'carrera';
  const finished = table.phase === 'resultado';
  const mine = table.bets.find((b) => b.id === you)?.stakes ?? [];
  const total = mine.reduce((a, b) => a + b, 0);
  const ready = table.ready.includes(you);

  // Same seed and winner for everyone → the same race on every screen.
  const curves = useMemo(
    () => (table.seed !== null && table.winner !== null ? raceCurves(table.horses.length, table.winner, seeded(table.seed)) : null),
    [table.seed, table.winner, table.horses.length],
  );

  useEffect(() => {
    if (!racing || table.startAt === null) {
      setK(finished ? 1 : 0);
      return;
    }
    audio.release();
    let raf = 0;
    const loop = () => {
      const p = Math.min(1, (serverNow() - table.startAt!) / TIMING.race);
      setK(p);
      setFrame(Math.floor(performance.now() / 140) % 2);
      if (p < 1) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [racing, finished, table.startAt]);

  const myLast = table.last.find((p) => p.id === you);
  useEffect(() => {
    if (finished && myLast) winSound(myLast.win, myLast.stake);
  }, [finished]);

  const pos = table.horses.map((_, i) => (curves ? curves[i](k) : 0));
  const order = pos.map((p, i) => [p, i] as const).sort((a, b) => b[0] - a[0]).map(([, i]) => i);
  const betting = table.phase === 'apuestas';

  const add = (i: number) => {
    if (!betting || !me || chip > me.balance) return;
    audio.ui();
    send({ t: 'c.hbet', horse: i, amount: chip });
  };

  return (
    <div className="hr">
      <div className="hr-track">
        <i className="hr-finish" />
        {table.horses.map((h, i) => (
          <div key={h.name + i} className="hr-lane">
            <span className="hr-num" style={{ background: h.color }}>
              {i + 1}
            </span>
            <span className="hr-horse" style={{ left: `calc(${pos[i]} * (100% - 104px) + 34px)` }}>
              <Px name={racing && frame ? 'caballo2' : 'caballo1'} scale={3} swap={{ j: h.color }} />
            </span>
          </div>
        ))}
      </div>

      {finished && table.winner !== null && (
        <div className={'cas-result' + (myLast && myLast.win > 0 ? ' win' : '')}>
          GANA <b style={{ color: table.horses[table.winner].color }}>{table.horses[table.winner].name.toUpperCase()}</b>
          {myLast ? (myLast.win > 0 ? ` · ¡COBRAS ${fmt(myLast.win)}!` : ' · TU CABALLO NO LLEGÓ') : ''}
        </div>
      )}

      <div className="hr-board">
        {table.horses.map((h, i) => {
          const others = table.bets.filter((b) => b.id !== you && b.stakes[i] > 0);
          return (
            <button key={h.name + i} className={'hr-row' + (mine[i] ? ' on' : '')} onClick={() => add(i)} disabled={!betting}>
              <span className="hr-num" style={{ background: h.color }}>
                {i + 1}
              </span>
              <span className="hr-name">
                {h.name.toUpperCase()}
                {others.length > 0 && <small>{others.map((b) => name(b.id)).join(', ')}</small>}
              </span>
              {racing && <span className="hr-place">{order.indexOf(i) + 1}º</span>}
              <span className="hr-odds">{h.odds.toFixed(1)}</span>
              <span className="hr-stake">{mine[i] ? fmt(mine[i]) : '—'}</span>
            </button>
          );
        })}
      </div>

      <ChipPicker value={chip} onChange={setChip} disabled={!betting} />
      <div className="cas-actions">
        <span className="cas-stake">APUESTA {fmt(total)}</span>
        <Countdown deadline={table.deadline} label="SALIDA EN" />
        <button className="pxbtn ghost small" disabled={!betting || !total} onClick={() => send({ t: 'c.hclear' })}>
          BORRAR
        </button>
        <button className="pxbtn primary" disabled={!betting || !total || ready} onClick={() => (audio.ui(), send({ t: 'c.hready' }))}>
          {racing ? '¡EN CARRERA!' : finished ? 'NUEVA CARRERA…' : ready ? 'ESPERANDO…' : '¡SALIDA!'}
        </button>
      </div>
      <p className="cas-note">TOCA UN CABALLO PARA APOSTAR · COBRAS APUESTA × CUOTA · SALE CUANDO TODOS ESTÁN LISTOS</p>
    </div>
  );
}
