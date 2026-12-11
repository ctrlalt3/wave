# Detección de errores y buzón de sugerencias dentro de las apps (iOS y macOS)

Tipo: Función · severidad 20 · ocurrencias 1

## Descripción
Conectar cada app del ecosistema con Equipos de Astral: que sus errores y sugerencias lleguen solos como tickets y que las mejoras terminadas vuelvan a la app.

Proyectos: Wave, Motion y Astral. Astral con cuidado: es el entorno donde trabajamos; nada puede romper su arranque ni bloquearlo.

Contrato ya hecho: Astral/openspec/changes/archive/equipos-agentes/ingest-contract.md (servidor local 127.0.0.1:47821, POST /v1/report, GET /v1/updates, POST /v1/updates/ack y cliente Swift AstralReporter).

En cada app:
1. Detección: errores no controlados, errores registrados y cierres inesperados (estos se detectan en el siguiente arranque). Enviarlos como bug o crash con pila, pantalla actual (section), versión, equipo y últimas líneas de log.
2. Buzón de sugerencias: un chat o panel dentro de la app para escribir una sugerencia o un fallo; se envía con la pantalla en la que está la persona.
3. Mejoras: al arrancar, consultar /v1/updates, avisar «Hay N mejoras nuevas» una sola vez y confirmar con ack.
4. Solo activo en DEBUG o con un interruptor en Ajustes. El token se configura en Ajustes o en el llavero, nunca dentro del binario. Si Astral no está abierto, guardar en una cola local y reenviar después. Nunca bloquear ni ralentizar la app.

Por proyecto:
- Wave: app iOS (ios/, Swift) y app de macOS (desktop/, Electron: proceso main y renderer). En un iPhone real 127.0.0.1 no llega al Mac: proponer en el plan cómo enviarlo (cola y envío desde el simulador o el Mac, o a través del servidor de Wave).
- Motion: app de macOS en Swift.
- Astral: no reportarse a su propio servidor desde el mismo proceso; los cierres se detectan al siguiente arranque y crean el ticket en local.

Hecho cuando: en cada app, un error forzado y una sugerencia aparecen como tickets en Equipos del proyecto correcto, una mejora cerrada se avisa una vez en la app, y build y tests pasan.

Parte de un ticket en: Astral, wave, Motion. Aquí: wave.
