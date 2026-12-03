import '@fontsource/press-start-2p';
import { useEffect, useState } from 'react';
import { audio } from '../../audio/AudioEngine';
import { useGameStore } from '../../store/useGameStore';
import type { TableId } from '../online/types';
import { fmt, serverNow, useCasinoStore, useMe } from '../useCasinoStore';
import { Blackjack } from './Blackjack';
import { Horses } from './Horses';
import { Poker } from './Poker';
import { Px, type SpriteName } from './pixel';
import { Roulette } from './Roulette';
import { Slots } from './Slots';
import './casino.css';

const GAMES: Array<{ id: TableId; name: string; icon: SpriteName; desc: string }> = [
  { id: 'poker', name: 'Póker', icon: 'fichas', desc: "Texas Hold'em sin límite, de 2 a 8 jugadores." },
  { id: 'ruleta', name: 'Ruleta', icon: 'ruleta', desc: 'Europea, un cero. Plenos, colores, docenas.' },
  { id: 'blackjack', name: 'Blackjack', icon: 'cartas', desc: 'Hasta 5 asientos contra el crupier. 3:2.' },
  { id: 'caballos', name: 'Carreras', icon: 'caballo1', desc: 'Seis caballos, cuotas y carrera en directo.' },
  { id: 'slots', name: 'Tragaperras', icon: 'maquina', desc: 'Frutas, Diamantes y Lima Neón.' },
];

/** Seconds left until a server deadline (re-renders itself every 250 ms). */
export function Countdown({ deadline, label }: { deadline: number | null; label: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (deadline === null) return;
    const h = setInterval(() => tick((x) => x + 1), 250);
    return () => clearInterval(h);
  }, [deadline]);
  if (deadline === null) return null;
  const s = Math.max(0, Math.ceil((deadline - serverNow()) / 1000));
  return (
    <span className={'cas-count' + (s <= 3 ? ' hot' : '')}>
      {label} {s}s
    </span>
  );
}

function Credits() {
  const me = useMe();
  const send = useCasinoStore((s) => s.send);
  const [delta, setDelta] = useState<{ id: number; amount: number } | null>(null);
  const [prev, setPrev] = useState<number | null>(null);
  const balance = me?.balance ?? 0;
  useEffect(() => {
    if (prev !== null && balance !== prev) setDelta({ id: Date.now(), amount: balance - prev });
    setPrev(balance);
  }, [balance]);
  return (
    <div className="cas-credits">
      <span className="cas-balance" aria-live="polite">
        <Px name="moneda" scale={2} /> {fmt(balance)}
        {delta && (
          <i key={delta.id} className={'cas-delta ' + (delta.amount >= 0 ? 'up' : 'down')}>
            {delta.amount >= 0 ? '+' : '−'}
            {fmt(Math.abs(delta.amount))}
          </i>
        )}
      </span>
      <button className="pxbtn small" onClick={() => (audio.ui(), send({ t: 'c.refill' }))} title="Recargar fichas de juego gratis" aria-label="Recargar fichas">
        +<span className="cas-refill-txt"> RECARGAR</span>
      </button>
    </div>
  );
}

/** Create or join a casino with friends, or see who's in yours. */
function FriendsPanel() {
  const { mode, view, connecting, error, createOnline, joinOnline, leaveOnline } = useCasinoStore();
  const names = useGameStore((s) => s.settings.names);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const [code, setCode] = useState('');
  const name = names[0];

  if (mode === 'online' && view) {
    return (
      <section className="pxpanel cas-friends">
        <h3>
          CASINO <b className="cas-code">{view.code}</b>
        </h3>
        <p className="cas-note">Pasa el código a tus amigos: comparten las mesas y cada uno tiene sus fichas.</p>
        <ul className="cas-people">
          {view.players
            .filter((p) => !p.bot)
            .map((p) => (
              <li key={p.id} className={p.id === view.you ? 'me' : ''}>
                <span>
                  {p.id === view.hostId ? '★ ' : ''}
                  {p.name}
                </span>
                <span className="cas-people-at">{p.at ? GAMES.find((g) => g.id === p.at)?.name : 'Sala'}</span>
                <b>{fmt(p.balance)}</b>
              </li>
            ))}
        </ul>
        <button className="pxbtn ghost small" onClick={leaveOnline}>
          SALIR DEL CASINO
        </button>
      </section>
    );
  }
  return (
    <section className="pxpanel cas-friends">
      <h3>JUGAR CON AMIGOS</h3>
      <p className="cas-note">Ruleta, blackjack, carreras y póker en las mismas mesas. Fichas de simulación.</p>
      <label className="cas-field">
        <span>NOMBRE</span>
        <input className="pxinput" maxLength={14} value={name} onChange={(e) => updateSettings({ names: [e.target.value, names[1]] })} />
      </label>
      <div className="cas-row">
        <button className="pxbtn primary" disabled={connecting} onClick={() => (audio.unlock(), createOnline(name))}>
          CREAR CASINO
        </button>
      </div>
      <div className="cas-row">
        <input
          className="pxinput code"
          placeholder="CÓDIGO"
          maxLength={5}
          value={code}
          aria-label="Código del casino"
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && code.length === 5 && joinOnline(code, name)}
        />
        <button className="pxbtn" disabled={connecting || code.length !== 5} onClick={() => (audio.unlock(), joinOnline(code, name))}>
          UNIRME
        </button>
      </div>
      {connecting && <p className="cas-note">CONECTANDO…</p>}
      {error && <p className="cas-error">{error}</p>}
    </section>
  );
}

