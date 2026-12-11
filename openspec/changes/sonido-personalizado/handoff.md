# Handoff

## Fase 1: carátulas FLAC y WAV (2026-12-09)
- 1.1 `app.py`: `_embedded_art()` (FLAC.pictures / APIC) usada por `/api/artwork`, `/api/folders`, `/api/sources` y el escaneo. La clave de caché lleva `:art2` para reanalizar lo ya cacheado. Test `tests/test_artwork.py`; suite 126 OK con `.venv/bin/python` (el python3 del sistema no tiene mutagen). Falta desplegar el servidor.
- 1.2 `WaveTheme.swift`: `flacPicture` solo para archivos locales. `FlacArtworkTests` (en `LocalLibraryTests.swift`) pasa en el iPhone 15 Pro; no se corrió el resto de la suite iOS.
- 1.3 Los 845 FLAC reales dan carátula; solo fallaba >5 MB (límite ahora 16 MB, `embeddedCover` en `library.cjs`). `image/jpg` ya lo normaliza music-metadata. `npm test` 86 OK; FLAC de 6 MB visto en wave-debug.
- FLAC en streaming en iOS depende de `/api/artwork` del servidor.

## Fase 2: motor EQ desktop (2026-12-09)
Verificado en wave-debug: WAV y FLAC 24/96, local y servidor, con señal en el analizador y -6 dB audible en la medida. `npm test` 90 OK y smoke OK. Preview de Beatport y harmonic sin probar (mismo handler). CORS: `crossorigin="anonymous"` en `<audio>`, `corsEnabled` + `Access-Control-Allow-Origin` en `main.cjs`.

API perfil, `ui/eq-profile.js` (`window.waveEqProfile` / `require`):
- JSON: `{"version":1,"enabled":true,"gains":{"bass":0,"lowMid":0,"presence":0,"treble":0}}`; dB, ±`LIMIT`=6.
- `BANDS`: bass lowshelf 90; lowMid peaking 400 Q1; presence peaking 3000 Q1; treble highshelf 10000.
- `createProfile(gains,enabled)`, `parseProfile(texto)` (null si inválido), `preampDb(gains)` = -max(0, ganancias); no se guarda.

API cadena, `player.js` (`window.waveEq`, persiste en `localStorage.wave_eq`):
- `get()`, `set(perfil|null)` guarda y aplica (null borra).
- `preview(gains, trimDb=0)` A/B sin guardar, aunque esté apagado; `preview(null)` restaura. `trimDb` sirve para igualar volumen.
- `graph()`: null hasta la primera activación.

iOS: biquads RBJ, shelves con S=1. Bandas vecinas a +6 pueden sumar algo más que el preamp.

## Fase 3: asistente desktop (2026-12-09)
`ui/eq-wizard.js` (lógica, test `eq-wizard.test.cjs`), `ui/eq-ui.js`, Ajustes > Sonido en `index.html`/`style.css`. `npm test` 96 OK y smoke OK. En wave-debug: asistente completo, cancelar, activar/desactivar, repetir, borrar y vuelta a la canción anterior. Persistencia y fragmento (biblioteca local, WAV 60 s) probados con reinicios reales de Electron. Sin probar de oído con música real; Esc usa el mismo evento `close` que Cancelar.

### Para iOS: lógica
- Rondas: 1) las 4 bandas en orden bass, lowMid, presence, treble; A/B = valor actual +4 y -4. 2) solo las bandas con preferencia, valor elegido +2 y -2. Máximo 8, mínimo 4. Todo limitado a ±6. Qué lado es A, al azar.
- "No noto diferencia": la banda no cambia y no pasa a ronda 2.
- Volumen: `nivel = preamp + 10·log10(0,44 + 0,18·10^(bass/10) + 0,15·10^(lowMid/10) + 0,15·10^(presence/10) + 0,08·10^(treble/10))`. `trim` de cada lado = min(nivelA, nivelB) - nivel propio (siempre ≤ 0). Ganancia total = preamp + trim.
- Canciones: sin ocultas ni duplicadas (clave cloudPath/relPath, local primero); orden favoritas, reproducciones, azar; las 4 primeras. Una por banda (índice de banda % cantidad), la ronda 2 repite la suya. Si una falla, se descarta.
- Fragmento: 20 s en bucle desde min(40 % de la duración, duración - 20); si dura ≤ 20 s, entera. A/B cambia sin cortar; cada paso empieza en A.
- Al terminar: guardar y activar (aunque todo quede a 0). Cancelar: no guarda. Al cerrar se restaura canción, posición y estado de reproducción. Mientras se compara, el EQ suena aunque esté apagado. No cuenta reproducciones.

