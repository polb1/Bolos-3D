# Bolera 3D — contexto para Claude

Simulador de bolos de diez en el navegador. Repo: https://github.com/polb1/Bolos-3D (rama `main`). Lee también `README.md` y `REVERSE_ENGINEERING.md`. Responde en español.

## Origen
Reconstrucción inspirada en https://padel-mto1.onrender.com/ (simulador de pádel 3D). De la referencia se toman el estilo y la estructura, nunca sus recursos: azul marino `#0a1020`, acento lima `#d8f24a`, puntuaciones en dorado, paneles de cristal con desenfoque, menú central con chips, ajustes en pestañas, banner central y barras de cine.

## Stack
Vite + TypeScript + React 19 (solo la interfaz) + Zustand + Three.js imperativo dentro de la clase `Game` + Rapier (`@dimforge/rapier3d-compat`) + Web Audio sintetizado (sin archivos de audio) + Vitest.

## Arquitectura (`src/`)
- `config/`: `constants.ts` (medidas reglamentarias y parámetros físicos), `settings.ts`.
- `physics/PhysicsWorld.ts`: mundo de Rapier.
  - Pista con zona aceitada (μ 0,02, primeros 12,2 m) y zona seca (μ 0,26): de ahí sale el gancho, sin programarlo.
  - Canaletas, foso, bolos (casco convexo del perfil real) y bola.
  - Imperfecciones con semilla (`setVariation`): desnivel de la pista distinto en cada partida y tolerancias de los bolos.
  - Detección: bolos derribados (`isPinDown`, inclinación >32° o fuera de la plataforma) y bolos que se tambalean sin caer (`wobblers`).
- `scoring/scoring.ts`: reglas oficiales como funciones puras.
- `game/`:
  - `Game.ts`: bucle principal, fases, cámara y lanzamiento.
  - `SwingTracker.ts`: convierte el arrastre en tiro (velocidad y dirección de los últimos ~80 ms; la curva final del gesto da efecto).
  - `PinRack.ts`: recolocadora animada (barra de protección, mesa que levanta los bolos en pie, barrido al foso, recolocación o juego nuevo).
  - `match.ts`: turnos, splits y textos del banner.
  - `Input.ts`.
- `scene/`:
  - `Alley.ts`: bolera, pistas vecinas y luces.
  - `Monitor.ts`: tele sobre la pista. Muestra la puntuación y, tras un strike o spare, la cámara va a ella para un clip animado propio dibujado en canvas, que se puede saltar.
  - `pinMesh.ts`, `textures.ts` (todas las texturas son procedurales).
- `audio/`, `store/useGameStore.ts`, `ui/`, `utils/`.
- `net/`: `NetClient.ts` (WebSocket a `/ws`), `online.ts` (mensajes del servidor → store y `Game`), `protocol.ts` (tipos de mensajes).
- `server/`: `index.mjs` (sirve `dist/` y las salas por WebSocket; `npm start`), `rooms.mjs` (lógica pura de salas y equipos, con tests).

## Casino (sala aparte, pixel art)
- Menú → Casino (`screen: 'casino'`; el bucle 3D no dibuja mientras está abierto). Solo fichas de simulación, nunca dinero real; recarga gratis ilimitada.
- **Arquitectura clave:** `src/casino/online/CasinoRoom.ts` contiene TODAS las mesas (ruleta, blackjack multi-asiento, carreras, póker con bots, tragaperras): saldos, apuestas, temporizadores (`TIMING`), azar y pagos. El servidor crea una por casino online (mensajes `c.*` en `server/index.mjs`); en solitario el navegador ejecuta la misma clase (`useCasinoStore.startLocal`). La UI solo lee `view` (vista por jugador, con la información oculta ya filtrada) y llama a `send(acción)`.
- Lógica pura con tests: `roulette.ts`, `blackjack.ts`, `horses.ts`, `slots.ts` (`rtp()` exacto), `poker.ts` (Hold'em sin límite, evaluador 7 cartas, botes paralelos, `botAction`). Tests en `casino.test.ts`, `poker.test.ts`, `online/CasinoRoom.test.ts` (reloj simulado).
- Pixel art: `ui/pixel.tsx` (sprites como mapas de caracteres + paleta, `<Px>`), `ui/PixelCard.tsx`, `ui/casino.css` (Press Start 2P vía `@fontsource/press-start-2p`). La rueda de la ruleta se dibuja píxel a píxel en un canvas de 112 px escalado.
- El servidor se ejecuta con `tsx` para importar esa lógica TypeScript compartida.

## Salas online por equipos
- Hasta 16 jugadores, 2–4 equipos, código de 5 letras. Orden de tiro A1, B1, A2, B2…; cada jugador juega su partida y gana el equipo con más bolos sumados.
- El cliente del que tira es la autoridad: envía `throw` (parámetros exactos de la bola) y luego `result` (bolos, bolos en pie con posición, tambaleos). Los demás reproducen la bola y adoptan ese resultado (`applyRemoteResult`). El servidor solo reenvía y gestiona la sala.
- Misma pista para todos: el servidor reparte una semilla al empezar.
- Si alguien se va, se marca `away`, su partida queda como estaba y el turno pasa. Las pestañas ocultas no animan: aplican el resultado directamente.
- Desarrollo: `npm run server` + `npm run dev` (Vite redirige `/ws` a :8787). Despliegue: publicado en https://bolos-3d.onrender.com (Render, plan gratuito, Blueprint `render.yaml`, `/health`). Creado desde la URL pública del repo sin conectar GitHub: los cambios se publican con Manual Deploy en Render (no hay auto-deploy). Pendiente: la reconexión si se cae la conexión (ahora devuelve al menú).

## Decisiones del usuario (no deshacer)
- **Lanzamiento:**
  - Sin barra de potencia ni línea de tiro: se agarra la bola, se echa atrás y se suelta hacia los bolos.
  - La bola no cruza la línea de falta al arrastrar: al llegar a ella sale sola con la velocidad de la mano.
  - `Q`/`E` o la rueda dan un efecto de muñeca previo.
- **Dificultad alta:** dispersión humana en la suelta y bolos que pueden tambalearse sin caer. Los resultados siempre salen de la física, nunca de un aleatorio sin relación con ella.
- **Fuera de alcance:** tienda y torneos de la referencia. (El modo online sí se añadió, como salas por equipos.)

## Comandos
`npm install` · `npm run dev` (http://localhost:5173) · `npm run server` (salas, :8787) · `npm test` (85 tests) · `npm run build` · `npm start` (producción: web + salas)

## Pruebas en navegador
El navegador integrado de la app no tenía WebGL; se probó con Chrome headless + SwiftShader (`--use-angle=swiftshader --enable-unsafe-swiftshader`) y puppeteer-core. En headless los eventos del ratón llegan espaciados y la velocidad del gesto sale falsa. Para medirla bien, envía los eventos por CDP con `Input.dispatchMouseEvent` y un `timestamp` explícito.

## Pendiente / sin verificar
- Casino online: probado con 2 navegadores (ruleta y carreras con el mismo resultado, blackjack de 2 asientos, póker con un bot y cartas ocultas, tragaperras con premios en el chat). Sin probar con muchos jugadores ni en un servidor alojado.
- Salas online: probadas con 4 navegadores en 2v2 (turnos, resultados idénticos, clip de la tele, abandono), no con más jugadores ni en un servidor alojado.
- Probar con GPU real: sensación del arrastre, velocidad de un gesto rápido, sonido.
- Clip de la tele en móvil.
- Ver el juego nuevo que baja tras un strike.
