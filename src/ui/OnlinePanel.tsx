import { useState } from 'react';
import { audio } from '../audio/AudioEngine';
import { createRoom, joinRoom } from '../net/online';
import { useGameStore } from '../store/useGameStore';

/** Create a room or join one with its code. */
export function OnlinePanel() {
  const settings = useGameStore((s) => s.settings);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const online = useGameStore((s) => s.online);
  const setScreen = useGameStore((s) => s.setScreen);
  const setOnline = useGameStore((s) => s.setOnline);
  const [code, setCode] = useState('');
  const name = settings.names[0];
  const busy = !!online?.connecting;

  const setName = (v: string) => updateSettings({ names: [v, settings.names[1]] });

  return (
    <div className="screen">
      <div className="panel setup-panel">
        <div className="setup-head">
          <h2>Salas online</h2>
        </div>
        <p className="tagline">Partidas por equipos: 2v2, 4v4, 5v5… hasta 16 jugadores y 4 equipos.</p>
        <div className="setup-grid">
          <div className="opt-group">
            <label htmlFor="online-name">Tu nombre</label>
            <input id="online-name" className="text-input" maxLength={14} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        <div className="setup-actions">
          <button className="btn primary" disabled={busy} onClick={() => (audio.unlock(), createRoom(name))}>
            Crear sala
          </button>
        </div>
        <div className="join-row">
          <input
            className="text-input code-input"
            placeholder="CÓDIGO"
            maxLength={5}
            value={code}
            aria-label="Código de la sala"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && code.length === 5 && joinRoom(code, name)}
          />
          <button className="btn" disabled={busy || code.length !== 5} onClick={() => (audio.unlock(), joinRoom(code, name))}>
            Unirme
          </button>
        </div>
        {busy && <p className="setup-note">Conectando…</p>}
        {online?.error && <p className="error-text">{online.error}</p>}
        <button className="btn ghost" onClick={() => (setOnline(null), setScreen('menu'))}>
          Volver
        </button>
      </div>
    </div>
  );
}
