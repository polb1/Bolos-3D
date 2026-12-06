import { useEffect, useState } from 'react';
import { audio } from '../../../audio/AudioEngine';
import { useEsc } from '../../../ui/common';
import { MuteButton } from '../../../ui/MuteButton';
import { worldRef } from '../../../world/instance';
import { BLINDS, START_CHIPS, type CasinoView } from '../engine';
import { casinoRef } from '../instance';
import { bjTotal, cardName, HORSES, horseOdds, RED, SYMBOLS, type Card, type RKind } from '../rules';
import { casino, leftNow, STATIONS, useCasinoStore, type Station } from '../store';
import './casino.css';

const CHIPS = [10, 50, 100, 500, 1000, 5000];
const fmt = (n: number) => n.toLocaleString('es-ES');
const secs = (ms: number) => Math.ceil(ms / 1000);
const exit = () => {
  casino.leave();
  useCasinoStore.setState({ station: 'lobby' });
  worldRef.current?.leave();
};
const go = (station: Station) => (audio.ui(), useCasinoStore.setState({ station }));

/** Re-renders a few times a second so the table timers count down. */
function useClock() {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((n) => n + 1), 250);
    return () => clearInterval(id);
  }, []);
}

function Cards({ cards }: { cards: Card[] }) {
  return (
    <span className="cz-cards">
      {cards.map((c, i) =>
        c < 0 ? (
          <span key={i} className="cz-card back" />
        ) : (
          <span key={i} className={'cz-card' + (c >= 13 && c < 39 ? ' red' : '')}>
            {cardName(c)}
          </span>
        ),
      )}
    </span>
  );
}

function ChipPicker() {
  const { chip, set } = useCasinoStore();
  return (
    <div className="cz-chips" role="radiogroup" aria-label="Valor de la ficha">
      {CHIPS.map((c) => (
        <button key={c} role="radio" aria-checked={c === chip} className={'cz-chip v' + c + (c === chip ? ' on' : '')} onClick={() => (audio.ui(), set({ chip: c }))}>
          {c >= 1000 ? `${c / 1000}k` : c}
        </button>
      ))}
    </div>
  );
}

function Roulette({ v, at }: { v: CasinoView; at: number }) {
  const { chip } = useCasinoStore();
  const r = v.roulette;
  const open = r.phase === 'bets';
  const mine = (kind: RKind, n = 0) => r.bets.filter((b) => b.id === v.me.id && b.kind === kind && b.n === n).reduce((a, b) => a + b.amount, 0);
  const cell = (kind: RKind, n: number, label: string, cls = '') => {
    const m = mine(kind, n);
    const hit = r.phase === 'pay' && r.result !== null && r.bets.some((b) => b.kind === kind && b.n === n && b.win);
    return (
      <button key={kind + n} className={`cz-cell ${cls}${hit ? ' hit' : ''}${kind === 'num' && r.result === n && r.phase === 'pay' ? ' result' : ''}`} disabled={!open || v.me.chips < chip} onClick={() => (audio.ui(), casino.act({ a: 'rbet', kind, n, amount: chip }))}>
        {label}
        {m > 0 && <i className="cz-bet">{fmt(m)}</i>}
      </button>
    );
  };
  return (
    <div className="cz-panel cz-wide">
      <div className="cz-row">
        <b>{open ? `Apuestas: ${secs(leftNow(r.left, at))} s` : r.phase === 'spin' ? 'La bola gira…' : `Ha salido el ${r.result}`}</b>
        <span className="cz-history">
          {r.history.map((n, i) => (
            <i key={i} className={n === 0 ? 'g' : RED.has(n) ? 'r' : 'k'}>
              {n}
            </i>
          ))}
        </span>
      </div>
      <div className="cz-board">
        {cell('num', 0, '0', 'zero')}
        <div className="cz-grid">
          {[3, 2, 1].map((row) => Array.from({ length: 12 }, (_, col) => col * 3 + row).map((n) => cell('num', n, String(n), RED.has(n) ? 'red' : 'black')))}
        </div>
        <div className="cz-cols">{[2, 1, 0].map((c) => cell('col', c, '2:1'))}</div>
      </div>
      <div className="cz-outside">
        {cell('dozen', 0, '1ª 12')}
        {cell('dozen', 1, '2ª 12')}
        {cell('dozen', 2, '3ª 12')}
      </div>
      <div className="cz-outside">
        {cell('low', 0, '1-18')}
        {cell('even', 0, 'Par')}
        {cell('red', 0, 'Rojo', 'red')}
        {cell('black', 0, 'Negro', 'black')}
        {cell('odd', 0, 'Impar')}
        {cell('high', 0, '19-36')}
      </div>
      <ChipPicker />
      <Others list={r.bets.map((b) => ({ name: b.name, text: `${fmt(b.amount)} a ${b.kind === 'num' ? b.n : b.kind === 'dozen' ? `${b.n + 1}ª docena` : b.kind === 'col' ? `columna ${b.n + 1}` : b.kind}`, win: b.win }))} />
    </div>
  );
}

