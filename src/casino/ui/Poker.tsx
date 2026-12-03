import { useEffect, useState } from 'react';
import { audio } from '../../audio/AudioEngine';
import { POKER_BUYINS, type PokerSeatView } from '../online/types';
import { fmt, useCasinoStore, useMe } from '../useCasinoStore';
import { Countdown, winSound } from './Casino';
import { PixelCard } from './PixelCard';

const STREET: Record<string, string> = { espera: 'ESPERANDO JUGADORES', preflop: 'PRE-FLOP', flop: 'FLOP', turn: 'TURN', river: 'RIVER', fin: 'FIN DE LA MANO' };

/** Seat positions around the oval (percent of the table box), seat 0 at the bottom. */
function seatPos(i: number, n: number, narrow: boolean) {
  const a = Math.PI / 2 + (i / n) * Math.PI * 2;
  // On phones the oval is taller than wide, so seats stay on screen.
  const [rx, ry] = narrow ? [31, 43] : [44, 40];
  return { left: `${50 + Math.cos(a) * rx}%`, top: `${50 + Math.sin(a) * ry}%` };
}

function SeatBox({ s, me, acting, button, winner }: { s: PokerSeatView; me: boolean; acting: boolean; button: boolean; winner?: { amount: number; hand: string } }) {
  return (
    <div className={'pk-seat' + (me ? ' me' : '') + (acting ? ' acting' : '') + (s.folded && !s.out ? ' folded' : '') + (winner ? ' winner' : '')}>
      <div className="pk-hole">
        {s.hole.map((c, i) => (
          <PixelCard key={i} card={c} i={i} small />
        ))}
      </div>
      <div className="pk-name">
        {button && <i className="pk-dealer">D</i>}
        {s.name.toUpperCase()}
      </div>
      <div className="pk-stack">{s.out && s.stack <= 0 ? 'SIN FICHAS' : fmt(s.stack)}</div>
      {winner ? (
        <div className="pk-act win">
          +{fmt(winner.amount)} · {winner.hand.toUpperCase()}
        </div>
      ) : (
        s.lastAction && <div className="pk-act">{s.lastAction.toUpperCase()}</div>
      )}
      {s.bet > 0 && <div className="pk-bet">{fmt(s.bet)}</div>}
    </div>
  );
}

