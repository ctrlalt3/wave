# Tareas — 6ea75335-reconciliar-el-trabajo-sin-commitear-del

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] git -C /Users/tulopetas/wave status --short desktop openspec
- [ ] git log --oneline --grep 't1 base: instantánea del desktop sin commitear' --all
- [ ] git diff main astral/858ca1b5 --stat -- desktop openspec/specs/debug-mcp
- [ ] desktop/main.cjs
- [ ] desktop/mcp/server.cjs
- [ ] desktop/sync-engine.cjs
- [ ] desktop/harmonic.cjs
- [ ] desktop/beatport-client.cjs
- [ ] "dist:zip" desktop/package.json
- [ ] /Applications/Wave.app

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 La persona commitea en main su trabajo del desktop · /Users/tulopetas/wave/desktop/ + /Users/tulopetas/wave/openspec/specs/debug-mcp/ · verify: `git -C /Users/tulopetas/wave status --short desktop openspec` no lista nada y `git log -1` muestra el commit nuevo en main
- [ ] t2 Comparar la instantánea de 858ca1b5 con el main nuevo (dep: t1) · openspec/changes/6ea75335-reconciliar-el-trabajo-sin-commitear-del/handoff.md · verify: handoff.md recoge el SHA de la instantánea (o «no existe») y una lista de archivos con diferencias frente a main
- [ ] t3 Rebasar 858ca1b5 sobre main quitando la instantánea (dep: t2) · desktop/main.cjs + desktop/preload.cjs + desktop/mcp/ + desktop/package.json + openspec/changes/858ca1b5-mcp-completo-de-wave-con-sesion-de-agent/tasks.md · verify: `git log main..astral/858ca1b5` no contiene la instantánea; `cd desktop && npm test` pasa en el worktree 858ca1b5
- [ ] t4 Empaquetar e instalar la Wave actualizada (dep: t3) · desktop/dist/ · verify: `codesign --verify --deep --strict /Applications/Wave.app` sale con 0, Wave abre y muestra la versión del package.json de main
- [ ] t5 Verificación final (dep: t1, t2, t3, t4) · openspec/changes/6ea75335-reconciliar-el-trabajo-sin-commitear-del/handoff.md · verify: /Users/tulopetas/wave está limpio, 858ca1b5 queda sobre main sin instantánea, `npm test` pasa y la Wave instalada abre con la biblioteca y los ajustes intactos

## 5. Revisión
- [ ] Revisar los cambios
