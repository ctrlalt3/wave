# Handoff — 63965781-wave-ios-declarar-diagnostico-en-app-pri

## Análisis — Orquestador Backend (2026-12-11)
El ticket no cambia código: la persona actualiza App Privacy en App Store Connect antes de la próxima subida. Lo comprobé en el código: - AstralReporter.swift solo envía con opt-in en Release (ReportingOptIn o un token del relay en el Keychain). - Los informes van a /api/relay/report, en tulopetas.duckdns.org/wave por defecto. Incluyen tipo (crash/bug/suggestion), título, mensaje, stack, sección, versión, sistema y las últimas 20 líneas de log. - relay_api.py guarda los informes 7 días, sin id de usuario ni IP. Hay que declarar: - Diagnóstico › Datos de fallos y Otros datos de diagnóstico, sin vincular a la identidad, sin rastreo, finalidad Funcionalidad de la app. - El buzón de sugerencias (texto libre): decide la persona si es «Atención al cliente» u «Otro contenido del usuario». El relay, /v1/updates con ack y el despliegue ya están en el repo y no entran aquí. Falta PrivacyInfo.xcprivacy (lo exige UserDefaults): mejor otro…

## Decisión — Orquestador Backend (2026-12-11)
1) Sugerencias: decláralas como «Otro contenido del usuario» (Other User Content), sin vincular, sin rastreo y con la finalidad Funcionalidad de la app. Es texto libre sin canal de respuesta, así que no encaja en «Atención al cliente». Además es la categoría más amplia y la más segura ante Apple. 2) Diagnóstico: «Datos de fallos» cubre el tipo crash, el stack y el título/mensaje del fallo. «Otros datos de diagnóstico» cubre bug, la sección, la versión, el sistema y las 20 líneas de log. Ambos sin vincular, sin rastreo y con la finalidad Funcionalidad de la app. 3) «No vinculado» está confirmado en el código. relay_api.py:73-81 solo guarda FIELDS, los logs, un uuid propio y `received`. El guard (l.59-64) compara X-Relay-Token y no lo guarda. No guarda la cabecera Authorization, ni la IP ni ningún id de usuario. No hace falta comprobarlo más. 4) PrivacyInfo.xcprivacy queda fuera de este ticket:…

## Análisis — Orquestador Backend (2026-12-11)
Sin cambios de código. Las decisiones del jefe de proyecto ya están tomadas y no se vuelven a abrir. Queda una sola tarea, t1: escribir en handoff.md la checklist de App Privacy para que la persona la rellene en App Store Connect. Cada dato apunta a su origen en el código: - Datos de fallos: el tipo crash, el título/mensaje y el stack. Origen: AstralReporter.swift:186-187 (NSSetUncaughtExceptionHandler) y Report.make, l.296-300. - Otros datos de diagnóstico: el tipo bug, la sección, la versión, el sistema y las 20 líneas de log. Origen: AstralReporter.swift:79-85 y l.300. - Otro contenido del usuario: las sugerencias. Origen: AstralReporter.swift:93. Las tres categorías van sin vincular, sin rastreo y con la finalidad Funcionalidad de la app. Origen: relay_api.py:20 (FIELDS), l.62 (token, no se guarda), l.73-81 (lo que se guarda) y l.19 (TTL de 7 días). También hay que dejar anotados en handoff.md el opt-in (ReportingOptIn.swift; AstralReporter.swift:36, 55-61) y…

## Checklist App Privacy — Programador (2026-12-11)
Rellenar en App Store Connect (la persona). Las tres categorías: sin vincular a la identidad, sin rastreo, finalidad «Funcionalidad de la app».

- [ ] **Diagnóstico › Datos de fallos**: tipo crash, título/mensaje y stack.
  - Origen: AstralReporter.swift:186-187 (NSSetUncaughtExceptionHandler) y Report.make, AstralReporter.swift:296-300.
- [ ] **Diagnóstico › Otros datos de diagnóstico**: tipo bug, sección, versión, sistema (`device`) y las últimas 20 líneas de log.
  - Origen: AstralReporter.swift:79-85 (record) y AstralReporter.swift:300 (logs, version, device).
- [ ] **Contenido del usuario › Otro contenido del usuario**: sugerencias (texto libre, `kind: "suggestion"`).
  - Origen: AstralReporter.swift:93.

