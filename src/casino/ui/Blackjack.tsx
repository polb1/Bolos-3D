import { useEffect, useState } from 'react';
import { audio } from '../../audio/AudioEngine';
import { handValue, type Outcome } from '../blackjack';
import { fmt, useCasinoStore, useMe } from '../useCasinoStore';
import { ChipPicker, Countdown, useNames, winSound } from './Casino';
import { PixelCard } from './PixelCard';

const LABEL: Record<Outcome, string> = { blackjack: '¡BLACKJACK!', gana: 'GANA', empate: 'EMPATE', pierde: 'PIERDE' };

export function Blackjack() {
  const table = useCasinoStore((s) => s.view!.blackjack);
  const you = useCasinoStore((s) => s.view!.you);
  const send = useCasinoStore((s) => s.send);
  const me = useMe();
  const name = useNames();
  const [chip, setChip] = useState(100);

  const seatIdx = table.seats.findIndex((s) => s.id === you);
  const seat = table.seats[seatIdx];
  const myTurn = table.phase === 'jugando' && table.turn?.seat === seatIdx;
  const hand = myTurn ? seat.hands[table.turn!.hand] : null;
  const canDouble = !!hand && hand.cards.length === 2 && !!me && me.balance >= hand.bet;
  const val = (r: string) => (['10', 'J', 'Q', 'K'].includes(r) ? '10' : r);
  const canSplit = !!hand && seat.hands.length === 1 && hand.cards.length === 2 && val(hand.cards[0].rank) === val(hand.cards[1].rank) && !!me && me.balance >= hand.bet;
  const betting = table.phase === 'apuestas' || table.phase === 'fin';
  const ready = table.ready.includes(you);

  useEffect(() => {
    if (table.phase === 'fin' && seat) winSound(seat.win, seat.hands.reduce((s, h) => s + h.bet, 0));
  }, [table.phase]);

  const dealerKnown = table.dealer.filter((c): c is NonNullable<typeof c> => c !== null);
  const act = (action: 'hit' | 'stand' | 'double' | 'split') => (audio.ui(), send({ t: 'c.bact', action }));

  return (
    <div className="bj">
      <div className="bj-felt">
        <div className="bj-row">
          <div className="bj-label">
            CRUPIER {table.dealer.length > 0 && <b>{handValue(dealerKnown).total}</b>}
          </div>
          <div className="bj-cards">
            {table.dealer.map((c, i) => (
              <PixelCard key={i} card={c} i={i} />
            ))}
          </div>
        </div>
        <p className="bj-rules">BLACKJACK PAGA 3:2 · EL CRUPIER SE PLANTA EN 17</p>
        <div className="bj-seats">
          {table.seats.map((s, si) => (
            <div key={s.id} className={'bj-seat' + (s.id === you ? ' me' : '')}>
              <div className="bj-seat-name">
                {name(s.id).toUpperCase()} · {fmt(s.bet)}
                {table.ready.includes(s.id) && table.phase === 'apuestas' ? ' ✔' : ''}
              </div>
              {s.hands.map((h, hi) => {
                const active = table.phase === 'jugando' && table.turn?.seat === si && table.turn?.hand === hi;
                const res = s.results[hi];
                return (
                  <div key={hi} className={'bj-row' + (active ? ' active' : '')}>
                    <div className="bj-cards">
                      {h.cards.map((c, j) => (
                        <PixelCard key={j} card={c} i={j} small={table.seats.length > 2} />
                      ))}
                    </div>
                    <div className="bj-label">
                      <b>{handValue(h.cards).total}</b>
                      {h.split || s.hands.length > 1 ? ` · ${fmt(h.bet)}` : ''}
                      {res && <em className={'bj-res ' + res}>{LABEL[res]}</em>}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
          {!table.seats.length && <div className="bj-empty">ELIGE FICHA Y APUESTA PARA SENTARTE</div>}
        </div>
      </div>

      {myTurn ? (
        <div className="cas-actions">
          <Countdown deadline={table.deadline} label="TU TURNO" />
          <button className="pxbtn" onClick={() => act('hit')}>
            PEDIR
          </button>
          <button className="pxbtn primary" onClick={() => act('stand')}>
            PLANTARSE
          </button>
          <button className="pxbtn" disabled={!canDouble} onClick={() => act('double')}>
            DOBLAR
          </button>
          <button className="pxbtn" disabled={!canSplit} onClick={() => act('split')}>
            DIVIDIR
          </button>
        </div>
      ) : table.phase === 'jugando' ? (
        <p className="cas-note">
          {table.turn ? `TURNO DE ${name(table.seats[table.turn.seat]?.id ?? '').toUpperCase()}` : ''} <Countdown deadline={table.deadline} label="·" />
        </p>
      ) : (
        <>
          <ChipPicker value={chip} onChange={setChip} disabled={!betting} />
          <div className="cas-actions">
            <span className="cas-stake">APUESTA {fmt(table.phase === 'apuestas' ? seat?.bet ?? 0 : 0)}</span>
            {table.phase === 'apuestas' && <Countdown deadline={table.deadline} label="REPARTE EN" />}
            <button className="pxbtn small" disabled={!me || chip > me.balance || (!seat && table.seats.length >= 5 && table.phase === 'apuestas')} onClick={() => (audio.ui(), send({ t: 'c.bbet', amount: chip }))}>
              + {fmt(chip)}
            </button>
            <button className="pxbtn ghost small" disabled={table.phase !== 'apuestas' || !seat} onClick={() => send({ t: 'c.bclear' })}>
              BORRAR
            </button>
            <button className="pxbtn primary" disabled={table.phase !== 'apuestas' || !seat || ready} onClick={() => (audio.ui(), send({ t: 'c.bready' }))}>
              {ready ? 'ESPERANDO…' : 'REPARTIR'}
            </button>
          </div>
        </>
      )}
      <p className="cas-note">HASTA 5 ASIENTOS · REPARTE CUANDO TODOS PULSAN REPARTIR O AL ACABAR LA CUENTA</p>
    </div>
  );
}