function Others({ list }: { list: Array<{ name: string; text: string; win?: number }> }) {
  if (!list.length) return <p className="cz-muted">Nadie ha apostado todavía.</p>;
  return (
    <ul className="cz-others">
      {list.slice(-8).map((b, i) => (
        <li key={i}>
          <b>{b.name}</b> {b.text}
          {b.win !== undefined && <em className={b.win ? 'w' : 'l'}>{b.win ? ` +${fmt(b.win)}` : ' ✗'}</em>}
        </li>
      ))}
    </ul>
  );
}

function Blackjack({ v, at }: { v: CasinoView; at: number }) {
  const { chip } = useCasinoStore();
  const bj = v.bj;
  const seat = bj.seats.findIndex((s) => s?.id === v.me.id);
  const me = bj.seats[seat];
  const myTurn = bj.phase === 'play' && bj.turn === seat;
  const dealer = bj.dealer.filter((c) => c >= 0);
  return (
    <div className="cz-panel">
      <div className="cz-row">
        <b>Banca</b> <Cards cards={bj.dealer} /> {dealer.length > 0 && <span>{bjTotal(dealer).total}</span>}
      </div>
      <ul className="cz-seats">
        {bj.seats.map((s, i) =>
          s ? (
            <li key={i} className={bj.turn === i ? 'turn' : ''}>
              <b>{s.id === v.me.id ? 'Tú' : s.name}</b> <Cards cards={s.cards} /> {s.cards.length > 0 && bjTotal(s.cards).total}
              {s.bet > 0 && <span className="cz-muted"> · {fmt(s.bet)}</span>}
              {s.result && <em className={s.win ? 'w' : 'l'}> {{ win: 'Gana', lose: 'Pierde', push: 'Empate', bj: '¡Blackjack!', bust: 'Se pasa' }[s.result]}</em>}
            </li>
          ) : (
            <li key={i} className="cz-muted">
              Asiento libre
            </li>
          ),
        )}
      </ul>
      {seat < 0 ? (
        <button className="btn primary" disabled={!bj.seats.includes(null)} onClick={() => casino.act({ a: 'bjsit' })}>
          Sentarse a la mesa
        </button>
      ) : bj.phase === 'bets' ? (
        <>
          <p>{bj.left ? `Se reparte en ${secs(leftNow(bj.left, at))} s` : 'Haz tu apuesta para empezar'}</p>
          <ChipPicker />
          <div className="cz-actions">
            <button className="btn primary" disabled={v.me.chips < chip} onClick={() => (audio.ui(), casino.act({ a: 'bjbet', amount: chip }))}>
              Apostar {fmt(chip)} {me?.bet ? `(llevas ${fmt(me.bet)})` : ''}
            </button>
            <button className="btn ghost" onClick={() => casino.act({ a: 'bjleave' })}>
              Levantarse
            </button>
          </div>
        </>
      ) : myTurn ? (
        <div className="cz-actions">
          <span>Te toca ({secs(leftNow(bj.left, at))} s)</span>
          <button className="btn primary" onClick={() => (casinoRef.current?.gesture('blackjack'), casino.act({ a: 'bj', move: 'hit' }))}>
            Pedir carta
          </button>
          <button className="btn menu" onClick={() => casino.act({ a: 'bj', move: 'stand' })}>
            Plantarse
          </button>
          <button className="btn menu" disabled={me!.cards.length !== 2 || v.me.chips < me!.bet} onClick={() => casino.act({ a: 'bj', move: 'double' })}>
            Doblar
          </button>
        </div>
      ) : (
        <p className="cz-muted">{bj.phase === 'pay' ? 'Pagando…' : 'Esperando a los demás jugadores'}</p>
      )}
    </div>
  );
}

