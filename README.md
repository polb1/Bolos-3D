# Bolera 3D

Simulador de bolos de diez en el navegador: pista reglamentaria en 3D, física de cuerpos rígidos real (Rapier) y puntuación oficial. Su interfaz parte del análisis de *Pádel 3D* (ver [REVERSE_ENGINEERING.md](REVERSE_ENGINEERING.md)).

## Uso

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # reglas de puntuación, turnos y física (headless)
npm run build    # producción en dist/
```

Requiere un navegador con WebGL (si no hay, la app lo indica).

### Salas online (por equipos)

Las salas necesitan el servidor de `server/` (Node + WebSocket):

```bash
npm run server   # servidor de salas en :8787 (terminal 1)
npm run dev      # web en :5173, que redirige /ws al servidor (terminal 2)
```

En producción un solo proceso sirve la web y las salas:

```bash
npm run build && npm start   # http://localhost:8787 (puerto con PORT=...)
```

### Publicarlo en internet (Render)

**Publicado en https://bolos-3d.onrender.com** (servicio `bolos-3d`, plan gratuito). Se creó como Blueprint desde la URL pública del repo, sin conectar GitHub a Render: para publicar cambios, en Render → `bolos-3d` → **Manual Deploy**, o conecta GitHub en Render para que cada `git push` se despliegue solo.

El repo incluye `render.yaml`, así que Render lo configura solo:

1. Entra en [render.com](https://render.com) con tu cuenta de GitHub.
2. **New → Blueprint** y elige el repositorio `Bolos-3D`. Render lee `render.yaml` y crea el servicio `bolos-3d`.
3. Pulsa **Apply**. La primera vez tarda unos minutos (`npm ci && npm run build`).
4. Te da una dirección tipo `https://bolos-3d.onrender.com`: pásasela a tus amigos y creáis las salas desde ahí.

Cada `git push` a `main` vuelve a desplegar solo. En el plan gratuito el servicio se duerme tras 15 minutos sin uso y tarda ~1 minuto en despertar con la primera visita; al reiniciarse, las salas y casinos abiertos se pierden (las fichas en solitario se guardan en cada navegador).

También sirve cualquier otro hosting de Node 22 con WebSockets (Railway, Fly.io, un VPS…): build `npm ci && npm run build`, arranque `npm start`, el puerto llega en `PORT` y el chequeo de salud está en `/health`.

- **Crear sala** da un código de 5 letras; los demás entran con **Unirme**. Hasta 16 jugadores y 2–4 equipos (2v2, 4v4, 5v5, 8v8, 3 equipos…). Al entrar se reparte a cada uno en el equipo con menos gente; cada jugador puede cambiarse.
- El anfitrión (★) elige el número de equipos y empieza. Se tira por turnos alternando equipos (A1, B1, A2, B2…); cada jugador hace su partida de 10 frames y gana el equipo con más bolos sumados.
- Quien tira simula la física y su resultado es el que cuenta; los demás ven la misma bola en directo y ajustan sus bolos a ese resultado. Si alguien se va, su partida se queda como estaba y el turno pasa al siguiente.
- En el marcador se ven los totales de cada equipo y la hoja del jugador que tira; al final, la clasificación por equipos y todas las hojas. El récord personal solo cuenta tu propia partida.

## Casino

Sala aparte (menú → **🎰 Casino**), en **pixel art** (fuente Press Start 2P y sprites dibujados píxel a píxel), con **fichas de simulación sin valor real**: 10.000 al empezar y **+ RECARGAR** suma 10.000 gratis siempre que quieras.

- **Póker Texas Hold'em** sin límite, 2–8 jugadores, ciegas 10/20, botes paralelos en los all-in. Puedes añadir **bots** para completar la mesa.
- **Ruleta europea**: plenos 35:1, docenas y columnas 2:1, colores/par/mitades 1:1.
- **Blackjack**: hasta 5 asientos contra el crupier, 6 barajas, se planta en 17, blackjack 3:2, doblar y dividir.
- **Carreras de caballos**: seis caballos con cuotas (margen ~8 %).
- **Tragaperras**: *Frutas Clásicas*, *Diamantes* y *Lima Neón* (retorno exacto 95,7–96,5 %).

### Con amigos

**JUGAR CON AMIGOS → CREAR CASINO** da un código de 5 letras; los demás entran con **UNIRME**. Todos comparten las mesas de ruleta, blackjack, carreras y póker (la ruleta gira y la carrera sale cuando todos pulsan el botón o al acabar la cuenta atrás); las tragaperras son individuales y los premios aparecen en el chat de la sala. Cada jugador empieza con 10.000 fichas del servidor.

El **servidor decide el azar y los pagos** (no se puede hacer trampa desde el navegador) y solo envía a cada uno lo que puede ver: tus cartas de póker, no las de los demás; la carta tapada del crupier hasta que juega. En solitario el navegador ejecuta exactamente la misma sala (`CasinoRoom`) contigo como único jugador.

