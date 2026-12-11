## Fase 1 — Base: arrancar y ver (2026-12-09)
Hecho: tareas 1.1–1.5; arranque, captura, parada y limpieza verificados con cliente MCP; efectos y red externa bloqueados.
Archivos: `desktop/mcp/{server,harness,fixture,interact,logs,backend}.cjs`, `backend.py`, `.mcp.json`, `desktop/package.json` (sdk, zod).
Decisiones: fixture corre en server.cjs; búfer de logs en el server; `smoke.cjs` no se tocó (cambios ajenos), fixture es copia. Cada fase edita solo su módulo.
Interfaz (todos: `register(mcp, session)` en Node, `harness(h)` en Electron antes de main.cjs):
- `session.call(orden, args, ms)`, `session.active()`, `session.log(fuente, nivel, msg)`.
- `h.command(nombre, async args => r)`, `h.window()`, `h.log(...)`, `h.temp`, `h.music`.
- logs: además `add(fuente, nivel, msg)` (stub: stderr).
- backend: además `start({kind,temp,music,log}) → null|{url}`, `connected({kind,session})`, `stop()` idempotente.
Pendiente: fases 2–5.

## Fase 2 — Interacción (2026-12-09)
Hecho: 2.1–2.3, solo en `desktop/mcp/interact.cjs` (server.cjs y harness.cjs sin tocar). Verificado con cliente MCP real, incluido menú Ajustes… vía main.
- `wave_snapshot {selector?, limit=120}`: líneas `eN tag#id "texto" [estado]`.
- `wave_click {target}` / `wave_type {target, text, enter?}`: target = ref `eN` o selector CSS; error si no existe, oculto, deshabilitado o tapado por diálogo modal. `type` también elige en `<select>`.
- `wave_eval {code, target: renderer|main}`: expresión o sentencias con `return`; salida máx. 4000 caracteres, límite 10 s. En main: módulos de Electron y `require`.
- `wave_wait {selector|condition, gone?, timeout=5000}`.
- Clic = `element.click()` (no genera eventos de puntero).

## Fase 3 — Diagnóstico (2026-12-09)
Hecho: 3.1, 3.2, verificado con cliente MCP (consola, IPC fallido, red, excepciones main, secretos ocultos, logs tras `wave_stop`).
Archivo: solo `desktop/mcp/logs.cjs`; no se tocaron `server.cjs` ni `harness.cjs`.
Interfaz: backend usa `log('backend', nivel, msg)`; stubs usan `h.log('effect', nivel, msg)`. Fuentes: main, console, ipc, net, effect, backend (`wave_logs` solo filtra por estas).
Puras para 6.1: `redact(texto)`, `createBuffer(max)` → `add(fuente,nivel,msg)`, `query({source,level,contains,limit})` → `{total,entries}`; `level` es mínimo.
`redact` cubre Authorization, cookies, bearer, tokens, secretos, contraseñas, sesión/CSRF, `?code=` y JWT: reutilizable en `wave_api` (fase 4). Un token suelto sin clave delante no se detecta.

## Fase 4 — Backend real (2026-12-09) — BLOQUEADA en verificación
Código de 4.1–4.3 escrito en `desktop/mcp/backend.{cjs,py}`; sin tocar server.cjs, harness.cjs ni app.py.
Falta: ningún Python de la máquina tiene Flask y no se descargó sin permiso del usuario. Tareas sin marcar.
Verificado con cliente MCP real y backend simulado (stdlib): arranque, enrolado, `wave_api` (token oculto), error con fixture, logs `backend`, parada; sin Flask el error es claro.
Para cerrar (tras permiso): `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt` (se usa `.venv` solo; o `WAVE_MCP_PYTHON`). Luego `wave_start backend:"flask"`, comprobar que la app lista `Album A/B`, `wave_api /api/folders` y abrir la URL en el navegador.

## Fase 5 — Datos propios y servicios reales (2026-12-09)
Hecho: 5.1, 5.2, verificado con cliente MCP (copia, límite, original intacto tras mover/borrar; aviso y cableado del modo real sin login ni llamadas a Beatport/Spotify).
Archivos: nuevo `desktop/mcp/data.cjs`; cambios en `server.cjs` y `harness.cjs`.
- `wave_start {musicDir?, engineDir?}`; la copia omite enlaces simbólicos.
- Modo real: abre red solo a dominios de Beatport/Spotify, sin respuestas simuladas, y `openExternal` solo para el login de Spotify. `WAVE_MCP_BEATPORT_DIR` se usa sin copiar: renovar el token reescribe sus credenciales. La búsqueda Spotify vía servidor falso no funciona en este modo.
Puras para 6.1: `copyMusic(origen,destino,limite)`, `realServices(env)`, `realHost(host)`, `loginUrl(url)`.

