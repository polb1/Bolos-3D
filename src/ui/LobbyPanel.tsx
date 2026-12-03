import { useState } from 'react';
import { teamOf } from '../config/teams';
import { net } from '../net/NetClient';
import { leaveRoom } from '../net/online';
import { useGameStore } from '../store/useGameStore';

/** Room lobby: share the code, pick teams, host starts. */
export function LobbyPanel() {
  const online = useGameStore((s) => s.online);
  const [copied, setCopied] = useState(false);
  const room = online?.room;
  if (!online || !room) return null;
  const isHost = room.hostId === online.you;
  const me = room.players.find((p) => p.id === online.you);
  const format = Array.from({ length: room.teams }, (_, t) => room.players.filter((p) => p.team === t).length).join(' vs ');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the code is on screen */
    }
  };

  return (
    <div className="screen">
      <div className="panel setup-panel lobby-panel">
        <div className="setup-head">
          <h2>Sala</h2>
          <button className="room-code" onClick={copy} title="Copiar código">
            {room.code} <small>{copied ? '¡copiado!' : 'copiar'}</small>
          </button>
        </div>
        <p className="tagline">
          Comparte el código · {room.players.length}/16 jugadores · <b>{format}</b>
        </p>

        {isHost && (
          <div className="opt-group">
            <span className="lbl">Equipos</span>
            <div className="opt-row">
              {[2, 3, 4].map((n) => (
                <button key={n} className={'opt' + (room.teams === n ? ' selected' : '')} onClick={() => net.send({ t: 'teams', n })}>
                  {n} equipos
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="teams-grid" style={{ gridTemplateColumns: `repeat(${room.teams}, minmax(0, 1fr))` }}>
          {Array.from({ length: room.teams }, (_, t) => {
            const team = teamOf(t);
            const members = room.players.filter((p) => p.team === t);
            return (
              <div key={t} className="team-col" style={{ borderColor: team.color }}>
                <div className="team-name" style={{ color: team.color }}>
                  {team.name} <span>{members.length}</span>
                </div>
                {members.map((p) => (
                  <div key={p.id} className={'team-player' + (p.id === online.you ? ' me' : '')}>
                    {p.name}
                    {p.id === room.hostId && <em title="Anfitrión">★</em>}
                  </div>
                ))}
                {me?.team !== t && (
                  <button className="btn small ghost" onClick={() => net.send({ t: 'team', team: t })}>
                    Unirme a {team.name}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <p className="setup-note">Se tira por turnos alternando equipos; cada jugador hace su partida y gana el equipo con más bolos sumados.</p>
        {online.error && <p className="error-text">{online.error}</p>}
        <div className="setup-actions">
          {isHost ? (
            <button className="btn primary" onClick={() => net.send({ t: 'start' })}>
              ▶ Empezar partida
            </button>
          ) : (
            <span className="setup-note">Esperando a que el anfitrión empiece…</span>
          )}
          <button className="btn ghost" onClick={leaveRoom}>
            Salir de la sala
          </button>
        </div>
      </div>
    </div>
  );
}
