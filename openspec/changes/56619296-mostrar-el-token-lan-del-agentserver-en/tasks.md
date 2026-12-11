# Tareas — 56619296-mostrar-el-token-lan-del-agentserver-en

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [x] Buscar en el código lo que toca el plan (hecha, sin resultados)

## 3. Crítica del plan
- [x] Criticar el plan

## 4. Código
- [x] t1 Documentar el bloqueo por 81013503, volver a crear t2–t4 bloqueadas y cerrar las secciones de esta fase · openspec/changes/56619296-mostrar-el-token-lan-del-agentserver-en/tasks.md + openspec/changes/56619296-mostrar-el-token-lan-del-agentserver-en/handoff.md · verify: `git diff --name-only main...HEAD` y `git status --porcelain` solo listan los dos .md del cambio. handoff.md recoge que 81013503 (iOS) no está fusionado. t1, Búsqueda, Crítica y Revisión están en [x]. t2, t3 y t4 existen en [ ] con [BLOQUEADO por 81013503].
- [ ] [BLOQUEADO por 81013503] t2 API dentro del proceso de la app iOS que aloja el AgentServer: leer el token actual y regenerarlo. Al regenerar, el token anterior se invalida en el acto y se cierran las sesiones abiertas. Sin endpoint de red nuevo; almacén del token inyectado. Ver restricciones (a)–(d) en handoff.md.
- [ ] [BLOQUEADO por 81013503] t3 Pantalla en esa misma app que muestra el token, con QR opcional vía CIQRCodeGenerator (sin dependencias) y botón de regenerar con confirmación. Ver restricciones (a)–(d) en handoff.md.
- [ ] [BLOQUEADO por 81013503] t4 Tests con almacén inyectado (sin Llavero real), incluido el caso de regeneración: el token antiguo deja de valer y las sesiones abiertas se cierran; verificación final. Ver restricciones (a)–(d) en handoff.md.

## 5. Revisión
- [x] Revisar los cambios