function Poker({ v, at }: { v: CasinoView; at: number }) {
  const pk = v.poker;
  const seat = pk.seats.findIndex((s) => s?.id === v.me.id);
  const me = pk.seats[seat];
  const myTurn = pk.phase === 'hand' && pk.turn === seat && me;
  const toCall = me ? pk.curBet - me.bet : 0;
  const minTo = pk.curBet + pk.minRaise;
  const [raise, setRaise] = useState(minTo);
  const maxTo = me ? me.bet + me.stack : 0;
  const to = Math.min(maxTo, Math.max(minTo, raise));
  return (
    <div className="cz-panel">
      <div className="cz-row">
        <b>Bote {fmt(pk.pot)}</b> <Cards cards={pk.board} /> <span className="cz-muted">Ciegas {BLINDS[0]}/{BLINDS[1]}</span>
      </div>
      <ul className="cz-seats">
        {pk.seats.map((s, i) =>
          s ? (
            <li key={i} className={(pk.turn === i ? 'turn' : '') + (s.folded && pk.phase === 'hand' ? ' folded' : '')}>
              <b>{s.id === v.me.id ? 'Tú' : s.name}</b>
              {s.bot && <span className="cz-muted"> (bot)</span>} {i === pk.button && <span className="cz-btn">D</span>} · {fmt(s.stack)}
              {s.bet > 0 && <span> · apuesta {fmt(s.bet)}</span>} {s.last && <span className="cz-muted">· {s.last}</span>}
              {(s.id === v.me.id || s.hand) && s.cards.length > 0 && <Cards cards={s.cards} />}
              {s.hand && <span className="cz-muted"> {s.hand}</span>}
              {s.win ? <em className="w"> +{fmt(s.win)}</em> : null}
            </li>
          ) : null,
        )}
      </ul>
      {seat < 0 ? (
        <>
          <p className="cz-muted">Al sentarte llevas todas tus fichas a la mesa; al levantarte vuelven a tu saldo.</p>
          <button className="btn primary" disabled={v.me.chips < BLINDS[1] * 2} onClick={() => casino.act({ a: 'psit' })}>
            Sentarse ({fmt(v.me.chips)} fichas)
          </button>
        </>
      ) : myTurn ? (
        <div className="cz-actions col">
          <span>Te toca ({secs(leftNow(pk.left, at))} s)</span>
          <div className="cz-actions">
            <button className="btn ghost" onClick={() => casino.act({ a: 'p', move: 'fold', amount: 0 })}>
              No ir
            </button>
            {toCall === 0 ? (
              <button className="btn menu" onClick={() => casino.act({ a: 'p', move: 'check', amount: 0 })}>
                Pasar
              </button>
            ) : (
              <button className="btn menu" onClick={() => casino.act({ a: 'p', move: 'call', amount: 0 })}>
                Igualar {fmt(Math.min(toCall, me.stack))}
              </button>
            )}
            {maxTo > pk.curBet && (
              <button className="btn primary" onClick={() => casino.act({ a: 'p', move: 'raise', amount: to })}>
                {to >= maxTo ? 'All-in' : `Subir a ${fmt(to)}`}
              </button>
            )}
          </div>
          {maxTo > minTo && <input type="range" aria-label="Subir a" min={minTo} max={maxTo} step={BLINDS[1]} value={to} onChange={(e) => setRaise(Number(e.target.value))} />}
        </div>
      ) : (
        <div className="cz-actions">
          <span className="cz-muted">{pk.phase === 'wait' ? 'Esperando jugadores…' : pk.phase === 'show' ? 'Fin de la mano' : 'Esperando tu turno'}</span>
          <button className="btn ghost" onClick={() => casino.act({ a: 'pleave' })}>
            Levantarse
          </button>
        </div>
      )}
    </div>
  );
}

function Horses({ v, at }: { v: CasinoView; at: number }) {
  const { chip } = useCasinoStore();
  const h = v.horses;
  const open = h.phase === 'bets';
  return (
    <div className="cz-panel">
      <div className="cz-row">
        <b>{open ? `Apuestas abiertas · salida en ${secs(leftNow(h.left, at))} s` : h.phase === 'race' ? '¡En carrera!' : 'Resultado'}</b>
      </div>
      <ul className="cz-horses">
        {HORSES.map((hr, i) => {
          const mine = h.bets.filter((b) => b.id === v.me.id && b.horse === i).reduce((a, b) => a + b.amount, 0);
          return (
            <li key={i} className={h.phase === 'pay' && h.order?.[0] === i ? 'win' : ''}>
              <i className="cz-silk" style={{ background: hr.color }}>
                {i + 1}
              </i>
              <span className="cz-hname">{hr.name}</span>
              <b>{horseOdds(i)} : 1</b>
              <button className="btn menu" disabled={!open || v.me.chips < chip} onClick={() => (audio.ui(), casino.act({ a: 'hbet', horse: i, amount: chip }))}>
                +{fmt(chip)}
              </button>
              {mine > 0 && <em>{fmt(mine)}</em>}
            </li>
          );
        })}
      </ul>
      <ChipPicker />
      <Others list={h.bets.map((b) => ({ name: b.name, text: `${fmt(b.amount)} a ${HORSES[b.horse].name}`, win: b.win }))} />
    </div>
  );
}