export function Poker() {
  const table = useCasinoStore((s) => s.view!.poker);
  const you = useCasinoStore((s) => s.view!.you);
  const send = useCasinoStore((s) => s.send);
  const me = useMe();
  const [buyIn, setBuyIn] = useState(1000);
  const [raise, setRaise] = useState(0);
  const narrow = typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches;

  const myIdx = table.seats.findIndex((s) => s.id === you);
  const mySeat = table.seats[myIdx];
  const legal = table.legal;
  const inHand = table.street !== 'espera' && table.street !== 'fin';

  // Rotate seats so you sit at the bottom.
  const n = table.seats.length;
  const rot = myIdx >= 0 ? myIdx : 0;

  useEffect(() => {
    if (legal) setRaise(legal.minRaiseTo);
  }, [legal?.minRaiseTo, table.handNo]);

  const mine = table.winners.find((w) => w.id === you);
  useEffect(() => {
    if (table.street === 'fin' && mine) winSound(mine.amount, 1);
    if (legal) audio.ui(); // your turn
  }, [table.street === 'fin', !!legal]);

  const act = (a: Parameters<typeof send>[0]) => (audio.ui(), send(a));
  const potLabel = table.pot + 0;

  return (
    <div className="pk">
      <div className="pk-table">
        <div className="pk-felt">
          <div className="pk-street">{STREET[table.street]}</div>
          <div className="pk-board">
            {Array.from({ length: 5 }, (_, i) => (table.board[i] ? <PixelCard key={i} card={table.board[i]} i={i} /> : <div key={i} className="pxcard slot" />))}
          </div>
          <div className="pk-pot">{inHand ? `BOTE ${fmt(potLabel)}` : table.winners.length ? 'MANO TERMINADA' : `CIEGAS ${table.blinds[0]}/${table.blinds[1]}`}</div>
        </div>
        {table.seats.map((s, i) => {
          const pos = seatPos((i - rot + n) % n, Math.max(n, 2), narrow);
          const w = table.winners.find((x) => x.id === s.id);
          return (
            <div key={s.id} className="pk-seat-wrap" style={pos}>
              <SeatBox s={s} me={s.id === you} acting={inHand && table.toAct === i} button={table.button === i} winner={w} />
            </div>
          );
        })}
      </div>

      {legal ? (
        <div className="pk-controls">
          <Countdown deadline={table.deadline} label="TU TURNO" />
          <div className="cas-actions">
            {legal.fold && (
              <button className="pxbtn ghost" onClick={() => act({ t: 'c.pact', action: { type: 'fold' } })}>
                RETIRARSE
              </button>
            )}
            {legal.check ? (
              <button className="pxbtn" onClick={() => act({ t: 'c.pact', action: { type: 'check' } })}>
                PASAR
              </button>
            ) : (
              <button className="pxbtn" onClick={() => act({ t: 'c.pact', action: { type: 'call' } })}>
                IGUALAR {fmt(legal.call)}
              </button>
            )}
            {legal.minRaiseTo > 0 && (
              <button className="pxbtn primary" onClick={() => act({ t: 'c.pact', action: { type: 'raise', to: raise } })}>
                {raise >= legal.maxRaiseTo ? 'ALL-IN' : `SUBIR A ${fmt(raise)}`}
              </button>
            )}
          </div>
          {legal.minRaiseTo > 0 && legal.maxRaiseTo > legal.minRaiseTo && (
            <div className="pk-raise">
              <input
                type="range"
                className="pxrange"
                min={legal.minRaiseTo}
                max={legal.maxRaiseTo}
                step={10}
                value={raise}
                aria-label="Cantidad de la subida"
                onChange={(e) => setRaise(Number(e.target.value))}
              />
              <div className="cas-row">
                {[0.5, 1].map((f) => (
                  <button key={f} className="pxbtn small" onClick={() => setRaise(Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, table.currentBet + Math.round((table.pot * f) / 10) * 10)))}>
                    {f === 1 ? 'BOTE' : '½ BOTE'}
                  </button>
                ))}
                <button className="pxbtn small" onClick={() => setRaise(legal.maxRaiseTo)}>
                  ALL-IN
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="pk-controls">
          {inHand && table.toAct >= 0 && (
            <p className="cas-note">
              TURNO DE {table.seats[table.toAct]?.name.toUpperCase()} <Countdown deadline={table.deadline} label="·" />
            </p>
          )}
          {!mySeat || (mySeat.stack <= 0 && !inHand) ? (
            <>
              <div className="cas-chips">
                {POKER_BUYINS.map((b) => (
                  <button key={b} className={'pxchip wide' + (buyIn === b ? ' on' : '')} style={{ ['--c' as string]: '#ffd23f' }} onClick={() => setBuyIn(b)}>
                    {fmt(b)}
                  </button>
                ))}
              </div>
              <div className="cas-actions">
                <button className="pxbtn primary" disabled={!me || me.balance < buyIn || (!mySeat && n >= 8)} onClick={() => act({ t: 'c.psit', buyIn })}>
                  {mySeat ? 'RECOMPRAR' : 'SENTARSE'} CON {fmt(buyIn)}
                </button>
              </div>
            </>
          ) : (
            <div className="cas-actions">
              <button className="pxbtn ghost small" onClick={() => act({ t: 'c.pleave' })}>
                LEVANTARSE {inHand && !mySeat.folded ? '(TE RETIRAS)' : ''}
              </button>
            </div>
          )}
          <div className="cas-actions">
            <button className="pxbtn small" disabled={n >= 8} onClick={() => act({ t: 'c.pbot' })}>
              + AÑADIR BOT
            </button>
          </div>
          {!inHand && n < 2 && <p className="cas-note">HACEN FALTA 2 JUGADORES: INVITA A UN AMIGO O AÑADE UN BOT</p>}
        </div>
      )}
      <p className="cas-note">TEXAS HOLD'EM SIN LÍMITE · CIEGAS {table.blinds[0]}/{table.blinds[1]} · AL LEVANTARTE, TUS FICHAS VUELVEN A TU SALDO</p>
    </div>
  );
}
