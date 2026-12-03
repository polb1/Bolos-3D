import { teamOf } from '../config/teams';
import { gameRef } from '../game/instance';
import { teamScores } from '../game/match';
import { net } from '../net/NetClient';
import { leaveRoom } from '../net/online';
import { currentScore, gameStats } from '../scoring/scoring';
import { useGameStore } from '../store/useGameStore';
import { ScoreSheet } from './ScoreSheet';

function OnlineEnd() {
  const players = useGameStore((s) => s.players);
  const online = useGameStore((s) => s.online)!;
  const newRecord = useGameStore((s) => s.newRecord);
  const teams = teamScores(players, (p) => currentScore(p.rolls));
  const tie = teams.length > 1 && teams[0].total === teams[1].total;
  const isHost = online.room?.hostId === online.you;
  const mine = players.find((p) => p.id === online.you);
  return (
    <div className="screen">
      <div className="panel end-panel">
        <h2 style={{ color: tie ? undefined : teamOf(teams[0]?.team).color }}>
          {tie ? '¡Empate!' : `¡Gana el equipo ${teamOf(teams[0]?.team).name}!`}
        </h2>
        {newRecord && <div className="end-record">★ NUEVO RÉCORD PERSONAL ★</div>}
        <div className="end-teams">
          {teams.map((t, i) => (
            <div key={t.team} className="end-team" style={{ borderColor: teamOf(t.team).color }}>
              <span style={{ color: teamOf(t.team).color }}>
                {i + 1}. {teamOf(t.team).name} · {t.players} {t.players === 1 ? 'jugador' : 'jugadores'}
              </span>
              <b>{t.total}</b>
            </div>
          ))}
        </div>
        {mine && <p className="stats-line">Tu partida: {currentScore(mine.rolls)} bolos</p>}
        <div className="end-sheets">
          {players.map((p, i) => (
            <ScoreSheet key={i} player={p} active={false} />
          ))}
        </div>
        {isHost ? (
          <button className="btn primary" onClick={() => net.send({ t: 'lobby' })} autoFocus>
            Volver a la sala
          </button>
        ) : (
          <p className="setup-note">Esperando a que el anfitrión vuelva a la sala…</p>
        )}
        <button className="btn ghost" onClick={() => (gameRef.current?.quitToMenu(), leaveRoom())}>
          Salir de la sala
        </button>
      </div>
    </div>
  );
}

export function EndPanel() {
  const players = useGameStore((s) => s.players);
  const newRecord = useGameStore((s) => s.newRecord);
  const online = useGameStore((s) => !!s.online);
  if (online) return <OnlineEnd />;

  const scores = players.map((p) => currentScore(p.rolls));
  const best = Math.max(...scores);
  const winner = scores.indexOf(best);

  let title = 'Partida terminada';
  if (best === 300) title = '¡PARTIDA PERFECTA!';
  else if (players.length > 1) title = scores.every((s) => s === best) ? '¡Empate!' : `¡Gana ${players[winner].name}!`;
  else if (best >= 200) title = '¡Partidón!';

  const stats = gameStats(players[winner].rolls);
  return (
    <div className="screen">
      <div className="panel end-panel">
        <h2>{title}</h2>
        {newRecord && <div className="end-record">★ NUEVO RÉCORD ★</div>}
        <div className="end-score">{best}</div>
        <p className="stats-line">
          {stats.strikes} strikes · {stats.spares} spares · {stats.opens} frames abiertos
          {stats.fouls ? ` · ${stats.fouls} faltas` : ''}
        </p>
        <div className="end-sheets">
          {players.map((p, i) => (
            <ScoreSheet key={i} player={p} active={false} />
          ))}
        </div>
        <button className="btn primary" onClick={() => gameRef.current?.startMatch()} autoFocus>
          Jugar otra vez
        </button>
        <button className="btn ghost" onClick={() => gameRef.current?.quitToMenu()}>
          Menú principal
        </button>
      </div>
    </div>
  );
}
