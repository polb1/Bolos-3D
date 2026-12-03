import { useState } from 'react';
import { audio } from '../../audio/AudioEngine';
import { useGameStore } from '../../store/useGameStore';
import { fmt, useCasinoStore } from '../useCasinoStore';
import { Blackjack } from './Blackjack';
import { Horses } from './Horses';
import { Roulette } from './Roulette';
import { Slots } from './Slots';
import './casino.css';

type GameId = 'ruleta' | 'blackjack' | 'caballos' | 'slots';

const GAMES: Array<{ id: GameId; name: string; icon: string; desc: string }> = [
  { id: 'ruleta', name: 'Ruleta', icon: '🎡', desc: 'Europea, un solo cero. Plenos, colores, docenas y columnas.' },
  { id: 'blackjack', name: 'Blackjack', icon: '🃏', desc: '6 barajas, el crupier se planta en 17. Blackjack paga 3:2.' },
  { id: 'caballos', name: 'Carreras', icon: '🏇', desc: 'Seis caballos, cuotas en directo y carrera animada.' },
  { id: 'slots', name: 'Tragaperras', icon: '🎰', desc: 'Frutas Clásicas, Diamantes y Lima Neón.' },
];

function Credits() {
  const credits = useCasinoStore((s) => s.credits);
  const delta = useCasinoStore((s) => s.delta);
  const refill = useCasinoStore((s) => s.refill);
  return (
    <div className="cas-credits">
      <span className="cas-balance" aria-live="polite">
        🪙 {fmt(credits)}
        {delta && (
          <i key={delta.id} className={'cas-delta ' + (delta.amount >= 0 ? 'up' : 'down')}>
            {delta.amount >= 0 ? '+' : '−'}
            {fmt(Math.abs(delta.amount))}
          </i>
        )}
      </span>
      <button className="btn small" onClick={() => (audio.ui(), refill())} title="Recargar fichas de juego gratis" aria-label="Recargar fichas">
        +<span className="cas-refill-txt"> Recargar</span>
      </button>
    </div>
  );
}

/** A separate room of the app: play-money casino games. */
export function Casino() {
  const [game, setGame] = useState<GameId | null>(null);
  const setScreen = useGameStore((s) => s.setScreen);
  const stats = useCasinoStore();
  const current = GAMES.find((g) => g.id === game);

  return (
    <div className="casino">
      <header className="cas-top">
        <div className="cas-nav">
          {game ? (
            <button className="btn small ghost" onClick={() => (audio.ui(), setGame(null))}>
              ← Casino
            </button>
          ) : (
            <button className="btn small ghost" onClick={() => (audio.ui(), setScreen('menu'))}>
              ← Bolera
            </button>
          )}
          <h1 className="cas-title">
            {current ? (
              <>
                {current.icon} {current.name}
              </>
            ) : (
              <>
                CASINO <span>3D</span>
              </>
            )}
          </h1>
        </div>
        <Credits />
      </header>

      <main className="cas-main">
        {!game && (
          <>
            <p className="cas-note">Fichas de juego sin valor real · recarga gratis cuando quieras</p>
            <div className="cas-lobby">
              {GAMES.map((g) => (
                <button key={g.id} className="cas-card" onClick={() => (audio.unlock(), audio.ui(), setGame(g.id))}>
                  <span className="cas-card-icon">{g.icon}</span>
                  <b>{g.name}</b>
                  <small>{g.desc}</small>
                </button>
              ))}
            </div>
            <p className="stats-line">
              Mayor premio {fmt(stats.biggestWin)} · apostado en total {fmt(stats.wagered)}
            </p>
          </>
        )}
        {game === 'ruleta' && <Roulette />}
        {game === 'blackjack' && <Blackjack />}
        {game === 'caballos' && <Horses />}
        {game === 'slots' && <Slots />}
      </main>
    </div>
  );
}

const CHIPS = [10, 50, 100, 500, 1000, 5000];

export function ChipPicker({ value, onChange, disabled }: { value: number; onChange(v: number): void; disabled?: boolean }) {
  return (
    <div className="cas-chips" role="radiogroup" aria-label="Valor de la ficha">
      {CHIPS.map((c) => (
        <button
          key={c}
          role="radio"
          aria-checked={value === c}
          disabled={disabled}
          className={'cas-chip c' + c + (value === c ? ' on' : '')}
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
  if (win <= 0) return;
  if (win >= stake * 10) audio.strike(true);
  else audio.spare(win > stake);
}