function Slots({ v }: { v: CasinoView }) {
  const { chip } = useCasinoStore();
  const spinning = casinoRef.current?.spinning ?? false;
  return (
    <div className="cz-panel">
      <p className="cz-muted">Tres iguales pagan de 10 a 250 veces la apuesta (💎💎💎 = 250). Dos cerezas: 2 veces.</p>
      <div className="cz-reels">{v.slot && !spinning ? v.slot.reels.map((r, i) => <span key={i}>{SYMBOLS[r]}</span>) : <span>🎰</span>}</div>
      {v.slot && !spinning && <p className={v.slot.win ? 'cz-win' : 'cz-muted'}>{v.slot.win ? `¡Premio! +${fmt(v.slot.win)}` : 'Sin premio'}</p>}
      <ChipPicker />
      <button className="btn primary xl" disabled={spinning || v.me.chips < chip} onClick={() => (audio.ui(), casino.act({ a: 'slot', bet: chip }))}>
        Tirar de la palanca · {fmt(chip)}
      </button>
    </div>
  );
}

function Lobby({ v }: { v: CasinoView }) {
  return (
    <div className="cz-panel cz-lobby">
      <h2>Bienvenido al casino</h2>
      <p>Juegas con fichas de mentira: empiezas con {fmt(START_CHIPS)} y si te quedas sin nada puedes regenerarlas. {useCasinoStore.getState().online ? 'Las mesas son compartidas con todos los de tu sala.' : 'Sin conexión: juegas solo (en el póker te acompañan bots).'}</p>
      <div className="cz-actions">
        {STATIONS.map(([s, name]) => (
          <button key={s} className="btn menu" onClick={() => go(s)}>
            {name}
          </button>
        ))}
      </div>
      <p className="cz-muted">En el casino: {v.people.join(', ')}</p>
    </div>
  );
}

export function CasinoUI() {
  useClock();
  const { view: v, at, station } = useCasinoStore();
  useEsc(() => (station === 'lobby' ? exit() : go('lobby')));
  if (!v) return <div className="cz-top"><b>Entrando en el casino…</b></div>;
  const seated = v.poker.seats.find((s) => s?.id === v.me.id);
  const say = station === 'roulette' ? v.roulette.say : station === 'blackjack' ? v.bj.say : station === 'poker' ? v.poker.say : station === 'horses' ? v.horses.say : '';
  return (
    <>
      <div className="cz-top">
        <span className="cz-balance">
          🪙 {fmt(v.me.chips)}
          {seated && <small> · {fmt(seated.stack)} en la mesa de póker</small>}
        </span>
        {v.me.chips < 10 && !seated && (
          <button className="btn primary" onClick={() => (audio.ui(), casino.act({ a: 'regen' }))}>
            Regenerar {fmt(START_CHIPS)}
          </button>
        )}
        <nav className="cz-nav">
          <button className={station === 'lobby' ? 'on' : ''} onClick={() => go('lobby')}>
            Sala
          </button>
          {STATIONS.map(([s, name]) => (
            <button key={s} className={station === s ? 'on' : ''} onClick={() => go(s)}>
              {name}
            </button>
          ))}
        </nav>
        <MuteButton />
        <button className="btn ghost" onClick={exit}>
          ← Salir
        </button>
      </div>
      {say && (
        <div className="cz-say" aria-live="polite">
          <b>Crupier:</b> «{say}»
        </div>
      )}
      {station === 'lobby' && <Lobby v={v} />}
      {station === 'roulette' && <Roulette v={v} at={at} />}
      {station === 'blackjack' && <Blackjack v={v} at={at} />}
      {station === 'poker' && <Poker v={v} at={at} />}
      {station === 'horses' && <Horses v={v} at={at} />}
      {station === 'slots' && <Slots v={v} />}
    </>
  );
}