/** Live wins of everyone at the casino. */
function Feed() {
  const feed = useCasinoStore((s) => s.view?.feed ?? []);
  const items = feed.slice(-5);
  if (!items.length) return null;
  return (
    <ul className="cas-feed" aria-live="polite">
      {items.map((f) => (
        <li key={f.id} className={f.kind}>
          {f.text}
        </li>
      ))}
    </ul>
  );
}

/** A separate room of the app: play-money casino, solo or with friends. */
export function Casino() {
  const [game, setGame] = useState<TableId | null>(null);
  const setScreen = useGameStore((s) => s.setScreen);
  const { start, send, view, mode } = useCasinoStore();
  useEffect(() => start(), [start]);
  const current = GAMES.find((g) => g.id === game);

  const open = (id: TableId | null) => {
    audio.unlock();
    audio.ui();
    setGame(id);
    send({ t: 'c.goto', table: id });
  };

  if (!view) return null;
  return (
    <div className="casino">
      <header className="cas-top">
        <div className="cas-nav">
          <button className="pxbtn small ghost" onClick={() => (game ? open(null) : (audio.ui(), setScreen('menu')))}>
            ◀ {game ? 'CASINO' : 'BOLERA'}
          </button>
          <h1 className="cas-title">
            {current ? (
              <>
                <Px name={current.icon} scale={2} /> {current.name.toUpperCase()}
              </>
            ) : (
              <>
                CASINO <span>3D</span>
              </>
            )}
          </h1>
          {mode === 'online' && <span className="cas-code small">{view.code}</span>}
        </div>
        <Credits />
      </header>

      <main className="cas-main">
        {!game && (
          <>
            <p className="cas-note">FICHAS DE JUEGO SIN VALOR REAL · RECARGA GRATIS CUANDO QUIERAS</p>
            <div className="cas-lobby">
              {GAMES.map((g) => {
                const here = view.players.filter((p) => p.at === g.id && !p.bot && p.id !== view.you).length;
                return (
                  <button key={g.id} className="cas-card" onClick={() => open(g.id)}>
                    <Px name={g.icon} scale={4} />
                    <b>{g.name.toUpperCase()}</b>
                    <small>{g.desc}</small>
                    {here > 0 && <em className="cas-here">{here} {here === 1 ? 'amigo' : 'amigos'} aquí</em>}
                  </button>
                );
              })}
            </div>
            <FriendsPanel />
          </>
        )}
        {game === 'ruleta' && <Roulette />}
        {game === 'blackjack' && <Blackjack />}
        {game === 'caballos' && <Horses />}
        {game === 'slots' && <Slots />}
        {game === 'poker' && <Poker />}
      </main>
      <Feed />
    </div>
  );
}

const CHIPS = [10, 50, 100, 500, 1000, 5000];
const CHIP_COLOR: Record<number, string> = { 10: '#9fc3ee', 50: '#ff7a8a', 100: '#6ee8fa', 500: '#b06aff', 1000: '#ffd23f', 5000: '#d8f24a' };

export function ChipPicker({ value, onChange, disabled }: { value: number; onChange(v: number): void; disabled?: boolean }) {
  return (
    <div className="cas-chips" role="radiogroup" aria-label="Valor de la ficha">
      {CHIPS.map((c) => (
        <button
          key={c}
          role="radio"
          aria-checked={value === c}
          disabled={disabled}
          className={'pxchip' + (value === c ? ' on' : '')}
          style={{ ['--c' as string]: CHIP_COLOR[c] }}
          onClick={() => (audio.ui(), onChange(c))}
        >
          {c >= 1000 ? `${c / 1000}K` : c}
        </button>
      ))}
    </div>
  );
}

/** Plays a reward sound sized to the win. */
export function winSound(win: number, stake: number) {
  if (win <= stake) return;
  if (win >= stake * 10) audio.strike(true);
  else audio.spare(true);
}

/** Display name for a player id in the current view. */
export function useNames() {
  const players = useCasinoStore((s) => s.view?.players ?? []);
  return (id: string) => players.find((p) => p.id === id)?.name ?? '—';
}
