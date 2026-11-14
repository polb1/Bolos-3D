import { click, useEsc } from '../../../ui/common';
import { MuteButton } from '../../../ui/MuteButton';
import { worldRef } from '../../../world/instance';
import { foosRef } from '../instance';
import { MY_ROD_NAMES, useFoosStore, type FoosCam } from '../store';
import './foosball.css';

const LEVELS = ['Fácil', 'Normal', 'Difícil'];
const LEVEL_HINTS = ['Reacciona despacio y falla más', 'Defiende con equilibrio y ataca a veces', 'Bien colocada, rápida y precisa'];
const GOALS = [3, 5, 7, 10];
const CAMS: Array<[FoosCam, string]> = [['jugador', 'Tras tu portería'], ['lateral', 'Lateral'], ['cenital', 'Cenital']];
const start = click(() => foosRef.current?.start());
const toMenu = () => (foosRef.current ? foosRef.current.quit() : useFoosStore.getState().set({ screen: 'menu' }));
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function Options() {
  const { level, goalsToWin, sens, assist, cam, setPref } = useFoosStore();
  return (
    <div className="foos-options">
      <div className="opt-group" role="radiogroup" aria-label="Nivel de la IA">
        <span className="foos-label">Rival</span>
        <div className="opt-row">
          {LEVELS.map((l, i) => (
            <button key={l} role="radio" aria-checked={i === level} className={'opt' + (i === level ? ' selected' : '')} onClick={click(() => setPref({ level: i }))}>
              {l}
            </button>
          ))}
        </div>
        <small>{LEVEL_HINTS[level]}</small>
      </div>
      <div className="opt-group" role="radiogroup" aria-label="Goles para ganar">
        <span className="foos-label">Goles para ganar</span>
        <div className="opt-row">
          {GOALS.map((g) => (
            <button key={g} role="radio" aria-checked={g === goalsToWin} className={'opt' + (g === goalsToWin ? ' selected' : '')} onClick={click(() => setPref({ goalsToWin: g }))}>
              {g}
            </button>
          ))}
        </div>
      </div>
      <label className="foos-range">
        <span>
          Sensibilidad <b>{Math.round(sens * 100)} %</b>
        </span>
        <input type="range" min={0.5} max={2} step={0.05} value={sens} onChange={(e) => setPref({ sens: Number(e.target.value) })} />
      </label>
      <label className="foos-check">
        <input type="checkbox" checked={assist} onChange={(e) => setPref({ assist: e.target.checked })} />
        Asistencia: las barras que no controlas siguen la pelota para defender
      </label>
      <div className="opt-group" role="radiogroup" aria-label="Cámara">
        <span className="foos-label">Cámara (C)</span>
        <div className="opt-row">
          {CAMS.map(([c, name]) => (
            <button key={c} role="radio" aria-checked={c === cam} className={'opt' + (c === cam ? ' selected' : '')} onClick={click(() => (setPref({ cam: c }), window.dispatchEvent(new Event('resize'))))}>
              {name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Menu() {
  useEsc(() => worldRef.current?.leave());
  return (
    <div className="screen">
      <div className="menu-hero">
        <div className="menu-topbar">
          <span />
          <MuteButton />
        </div>
        <h1 className="game-title big">
          FUTBO<span>LÍN</span>
        </h1>
        <p className="menu-tagline">Mesa profesional · barras independientes · rojos contra azules</p>
        <div className="menu-buttons">
          <button className="btn primary xl" onClick={start} autoFocus>
            ▶ Jugar contra la IA
          </button>
          <Options />
          <button className="btn menu" onClick={click(() => useFoosStore.getState().set({ screen: 'controls' }))}>
            Cómo se juega
          </button>
          <button className="btn ghost" onClick={click(() => worldRef.current?.leave())}>
            ← Volver al local (ESC)
          </button>
        </div>
      </div>
    </div>
  );
}

function Controls() {
  useEsc(toMenu);
  return (
    <div className="screen">
      <div className="panel hockey-panel foos-help">
        <h2>Cómo se juega</h2>
        <ul className="hockey-help">
          <li><b>Tu equipo</b>: los rojos. Atacas hacia la portería del fondo. Controlas una barra cada vez (su empuñadura se ilumina): Portero, Defensa, Medios o Delanteros.</li>
          <li><b>Elegir barra</b>: el juego elige la que puede jugar la pelota; pulsa 1–4 (o los botones) para elegirla tú, Q / E para cambiar, Tab para volver a automático.</li>
          <li><b>Ratón</b> (haz clic en la mesa para capturarlo): izquierda / derecha desliza la barra; arriba / abajo la gira. Un gesto rápido hacia arriba es un disparo fuerte; uno lento, un pase o un control. Clic izquierdo: disparo a tope. Clic derecho (mantener): levanta los muñecos para que pase la pelota. Rueda: girar poco a poco.</li>
          <li><b>Teclado</b>: A / D o ← → deslizan. W / S o ↑ ↓ giran (más rápido cuanto más tiempo). Espacio: disparo. Mayús: levantar. C: cámara. P o ESC: pausa.</li>
          <li><b>Móvil</b>: arrastra sobre la mesa (lado = deslizar, arriba = chutar con la fuerza del gesto). Botones para chutar, levantar y elegir barra.</li>
          <li><b>Física</b>: la pelota sale con la velocidad real del pie que la golpea y del lado que la toca; rebota en paredes, postes y muñecos. Si queda fuera del alcance de todos, se vuelve a sacar desde el lateral.</li>
        </ul>
        <button className="btn primary" onClick={click(toMenu)}>
          Volver
        </button>
      </div>
    </div>
  );
}

function RodPicker() {
  const { active, auto } = useFoosStore();
  return (
    <div className="foos-rods" role="radiogroup" aria-label="Barra que controlas">
      {MY_ROD_NAMES.map((n, i) => (
        <button key={n} role="radio" aria-checked={i === active} className={i === active ? 'on' : ''} onClick={() => foosRef.current?.selectRod(i)} title={`Tecla ${i + 1}`}>
          <small>{i + 1}</small>
          {n}
        </button>
      ))}
      <button className={'auto' + (auto ? ' on' : '')} onClick={() => foosRef.current?.selectRod(null)} title="Tab">
        Auto
      </button>
    </div>
  );
}

function Hud() {
  const { score, banner, time, goalsToWin, level } = useFoosStore();
  return (
    <>
      <div className="foos-board" role="status" aria-label="Marcador">
        <div className="fb-team home">
          <span>LOCAL · Tú</span>
          <b>{score[0]}</b>
        </div>
        <div className="fb-mid">
          <b>{mmss(time)}</b>
          <small>a {goalsToWin} goles</small>
        </div>
        <div className="fb-team away">
          <b>{score[1]}</b>
          <span>VISITANTE · IA {LEVELS[level]}</span>
        </div>
      </div>
      <div className="hud-corner right">
        <button className="icon-btn" aria-label="Pausa" title="Pausa (P / ESC)" onClick={() => foosRef.current?.pauseGame()}>❚❚</button>
      </div>
      <RodPicker />
      <div className="foos-touch mobile-only">
        <button className="foos-lift" onPointerDown={() => foosRef.current?.setLift(true)} onPointerUp={() => foosRef.current?.setLift(false)} onPointerLeave={() => foosRef.current?.setLift(false)}>
          Levantar
        </button>
        <button className="foos-shoot" onPointerDown={() => foosRef.current?.shoot()}>
          Chutar
        </button>
      </div>
      <p className="foos-tip desktop-only">Clic en la mesa para controlar con el ratón · 1–4 barra · Espacio chuta · Mayús levanta · C cámara · P pausa</p>
      {banner && (
        <div key={banner.n} className={'hockey-goal ' + (banner.mine ? 'p1' : 'p2')}>
          {banner.text}
        </div>
      )}
    </>
  );
}

function Paused() {
  useEsc(() => foosRef.current?.resume());
  return (
    <div className="screen">
      <div className="panel hockey-panel">
        <h2>Pausa</h2>
        <button className="btn primary" onClick={click(() => foosRef.current?.resume())} autoFocus>
          Reanudar
        </button>
        <button className="btn menu" onClick={start}>
          Reiniciar partida
        </button>
        <Options />
        <button className="btn ghost" onClick={click(toMenu)}>
          Salir al menú
        </button>
      </div>
    </div>
  );
}

function End() {
  const { result, level, time } = useFoosStore();
  useEsc(toMenu);
  return (
    <div className="screen">
      <div className="panel hockey-panel">
        <h2>{result}</h2>
        <p className="tagline">
          IA {LEVELS[level]} · {mmss(time)} de partido
        </p>
        <button className="btn primary" onClick={start} autoFocus>
          Otra partida
        </button>
        <button className="btn ghost" onClick={click(toMenu)}>
          Menú
        </button>
      </div>
    </div>
  );
}

export function FoosballUI() {
  const screen = useFoosStore((s) => s.screen);
  return (
    <>
      {(screen === 'playing' || screen === 'paused') && <Hud />}
      {screen === 'menu' && <Menu />}
      {screen === 'controls' && <Controls />}
      {screen === 'paused' && <Paused />}
      {screen === 'end' && <End />}
    </>
  );
}
