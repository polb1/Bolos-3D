# Virtual Arcade — contexto para Claude

Salón de juegos en el navegador: un local 3D en tercera persona con bolera, air hockey, dardos, billar, recreativas y un casino jugables. Repo: https://github.com/polb1/Bolos-3D. Lee también `README.md`, `ARCHITECTURE.md` y `REVERSE_ENGINEERING.md`. Responde en español.

## Estilo visual (decisión del usuario, nov 2026)
Local cálido y acogedor, nada futurista ni neones: suelo de roble, yeso con zócalo de madera, ladrillo tras la barra, vigas, lámparas colgantes de luz cálida, alfombras, sofás, cuadros y plantas. Rótulos de madera pintada (`woodSign`). La interfaz usa paneles color espresso, texto crema y acento ámbar (`--lime` y `--blue-*` en `styles.css` conservan el nombre antiguo: son el acento y los tonos suaves). Los minijuegos ocurren dentro del mismo salón (`world3d/lounge.ts`).

## Stack
Vite + TypeScript + React 19 (solo la interfaz) + Zustand + Three.js imperativo (cada juego es una clase con su `renderer`) + Rapier (`@dimforge/rapier3d-compat`, solo bolera) + Web Audio sintetizado (sin archivos de audio) + Vitest. Todas las texturas son procedurales (`utils/canvas.ts`).

## Estructura (`src/`)
- `world3d/`: local 3D por defecto. `World` (bucle, movimiento, cámara, entrada/salida de actividades, modo construcción), `Hall` (el edificio y los objetos de la configuración), `layout` (catálogo y distribución), `catalog` (modelos), `BuildMode`, `props` (muebles), `textures`, `lounge` (sala compartida por los minijuegos), `activities` (puntos de juego), `hockeyLobby` (círculos online).
- `world/`: local alternativo en pixel art 2D, y lo compartido por ambos locales: `worldStore`, `instance`, `collide`.
- `games/bowling/`: la bolera (ver abajo). `games/airhockey/`: física 2D propia con tests, IA por niveles, online 1 contra 1 (diseño en `AIR_HOCKEY_DESIGN.md`). `games/darts/`: dardos. Cada juego lleva su interfaz en `games/<id>/ui/`.
- `build/`: modo construcción del administrador (interfaz, historial, guardado).
- `net/`: cliente y protocolo de la sala online (servidor en `server/`). `audio/`, `config/settings.ts` (ajustes y calidad), `ui/` (App, portada, carga, `common.ts` con `click`/`useEsc`), `utils/` (matemáticas, aleatorio con semilla, `SwingTracker`, `canvas`).
- Solo se dibuja la capa activa (`useWorldStore.place`). Al volver, el personaje sigue donde estaba.

## Bolera (`games/bowling/`)
- `constants.ts`: medidas reglamentarias y parámetros físicos.
- `physics/PhysicsWorld.ts`: pista con zona aceitada (μ 0,02, primeros 12,2 m) y seca (μ 0,26), de ahí sale el gancho; bolos con el casco convexo del perfil real; imperfecciones con semilla; bolos derribados y bolos que se tambalean.
- Online 1 contra 1 (`Game.seek`): mismo emparejamiento que los dardos (`bseek`/`bstart` con semilla de pista común). Quien tira envía el tiro (`bthrow`, el rival lo ve en directo) y luego los bolos que quedan en pie (`bres`); el rival aplica ese resultado antes de puntuar porque dos simulaciones Rapier pueden diferir. Empate → bola de desempate.
- `scoring/`: reglas oficiales como funciones puras. `game/`: `Game` (bucle, fases, cámara, lanzamiento), `PinRack` (recolocadora), `match`, `ai`, `Input`. `scene/`: `Alley`, `Monitor` (tele con clip tras strike/spare), `pinMesh`, `textures`. `store/useGameStore.ts`. `ui/`.

## Dardos (`games/darts/`)
- `physics.ts` (puro, con tests): radios reglamentarios, `scoreAt`, vuelo con gravedad y rozamiento (`fly`), `launch`, 501 con doble salida, rebotes en el alambre o contra otro dardo (`bounceOut`, geometría pura para que el online coincida), objetivos de la IA (`aiTarget`, `bedCentre`).
- `Darts.ts`: escena, gesto (pulsar = apuntar, echar atrás y lanzar), partidas al mejor de 5 legs contra la IA (Fácil/Media/Experta ≈ 50/30/20 dardos por leg) u online (se envían origen y velocidad del tiro; ambos lados simulan lo mismo). Cartel de reglas clicable con zoom (`poster.ts`).
- La fuerza del gesto cambia poco la velocidad (exponente 0,05): un 5 % más de velocidad ya sube el dardo ~10 cm.

