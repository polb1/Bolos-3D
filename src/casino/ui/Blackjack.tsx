import { useRef, useState } from 'react';
import { audio } from '../../audio/AudioEngine';
import {
  canDouble,
  canSplit,
  deal,
  double,
  handValue,
  hit,
  newShoe,
  outcome,
  returned,
  split,
  stand,
  type Card,
  type Outcome,
  type Table,
} from '../blackjack';
import { fmt, useCasinoStore } from '../useCasinoStore';
import { ChipPicker, winSound } from './Casino';

const LABEL: Record<Outcome, string> = { blackjack: '¡BLACKJACK!', gana: 'Ganas', empate: 'Empate', pierde: 'Pierdes' };

function CardView({ card, hidden, i }: { card: Card; hidden?: boolean; i: number }) {
  const red = card.suit === '♥' || card.suit === '♦';
  return (
    <div className={'bj-card' + (hidden ? ' back' : '') + (red ? ' red' : '')} style={{ animationDelay: `${i * 0.12}s` }}>
      {!hidden && (
        <>
          <span className="bj-corner">
            {card.rank}
            <br />
            {card.suit}
          </span>
          <span className="bj-pip">{card.suit}</span>
        </>
      )}
    </div>
  );
}

export function Blackjack() {
  const shoe = useRef(newShoe());
  const [chip, setChip] = useState(100);
  const [stake, setStake] = useState(0);
  const [table, setTable] = useState<Table | null>(null);
  const [, force] = useState(0);
  const credits = useCasinoStore((s) => s.credits);
  const { bet: takeBet, pay } = useCasinoStore.getState();

  const playing = table?.phase === 'jugando';
  const finished = table?.phase === 'fin';

  const settleRound = (t: Table) => {
    const total = t.hands.reduce((s, h) => s + returned(h, t.dealer), 0);
    const staked = t.hands.reduce((s, h) => s + h.bet, 0);
    pay(total, staked);
    winSound(total - staked, staked);
  };

  const act = (fn: (t: Table) => void) => {
    if (!table) return;
    audio.ui();
    fn(table);
    shoe.current = table.shoe;
    if (table.phase === 'fin') settleRound(table);
    force((x) => x + 1);
  };

  const start = () => {
    if (stake <= 0 || !takeBet(stake)) return;
    audio.ui();
    const t = deal(shoe.current, stake);
    shoe.current = t.shoe;
    setTable(t);
    if (t.phase === 'fin') settleRound(t);
  };

  const addChip = () => {
    if (playing) return;
    if (finished) setTable(null);
    if (stake + chip <= credits) {
      audio.ui();
      setStake(stake + chip);
    }
  };

  const dealerShown = table ? (finished ? table.dealer : [table.dealer[0]]) : [];

  return (
    <div className="bj">
      <div className="bj-felt">
        <div className="bj-row">
          <div className="bj-label">
            Crupier {table && <b>{handValue(dealerShown).total}</b>}
          </div>
          <div className="bj-cards">
            {table?.dealer.map((c, i) => <CardView key={i} card={c} i={i} hidden={!finished && i === 1} />)}
          </div>
        </div>
        <p className="bj-rules">BLACKJACK PAGA 3:2 · EL CRUPIER SE PLANTA EN 17</p>
        <div className="bj-hands">
          {table?.hands.map((h, i) => {
            const res = finished ? outcome(h, table.dealer) : null;
            return (
              <div key={i} className={'bj-row' + (playing && table.active === i && table.hands.length > 1 ? ' active' : '')}>
                <div className="bj-cards">
                  {h.cards.map((c, j) => (
                    <CardView key={j} card={c} i={j} />
                  ))}
                </div>
                <div className="bj-label">
                  Tú <b>{handValue(h.cards).total}</b> · {fmt(h.bet)}
                  {res && <em className={'bj-res ' + res}>{LABEL[res]}</em>}
                </div>
              </div>
            );
          })}
          {!table && (
            <button className="bj-spot" onClick={addChip} aria-label="Añadir ficha a la apuesta">
              {stake > 0 ? fmt(stake) : 'Toca para apostar'}
            </button>
          )}
        </div>
      </div>

      {playing ? (
        <div className="cas-actions">
          <button className="btn" onClick={() => act(hit)}>
            Pedir
          </button>
          <button className="btn primary" onClick={() => act(stand)}>
            Plantarse
          </button>
          <button
            className="btn"
            disabled={!canDouble(table) || table.hands[table.active].bet > credits}
            onClick={() => takeBet(table.hands[table.active].bet) && act(double)}
          >
            Doblar
          </button>
          <button className="btn" disabled={!canSplit(table) || table.hands[0].bet > credits} onClick={() => takeBet(table.hands[0].bet) && act(split)}>
            Dividir
          </button>
        </div>
      ) : (
        <>
          <ChipPicker value={chip} onChange={setChip} />
          <div className="cas-actions">
            <span className="cas-stake">Apuesta: {fmt(stake)}</span>
            <button className="btn small" disabled={stake + chip > credits} onClick={addChip}>
              + {fmt(chip)}
            </button>
            <button className="btn ghost small" disabled={!stake} onClick={() => (setTable(null), setStake(0))}>
              Borrar
            </button>
            <button className="btn primary" disabled={!stake || stake > credits} onClick={start}>
              {finished ? 'Otra mano' : 'Repartir'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