### Para iOS: textos
- Sección: "Sonido"
- Sin perfil: "Escucha dos versiones de tus canciones y elige la que te guste más. Tarda un par de minutos y tus archivos no cambian." / botón "Ajustar mi sonido"
- Con perfil: interruptor "Usar mi ajuste de sonido", "Repetir ajuste", "Borrar ajuste" → "Confirmar borrado" → "Ajuste borrado."
- Asistente: "¿Cuál suena mejor?", "Cambia entre A y B las veces que quieras.", "Comparación 1 de 4", ronda 2 "Para afinar: 1 de 3", botones "A" / "B" (accesibilidad "Escuchar A/B"), "Prefiero A", "Prefiero B", "No noto diferencia", "Sonando: {título}", "Cancelar"
- Cargando: "Buscando canciones…"
- Vacío: "No hay canciones para probar. Elige una carpeta de música o conecta el servidor."
- Error: "No se pudo reproducir ninguna canción de prueba. Comprueba tus archivos o la conexión."
- Fin: "Listo. Tu ajuste ya está activado." / todo sin diferencia: "No notaste diferencias, así que tu música suena igual que antes."

## Fase 4: iOS (2026-12-09)
`ios/Wave/`: `WaveEQ` (tap y estado, clave `wave_eq`), `EQProfile`, `EQFilter`, `EQWizard`, `EQAudition` (AVPlayer aparte; pausa y reanuda la canción), `EQWizardView`, `SoundSettingsSection` (en Ajustes). Proyecto regenerado con `xcodegen`.
iPhone 15 Pro: 139/140; los 11 de `EQTests` pasan (tap en WAV, FLAC 24/96 y HTTP local). Ajustes y asistente vistos en captura, con audio de la biblioteca real. App instalada.
Falla ajeno: `WaveAuthTests.testServerHasNoHardcodedDefault` (línea 99) lee `WaveApp.swift` del Mac, que no existe en el dispositivo.
Diferencias con desktop: iOS no cuenta reproducciones (usa el historial); servidor solo si no hay música local; sin EQ en la app Música.

4.3 pendiente (usuario):
1. Asistente completo: A/B se nota y no corta; al terminar vuelve tu canción.
2. WAV y FLAC: interruptor encendido/apagado cambia el sonido al instante, sin distorsión.
3. Streaming del servidor con el ajuste activo.
4. Pantalla bloqueada: sigue ecualizado, también al pasar de canción.
5. Cerrar y abrir Wave: el ajuste se conserva.

## Revisión final (2026-12-09)
Un bug corregido en `desktop/ui/eq-ui.js`: al cancelar mientras buscaba canciones (o sin canciones), la música que sonaba se quedaba en pausa. Comprobado en wave-debug; `npm test` 96 OK, Python 126 OK.
Revisados sin fallos: CORS/ruta sin EQ, vida del tap y cambio de pista, cancelar en iOS, parser FLAC. Swift sin cambios.
Sigue pendiente 4.3 (usuario) y desplegar el servidor.

## Cierre desde fuera (2026-12-11)
- t1: en vez de la instantánea, se fusionó feature/dj-harmonic-descargas (ba86100, que ya contiene el desktop de /Users/tulopetas/wave) en astral/858ca1b5; main.cjs se resolvió tomando el de feature y reaplicando AGENT_CHANNELS, sendTo/broadcast/data-changed, agentSession sin red, ventana perezosa y startBridge.
- t5: interact.cjs ya no llama a contents.focus() al teclear Intro.
- t7: la UI no llama a wave.source; la navegación del agente es local a su página y `wave:source` está fuera de AGENT_CHANNELS, así que no hay cambios en ui/.
- t8: desktop/test/agent-session.cjs (`npx electron test/agent-session.cjs` sale con 0: socket 0600, ventana oculta y no enfocable, foco y ruta intactos, person-state igual, fetch externo bloqueado, canal no permitido rechazado) y README.
- t9: `cd desktop && npm test` 126/126. Aviso: la UI del agente pide al cargar canales fuera de la lista (p. ej. wave:source-changes) y los ve rechazados en consola; es ruido, no afecta a la persona.