## Fase 6 — Cierre (2026-12-09)
Hecho: 6.1 (`desktop/test/mcp.test.cjs`), 6.2 (cliente MCP real: abrir carpeta, reproducir, error IPC y de consola visibles en logs). `npm test` 68/68, `test:smoke` PASS.
Falta de 6.3: editar `CLAUDE.md` (un subagente no puede sin permiso directo del usuario). Texto propuesto:

```markdown
## Depurar desktop (MCP `wave-debug`)
Registrado en `.mcp.json`. Abre Wave aislada: datos temporales, música de prueba, sin red externa.
- `wave_start` → `wave_snapshot` / `wave_screenshot` → `wave_click`, `wave_type`, `wave_eval`, `wave_wait` → `wave_logs` → `wave_stop`.
- Reiniciar tras cambiar código: `wave_stop` y `wave_start`.
- Música propia: `musicDir` (trabaja sobre una copia).
- `backend: "flask"` y `wave_api` requieren Flask en `.venv` (sin verificar).
- Cuentas reales solo si el usuario define `WAVE_MCP_REAL_SERVICES=1`.
```

Fase 4 sigue bloqueada.

## Revisión con ojos frescos (2026-12-09)
Arreglado:
- `document.execCommand('copy')` (botón "copiar no pasadas" de convert.js) escribía en el portapapeles real; `harness.cjs` lo intercepta y registra.
- `http_proxy`/`https_proxy`/`no_proxy` en minúscula heredadas anulaban el proxy muerto en subprocesos (`server.cjs`, `backend.cjs`).

Verificado: `npm test` 68/68; interceptación comprobada con cliente MCP real.
Sin hallazgos en activación del modo real ni en acceso a producción.
Pendiente (menor, sin tocar):
- `wave_stop` durante un `wave_start` en curso puede dejar procesos vivos hasta cerrar el servidor MCP.
- Logs `effect` se recortan a 300 antes de redactar: un token cortado no se ocultaría.
- `wave:open-volume` permite abrir y modificar discos reales de `/Volumes`.
- Fase 4 (Flask) y 6.3 (`CLAUDE.md`) siguen pendientes.

## Fase 4 — Verificada con Flask real (2026-12-09)
Hecho: 4.1–4.3, con cliente MCP real y Flask de `.venv`. La app lista las 3 pistas de `Album A/B`; logs `backend` visibles; `wave_api` responde sin mostrar el token; web comprobada en el navegador integrado (catálogo con `Album A/B`); `wave_stop` sin procesos ni temporales. `npm test` 68/68 (`test:smoke` no repetido).
Arreglado:
- `backend.cjs`: sincroniza tras enrolar (quedaba "Este Mac no tiene acceso").
- `harness.cjs`: el script del portapapeles devolvía una función y causaba "An object could not be cloned" (`void 0`).
Pendiente: 6.3 (`CLAUDE.md`); en el texto propuesto, quitar "(sin verificar)".

## Riesgos de la revisión resueltos (2026-12-09)
- `harness.cjs`: `wave:open-volume` bloqueado y registrado como `effect`; `main.cjs` sin tocar.
- Logs `effect`: `brief()` (`logs.cjs`) redacta antes de recortar.
- `server.cjs`: `wave_stop` cancela un `wave_start` en curso, mata Electron/Flask, espera al arranque y borra el temporal; `current` no se libera hasta terminar.

Verificado: `npm test` 70/70; cliente MCP real (bloqueo, redacción, parada a 10–1500 ms con fixture y Flask, cierre del cliente a medias) sin procesos ni temporales propios.

## Fase 1 — Reverificación (2026-12-09)
Encargo repetido: la fase 1 (y el resto) ya estaba implementada y marcada; sin cambios de código.
Verificado con cliente MCP real por stdio: initialize, `wave_start`, `wave_screenshot`, `wave_stop`; sin procesos `harness` ni temporales `wave-mcp-*` nuevos. `npm test` 70/70.