## Billar (`games/pool/`)
- `physics.ts` (puro, con tests): mesa de 8 pies, bolas de 57 mm, troneras como huecos en las bandas, pasos fijos de 1/600 s. Solo usa + - * / y `Math.sqrt`, así dos navegadores simulan lo mismo. `rules.ts`: bola 8 (grupos, faltas, bola en mano, 8 antes de tiempo). `ai.ts`: prueba tiros de bola fantasma a cada tronera simulándolos y añade el error de su nivel.
- `Pool.ts`: cámara 3D tras la blanca o cenital (botón 🎥 / C), apuntar arrastrando, barra de fuerza (o Espacio). Modos: IA, online 1 contra 1, 2 jugadores en un dispositivo, práctica.
- Online (`pseek`/`pstart` con semilla del rack): quien tira manda el tiro (`pshot`, el rival lo ve en directo) y luego la mesa resultante (`pstate`), que el rival adopta. `paim` muestra el taco del rival.

## Recreativas (`games/arcade/`)
Cinco máquinas en canvas 2D, sin online, récord en localStorage (`arcade.best`): `maze.ts` «Ratón glotón» (laberinto de persecución con diseño propio, no una copia de Pac-Man: ratón, migas, queso que asusta a los gatos), `bricks.ts` «Ladrillos», `snake.ts` «Serpiente», `planes.ts` «Escuadrilla» (biplano sobre el mar, dispara solo), `planet.ts` «Planeta en peligro» (cañón en un planeta contra rocas que se parten). Interfaz común `ArcadeGame` (`step`/`draw`) en `types.ts`; `ui/ArcadeUI.tsx` (estilos en `ui/arcade.css`) dibuja el salón con muebles de madera, marquesina iluminada, pantalla CRT, palanca y botones que reaccionan, «inserta ficha» antes de empezar; lleva el bucle y la entrada (flechas/WASD, Espacio, deslizar el dedo, arrastrar la pala).

## Modo administrador / construcción (`build/`, `world3d/layout.ts`, `world3d/BuildMode.ts`, `world3d/catalog.ts`)
- El local es datos: `layout.ts` (puro, compartido con el servidor) define el catálogo (`CATALOG`: muebles, decoración, equipamiento jugable, luces, estructura), la distribución original (`DEFAULT_ITEMS`), superficies, iluminación y estado de cada actividad (`HallConfig` v2, validada con `parseConfig`). `Hall` construye lo fijo (paredes, bolera, barra, chimenea, entrada) y los objetos de la configuración; las actividades (`world3d/activities.ts`, `setLayout`) salen de los objetos de juego, así que mover o instalar un futbolín mueve o crea su punto de juego; los círculos online del air hockey siguen a las dos primeras mesas.
- Acceso: placa «ADMINISTRACIÓN · OWNER ACCESS» junto a la puerta → contraseña. La comprueba el servidor con la variable `ADMIN_PASSWORD` (el cliente no la guarda; 5 intentos por conexión).
- `BuildMode.ts`: cámara cenital (WASD, Q/E, rueda), paredes recortadas, clic selecciona, arrastrar mueve con cuadrícula (G) y colisiones (`placementOk`: paredes, columnas, bolera y otros objetos; si no cabe, vuelve), R gira, Supr borra, Ctrl+D duplica, clic derecho menú, Ctrl+Z/Y. `build/BuildUI.tsx`: barra inferior de herramientas (Seleccionar, Construir, Decoración, Paredes y suelo, Iluminación, Juegos), catálogo con miniaturas 3D (`thumbs.ts`), panel de propiedades (posición, altura, tamaño, color, acabado, diseño, luz con intensidad y temperatura, material/brillo/reflejos de superficies, ambientes normal/nocturno/arcade/oscuro/fiesta, abrir/cerrar/desactivar y renombrar juegos), «VOLVER AL ESTABLECIMIENTO».
- Guardado (`build/store.ts`): autoguardado y guardado manual al servidor (lo ven todos; fichero `CONFIG_FILE`, por defecto `data/hall-config.json`) y copia en el navegador (`hall.backup`) con historial de 12 versiones, deshacer/rehacer (60 pasos) y restaurar el original. Render gratis borra el disco al reiniciar: al entrar como admin se ofrece recuperar la copia del navegador.

