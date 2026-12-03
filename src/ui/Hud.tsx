import { teamOf } from '../config/teams';
import { gameRef } from '../game/instance';
import { teamScores } from '../game/match';
import { currentScore } from '../scoring/scoring';
import { turnState } from '../scoring/scoring';
import { useGameStore } from '../store/useGameStore';
import { MuteButton } from './MuteButton';
import { ScoreSheet } from './ScoreSheet';
import { TouchControls } from './TouchControls';

/** True unless it's another online player's turn. */
function useMyTurn() {
  return useGameStore((s) => !s.online || s.players[s.current]?.id === s.online.you);
}

function Scoreboard() {
  const players = useGameStore((s) => s.players);
  const current = useGameStore((s) => s.current);
  const online = useGameStore((s) => !!s.online);
  if (online) {
    // Team play can have up to 16 bowlers: team totals plus the bowler on the lane.
    const teams = teamScores(players, (p) => currentScore(p.rolls)).sort((a, b) => a.team - b.team);
    return (
      <div id="scoreboard">
        <div className="team-bar">
          {teams.map((t) => (
            <span key={t.team} className="team-chip" style={{ borderColor: teamOf(t.team).color, color: teamOf(t.team).color }}>
              {teamOf(t.team).name} <b>{t.total}</b>
            </span>
          ))}
        </div>
        {players[current] && <ScoreSheet player={players[current]} active />}
      </div>
    );
  }
  return (
    <div id="scoreboard">
      {players.map((p, i) => (
        <ScoreSheet key={i} player={p} active={i === current} />
      ))}
    </div>
  );
}

function TurnPill() {
  const mine = useMyTurn();
  const player = useGameStore((s) => s.players[s.current]);
  const phase = useGameStore((s) => s.phase);
  if (mine || !player || (phase !== 'aim' && phase !== 'grab')) return null;
  const team = teamOf(player.team);
  return (
    <div className="turn-pill">
      <i style={{ background: team.color }} /> Lanza <b>{player.name}</b> · {team.name}
    </div>
  );
}

/** The throw is the drag itself, so this only coaches and reports. */
function ThrowCoach() {
  const phase = useGameStore((s) => s.phase);
  const last = useGameStore((s) => s.lastThrow);
  const mine = useMyTurn();
  if ((phase === 'aim' || phase === 'grab') && !mine) return null;
  if (phase === 'aim' || phase === 'grab') {
    return (
      <div id="throw-coach" className={phase === 'grab' ? 'holding' : ''}>
        {phase === 'grab' ? (
          <>Echa la bola atrás y lánzala hacia los bolos · <b>sale sola al llegar a la línea</b></>
        ) : (
          <>Agarra la bola y arrástrala para lanzar</>
        )}
      </div>
    );
  }
  if (!last || phase !== 'rolling') return null;
  const spin = Math.round(last.spin * 100);
  return (
    <div id="throw-coach" className="report">
      <b>{last.kmh.toFixed(0)} km/h</b> · {last.angleDeg >= 0 ? '+' : ''}
      {last.angleDeg.toFixed(1)}° · efecto {spin > 0 ? '↪' : spin < 0 ? '↩' : ''}
      {Math.abs(spin)}
    </div>
  );
}

function SpinPanel() {
  const aim = useGameStore((s) => s.aim);
  const phase = useGameStore((s) => s.phase);
  const mine = useMyTurn();
  if (!mine || (phase !== 'aim' && phase !== 'grab')) return null;
  const spin = Math.round(aim.spin * 100);
  return (
    <div id="aim-panel">
      <div className="aim-row">
        <span className="lbl">MUÑECA</span>
        <div className="aim-track">
          <i className="aim-knob" style={{ left: `${50 + aim.spin * 50}%` }} />
        </div>
        <span className="val">{spin > 0 ? '↪' : spin < 0 ? '↩' : ''}{Math.abs(spin)}</span>
      </div>
      <div className="aim-hint">
        <b>Q/E</b> o rueda: efecto de muñeca · curvar el gesto al soltar también da efecto
      </div>
    </div>
  );
}

function Banner() {
  const banner = useGameStore((s) => s.banner);
  if (!banner) return null;
  return (
    <div id="banner" key={banner.id} className={banner.kind}>
      <div id="banner-text">{banner.title}</div>
      <div id="banner-sub">{banner.sub}</div>
    </div>
  );
}

function Cine() {
  const on = useGameStore((s) => s.cine);
  const players = useGameStore((s) => s.players);
  const current = useGameStore((s) => s.current);
  const p = players[current];
  const ts = p ? turnState(p.rolls) : null;
  return (
    <div id="cine" className={on ? 'on' : ''}>
      <div className="bar top" />
      <div className="bar bottom" />
      <div id="cine-tag">
        <i className="dot-live" /> EN PISTA{ts ? ` · FRAME ${ts.frame + 1} · BOLA ${ts.ball + 1}` : ''}
      </div>
    </div>
  );
}

function TvSkip() {
  const tv = useGameStore((s) => s.tv);
  if (!tv) return null;
  return (
    <div id="tv-skip">
      <i className="dot-live" /> EN PANTALLA · toca o pulsa ESPACIO para saltar
    </div>
  );
}

export function Hud() {
  const screen = useGameStore((s) => s.screen);
  return (
    <div id="hud">
      <Cine />
      <Scoreboard />
      <div className="hud-corner left">
        <button className="icon-btn" onClick={() => gameRef.current?.togglePause()} title="Pausa (ESC)" aria-label="Pausa">
          II
        </button>
        <button className="icon-btn" onClick={() => gameRef.current?.toggleCamera()} title="Cambiar cámara (C)" aria-label="Cambiar cámara">
          🎥
        </button>
      </div>
      <div className="hud-corner right">
        <MuteButton />
      </div>
      <Banner />
      <TvSkip />
      <TurnPill />
      <SpinPanel />
      <ThrowCoach />
      {screen === 'playing' && <TouchControls />}
    </div>
  );
}