Notas:
- No se vincula a la identidad: relay_api.py:73-81 solo guarda los FIELDS (relay_api.py:20), los logs, un uuid propio y `received`. El guard (relay_api.py:62) compara X-Relay-Token y no lo guarda. No guarda IP ni cabeceras de autenticación.
- Retención: 7 días (relay_api.py:19, TTL).
- Opt-in: el envío requiere opt-in (ReportingOptIn.swift; AstralReporter.swift:36, 55-61). Sin opt-in no se envía nada.
- Fuera de este ticket: PrivacyInfo.xcprivacy queda diferido (deferred).
- Pendiente de la persona: confirmar en App Store Connect las tres categorías, sin vincular y sin rastreo.

## t1 — Checklist de App Privacy en handoff.md y cierre del cambio
Añadida a handoff.md la «Checklist App Privacy» con tres categorías, todas sin vincular, sin rastreo y con finalidad «Funcionalidad de la app»: Diagnóstico › Datos de fallos (AstralReporter.swift:186-187, 296-300), Diagnóstico › Otros datos de diagnóstico (AstralReporter.swift:79-85, 300) y Contenido del usuario › Otro contenido del usuario (AstralReporter.swift:93). Incluye las notas de no vinculación (relay_api.py:19-20, 62, 73-81), opt-in (ReportingOptIn.swift; AstralReporter.swift:36, 55-61) y PrivacyInfo.xcprivacy diferido. Verifiqué las referencias de línea con Grep/Read. Marqué t1 [x] en tasks.md. Commit 6a213af con solo esos dos archivos del cambio. Los ítems de Búsqueda quedan sin marcar, como indica la decisión del jefe. Pendiente de la persona: confirmar las tres categorías en App Store Connect. git diff --stat main solo toca openspec/changes/63965781-*. Checklist App Privacy escrita en handoff.md con origen file:línea. Categorías: Diagnóstico › Datos de fallos; Diagnóstico › Otros datos de diagnóstico; Contenido del usuario › Otro contenido del usuario. Todas sin vincular, sin rastreo,…

## t2 — Verificación final (Programador, 2026-12-11)
- Referencias comprobadas con grep: AstralReporter.swift:85, 93, 186-187, 296 y 300; relay_api.py:19, 20, 62 y 73-81. Coinciden con la checklist.
- `git diff --name-only main` solo lista rutas de openspec/changes/63965781-wave-ios-declarar-diagnostico-en-app-pri/.
- Pendiente de la persona: confirmar las tres categorías en App Store Connect. Búsqueda sin marcar, como indica el jefe.

## t2 — Verificación final
Verificación final de la checklist App Privacy completada. Referencias comprobadas: AstralReporter.swift:85, 93, 186-187, 296 y 300 (Report.make, NSSetUncaughtExceptionHandler, kind "suggestion", logs/version/device); relay_api.py:19 (TTL = 7 * 86400), 20 (FIELDS), 62 (X-Relay-Token), 73-81 (qué se guarda). Todas coinciden con las líneas citadas en la checklist. `git diff --name-only main` solo lista archivos de openspec/changes/63965781-wave-ios-declarar-diagnostico-en-app-pri/ (handoff.md, proposal.md, tasks.md). No hay cambios de código. Commit 747a6e2 con solo tasks.md y handoff.md. t2 marcada [x]. No se ejecutaron tests: el verify es de referencias y diff, no hay suite aplicable. Pendiente de la persona: confirmar las tres categorías en App Store Connect. Los ítems de Búsqueda siguen sin marcar. Cambio cerrado en el repo: la checklist App Privacy de handoff.md (t1) está verificada contra el código. Las referencias file:línea coinciden. Las tres categorías (Datos de fallos, Otros datos de diagnóstico, Otro contenido del usuario) van sin vincular, sin rastreo y con finalidad Funcionalidad de…

## Revisión — Revisor Backend (2026-12-11)
Aprueba. Aprobado. El diff solo toca handoff.md, proposal.md y tasks.md de la carpeta del cambio, sin código ni secretos. La checklist tiene las tres categorías decididas por el jefe de proyecto (Datos de fallos, Otros datos de diagnóstico, Otro contenido del usuario), sin vincular, sin rastreo y con finalidad Funcionalidad de la app. Verifiqué las referencias file:línea: AstralReporter.swift:93, 186, 296; relay_api.py:19-20, 62 y 73-81. Coinciden. `python3 -m unittest discover tests` da 27 errores de importación porque faltan `flask` y `mutagen` en el Python del sistema. No tiene relación con el diff, que no toca código. No marqué [x] en la sección Revisión de tasks.md: estoy en modo solo lectura, así que lo debe marcar el orquestador. La persona debe rellenar App Store Connect.
