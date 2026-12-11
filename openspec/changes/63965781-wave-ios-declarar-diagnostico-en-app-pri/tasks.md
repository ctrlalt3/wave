# Tareas — 63965781-wave-ios-declarar-diagnostico-en-app-pri

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] NSSetUncaughtExceptionHandler
- [ ] Report.make
- [ ] kind: "suggestion"
- [ ] ReportingOptIn.enabled
- [ ] api/relay/report
- [ ] FIELDS =
- [ ] TTL = 7 * 86400
- [ ] X-Relay-Token

## 3. Código
- [x] t1 Checklist de App Privacy en handoff.md y cierre del cambio · openspec/changes/63965781-wave-ios-declarar-diagnostico-en-app-pri/handoff.md + openspec/changes/63965781-wave-ios-declarar-diagnostico-en-app-pri/tasks.md · verify: handoff.md contiene la checklist y cada dato apunta a su origen con file:línea; `git diff --stat main` solo muestra archivos de openspec/changes/63965781-*/. La persona confirma en App Store Connect las tres categorías, sin vincular y sin rastreo.
- [x] t2 Verificación final (dep: t1) · verify: `git diff --name-only main` solo muestra rutas de openspec/changes/63965781-wave-ios-declarar-diagnostico-en-app-pri/, y los greps de las referencias coinciden con las líneas citadas.

## 4. Revisión
- [x] Revisar los cambios
