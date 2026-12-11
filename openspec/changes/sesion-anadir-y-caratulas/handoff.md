# Handoff

## Punto de partida (2026-12-09)
Un agente anterior dejó las fases 1–3 escritas pero sin marcar ni probar en la app. `npm test` 100/100. Se aprovechan tal cual; falta verificar y revisar. iOS lo lleva otra sesión (`rediseno-ios-sesion`): no tocar.

## Cierre (2026-12-09)
Hecho: verificado lo heredado; añadido botón «+» a carpetas y canciones en la vista Columnas; arreglado crear carpeta con el nombre de una sesión de disco desconectado (antes decía «creada»).
Archivos extra: `ui/player.js`, `ui/app.js`, `ui/style.css`, `main.cjs`.
Verificado: `npm test` 100/100. `wave-debug` (backend Flask): canción a carpeta nueva y a subcarpeta nueva, playlist a carpeta existente, crear carpeta en Sesión, carátulas en «En este Mac». En «En el servidor» la URL de la carátula responde 200, pero no se ve en pruebas porque el servidor local es http y la interfaz solo carga https (el real lo es).
Pendiente: sin botón en «Ahora suena», cola ni Descubre. No reinstalado en el Mac. Sin commit.

## Cierre desde fuera (2026-12-11)
- t1: en vez de la instantánea, se fusionó feature/dj-harmonic-descargas (ba86100, que ya contiene el desktop de /Users/tulopetas/wave) en astral/858ca1b5; main.cjs se resolvió tomando el de feature y reaplicando AGENT_CHANNELS, sendTo/broadcast/data-changed, agentSession sin red, ventana perezosa y startBridge.
- t5: interact.cjs ya no llama a contents.focus() al teclear Intro.
- t7: la UI no llama a wave.source; la navegación del agente es local a su página y `wave:source` está fuera de AGENT_CHANNELS, así que no hay cambios en ui/.
- t8: desktop/test/agent-session.cjs (`npx electron test/agent-session.cjs` sale con 0: socket 0600, ventana oculta y no enfocable, foco y ruta intactos, person-state igual, fetch externo bloqueado, canal no permitido rechazado) y README.
- t9: `cd desktop && npm test` 126/126. Aviso: la UI del agente pide al cargar canales fuera de la lista (p. ej. wave:source-changes) y los ve rechazados en consola; es ruido, no afecta a la persona.
