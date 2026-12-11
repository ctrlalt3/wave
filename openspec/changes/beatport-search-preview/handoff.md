# Handoff: la búsqueda de Beatport no debe fallar

## Diagnóstico
- El token guardado (carpeta real de beatportdl en `/Volumes/General/rekordbox/beatportdl`) caducó el 3-dic: la próxima búsqueda depende de la renovación, que nunca se había ejecutado. No se ha reproducido contra la cuenta real porque habría renovado y reescrito el archivo (por eso tampoco se corrió `test/beatport-real.cjs`).
- En código: 401 simultáneos renovaban varias veces con un refresh_token de un solo uso; sin reintentos; errores de red/timeout/HTML salían en crudo; un 5xx al renovar se anunciaba como sesión caducada; disco externo desconectado se anunciaba como «no hay sesión»; un enlace pegado en el buscador se buscaba como texto; respuestas lentas podían pisar a las nuevas; los avisos desaparecían a los 9 s sin forma de reintentar.
- Descargas: «Detener» mataba el puente pero no beatportdl; se perdía la lista de archivos ya bajados; solo se enviaban 100 enlaces y el resto salía como «Hecha».

## Cambios
- `desktop/beatport-client.cjs`: `request()` con timeout de 12 s y 2 reintentos (POST no idempotente solo ante 429); `token()` relee el archivo y comparte una única renovación; escritura atómica 0600, copia en memoria si no se puede escribir; limpieza de la consulta; mensajes accionables.
- `desktop/ui/downloads.js`, `index.html`, `harmonic.css`: bloque de error con «Reintentar», solo gana la última petición, enlaces en el buscador, estado «Cancelada».
- `desktop/harmonic/bridge.py`: SIGTERM mata el grupo del descargador y emite `done` con lo terminado.
- `desktop/harmonic.cjs`: límite 2000 enlaces; SIGKILL a los 8 s.
- `desktop/README.md`: sección Descargas. Tests: `desktop/test/beatport.test.cjs`.

## Verificado
- `npm test`: 111/111.
- wave-debug (sin red): aviso y reintentos visibles, enlace pegado en el buscador, cola con hecha/error/cancelada usando un beatportdl falso.
- La web de Beatport sigue publicando el client_id que usa la renovación.

## Sin verificar
- Renovación real del token y búsqueda real: ejecutar `electron test/beatport-real.cjs` (renovará el archivo compartido).
- Descarga real de 2 canciones y análisis posterior (3.3).
- Al detener, un archivo a medias que deje beatportdl podría aparecer en la lista.
- La app instalada en /Applications no incluye estos cambios hasta reconstruirla.

## Prueba real (2026-12-09)
Wave reconstruida e instalada (copia anterior en `desktop/dist/backup-instalada/Wave-20261209-234106.app`). `WAVE_BEATPORT_DIR=/Volumes/General/rekordbox/beatportdl npx electron test/beatport-real.cjs`: Beatport rechaza la renovación («sesión caducada»); el archivo de credenciales sigue intacto (3-dic). Falta que el usuario inicie sesión con beatportdl y repetir; 3.3 sigue abierta.

## 3.3 con datos de prueba (2026-12-10)
wave-debug + beatportdl falso + motor real (`engineDir` en `/Volumes/General/Archivos-tulopetas/Mac-2026-12-09/Music/DJ-Harmonic-Clone`; la ruta por defecto en `~/Music` ya no existe): 2 canciones pasan En cola → Descargando → Hecha y «Analizar al terminar» analiza las 2; un fallo muestra el motivo y sigue; «Detener» deja el resto en Cancelada. Único cambio: la cola ya no repite la URL en «Descargar sin ver» (`ui/downloads.js`). `npm test` 112/112. Falta solo la descarga real de 2 canciones (cuenta del usuario, sesión de beatportdl caducada).

## Cierre desde fuera (2026-12-11)
- t1: en vez de la instantánea, se fusionó feature/dj-harmonic-descargas (ba86100, que ya contiene el desktop de /Users/tulopetas/wave) en astral/858ca1b5; main.cjs se resolvió tomando el de feature y reaplicando AGENT_CHANNELS, sendTo/broadcast/data-changed, agentSession sin red, ventana perezosa y startBridge.
- t5: interact.cjs ya no llama a contents.focus() al teclear Intro.
- t7: la UI no llama a wave.source; la navegación del agente es local a su página y `wave:source` está fuera de AGENT_CHANNELS, así que no hay cambios en ui/.
- t8: desktop/test/agent-session.cjs (`npx electron test/agent-session.cjs` sale con 0: socket 0600, ventana oculta y no enfocable, foco y ruta intactos, person-state igual, fetch externo bloqueado, canal no permitido rechazado) y README.
- t9: `cd desktop && npm test` 126/126. Aviso: la UI del agente pide al cargar canales fuera de la lista (p. ej. wave:source-changes) y los ve rechazados en consola; es ruido, no afecta a la persona.
