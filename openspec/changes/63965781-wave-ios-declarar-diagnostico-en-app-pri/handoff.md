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