## Cambios de diciembre 2026 (decisión del usuario)
- Sin sonido de fondo: se quitaron el murmullo del local (`setAmbience`) y el zumbido del air hockey; solo quedan efectos de juego y el sonido de las recreativas.
- Futbolín eliminado del todo.
- Bolos: 1 jugador, 1 vs 1, 2 vs 2 y 3 vs 3 local (turnos A, B, A, B…; `teamTotals`). Dardos: equipos 2 vs 2 y 3 vs 3 contra la IA (los compañeros tiran visitas por turno, `throwerName`).
- Billar más difícil: sin bola fantasma ni línea de la bola objetivo (solo 35 cm de línea de mira), error humano en la tacada que crece con la fuerza, IA más precisa.
- Admin: el servidor acepta la contraseña del dueño (hash scrypt en `server.ts`, nunca en claro: el repo es público) o `ADMIN_PASSWORD` si existe.

## Casino (`games/casino/`)
- Fichas de mentira: se empieza con 2.000 (`START_CHIPS`), botón «Regenerar» al bajar de 10; el saldo se guarda en el navegador (`casino.chips`). Puerta «CASINO» en la pared del fondo del local 3D (objeto `casino` del catálogo; el local pixel no la tiene).
- `rules.ts` (puro, con tests): cartas, mejor mano de póker (`bestHand`), totales de blackjack, ruleta europea (`roulettePay`, orden `WHEEL`), tragaperras (~97 % de retorno) y carreras con caballos inventados (`HORSES`, cuotas con 10 % para la casa, `raceOrder` decide y `horseAt` anima en ese orden).
- `engine.ts` (puro, reloj inyectado): clase `Casino` con cartera por jugador y mesas compartidas: ruleta (20 s apuestas / 8 s giro / 5 s pago), carreras, blackjack (5 asientos, banca se planta en 17, paga 3:2, sin dividir ni seguro), Texas Hold'em sin límite (6 asientos, ciegas 10/20, botes secundarios, bots que rellenan hasta 3 si hay alguien sentado; al sentarte llevas todo tu saldo) y tragaperras individual. `view(id)` oculta cartas ajenas y la carta tapada de la banca.
- Online: el servidor (`server.ts`) tiene un `Casino` por sala y manda a cada jugador su vista (`{t:'casino', v}`) cuando algo cambia; las acciones llegan como `{t:'casino', act}` validadas con `parseAction`. Sin servidor, `store.ts` (`casino`) ejecuta el mismo motor en el navegador.
- `Casino.ts`: sala 3D (moqueta, paneles, lámparas), rueda que gira y bola que cae en el número del servidor, cartas repartidas desde el sabot, montones de fichas, pantalla de carreras dibujada en canvas, tragaperras, crupieres (`Avatar`) y los demás jugadores de pie en sus asientos con su nombre. `ui/CasinoUI.tsx`: saldo, navegación entre mesas (la cámara vuela a cada una), frase del crupier, tapete de ruleta clicable, botones de cada juego.

## Chat (`net/chat.ts`, `ui/ChatUI.tsx`)
Chat de sala en todas las pantallas (Enter o 💬), viaja como mensaje de juego `chat`. La última frase sale 12 s en un bocadillo sobre la cabeza del jugador en el local 3D (no en el local pixel).

## Decisiones del usuario (no deshacer)
- **Bolera:** sin barra de potencia ni línea de tiro: se agarra la bola, se echa atrás y se suelta; al llegar a la línea de falta sale sola con la velocidad de la mano; `Q`/`E` o la rueda dan efecto. Dispersión humana y bolos que pueden tambalearse; los resultados siempre salen de la física.
- **Dardos:** primer diseño (diana clásica de bar, pared lisa), sin mira, dardo centrado abajo, línea a 2,37 m.
- **Online:** sala por `?sala=`, servidor `npm run server`; el juego debe funcionar sin servidor. Render despliega a mano (Manual Deploy) y el servidor se redespliega con el cliente.

## Comandos
`npm install` · `npm run dev` (http://localhost:5173) · `npm test` (115 tests) · `npm run server` (sala online, puerto 8787) · `npm run build`

## Pruebas en navegador
En desarrollo `window.__world`, `__game`, `__hockey`, `__darts`, `__pool`, `__arcade` (al abrir una máquina), `__casino`, `__casinoStore`, `__casinoConn` y `__stores` están expuestos. Todos tienen `frame(dt)` para avanzar a mano: el panel del navegador integrado suele estar oculto y entonces `requestAnimationFrame` no corre. Para entrar en un juego: `__world.enter()`, poner `__world.pos` sobre la actividad, `__world.frame(0.016)` y `__world.interact()`. En headless los eventos del ratón llegan espaciados y la velocidad de un gesto sale falsa.

## Pendiente / sin verificar
- Probar con GPU, ratón y dedo reales: sensación de los gestos, rendimiento del local en móviles modestos, sonido.
- Recreativas sin online; el modo construcción no se ha probado con ratón/dedo reales (el panel del navegador de pruebas no entrega bien el movimiento del ratón). Billar: sin efectos (retroceso, efecto lateral) y sin probar con ratón/dedo reales.