## Controles

No hay barra de potencia ni línea de tiro: **el lanzamiento es el gesto**.

1. Agarra la bola (ratón o dedo) en la zona de aproximación.
2. Échala hacia atrás y lánzala hacia los bolos soltando el botón o el dedo.
3. La **velocidad y la dirección** de la bola son las de tu mano en los últimos ~80 ms; si el gesto **se curva** al final, la bola sale con efecto (como girar la muñeca).
4. La mano no puede pasar de la **línea de falta**: si llegas a ella arrastrando, la bola se suelta ahí con la velocidad que llevabas. Un gesto demasiado lento (< 1,5 m/s) solo deja la bola en el suelo.

| Acción | Escritorio | Táctil |
|---|---|---|
| Efecto de muñeca previo | `Q` / `E` o rueda | ↩ ↪ |
| Cámara · sonido · pausa | `C` · `M` · `ESC` | botones superiores |

Tras cada tiro se muestra lo que hiciste: km/h, ángulo y efecto.

## Cómo funciona la física

- Unidades reales: pista de 18,29 m y 1,054 m, bolos de 1,53 kg con el perfil reglamentario (casco convexo), bola de 21,7 cm y 12–16 lb, separación de 30,48 cm.
- **El gancho es emergente**: los primeros 12,2 m tienen fricción de pista aceitada (μ 0,02) y el resto, seca (μ 0,26). La bola sale patinando con rotación lateral; al llegar a la zona seca la fricción convierte esa rotación en desplazamiento lateral.
- Paso fijo de 1/240 s con CCD para la bola. Un bolo cuenta como derribado si se inclina más de ~32° o sale de la plataforma. Los bolos en pie se quedan donde están para la segunda bola.
- **Imperfecciones reales** (con semilla, reproducibles en tests): cada partida se juega en una pista con un ligero desnivel lateral distinto (milésimas de radián) que desvía la bola; los bolos varían dentro de la tolerancia reglamentaria (1,45–1,64 kg, colocación ±2,5 mm, fricción y rebote), y la suelta añade una pequeña dispersión sobre tu gesto.
- Un bolo reglamentario vuelca a partir de ~10°: los que se tambalean por debajo vuelven a su sitio y siguen en pie (el banner lo anuncia).
- **Tele de la bolera**: encima de la pista cuelga un monitor con tu puntuación. Tras un strike o un spare la cámara sube a la tele y reproduce un clip animado propio (bola entrando, bolos saltando, confeti y rótulo ¡STRIKE! / ¡DOBLE! / ¡PAVO! / ¡SPARE!) dibujado en tiempo real, con los bolos que estaban en pie en ese tiro. Se salta con clic, toque o `ESPACIO`.
- La máquina recolocadora barre los bolos caídos al foso y, cuando toca, baja un juego nuevo.
- Los sonidos (rodadura, impactos, canal, strike…) se sintetizan con Web Audio a partir de los eventos de contacto y la velocidad de la bola.

## Arquitectura

```
src/
  config/     constants.ts (medidas y parámetros físicos), settings.ts (opciones y calidad)
  physics/    PhysicsWorld.ts (mundo Rapier: pista, canaletas, foso, bola, bolos), pinShape.ts
  scoring/    scoring.ts — reglas oficiales, funciones puras
  game/       Game.ts (bucle, fases, cámara), PinRack.ts (bolos + recolocadora),
              SwingTracker.ts (gesto → tiro), Input.ts, match.ts (turnos, splits, banners)
  scene/      Alley.ts (bolera, luces), pinMesh.ts, textures.ts (texturas procedurales)
  audio/      AudioEngine.ts
  store/      useGameStore.ts (Zustand: pantallas, partida, HUD, ajustes, estadísticas)
  ui/         componentes React (menú, configuración, HUD, marcador, pausa, resultados, táctil)
  casino/     roulette.ts, blackjack.ts, horses.ts, slots.ts, poker.ts, rng.ts (lógica con tests)
              online/CasinoRoom.ts (todas las mesas: saldos, turnos, temporizadores, pagos), online/types.ts
              useCasinoStore.ts (sala local o del servidor), ui/ (pixel art: pixel.tsx con los sprites)
  net/        NetClient.ts (WebSocket), online.ts (mensajes → store/juego), protocol.ts
  utils/      storage.ts, math.ts
server/       index.mjs (web + salas de bolos + casinos, se ejecuta con tsx), rooms.mjs (salas y equipos, con tests)
```

React solo pinta la interfaz; Three.js funciona en modo imperativo dentro de `Game`, como en la web de referencia. Los dos se comunican a través del store.

Ajustes, récord y estadísticas se guardan en `localStorage` (`bowl.*`).
