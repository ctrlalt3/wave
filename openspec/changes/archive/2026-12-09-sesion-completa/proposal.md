# Proposal

## Why

El usuario quiere usar `/Volumes/General/00sesion` (286 archivos, 212 flac, 71 mp3, 3 wav, 8,6 GB) en la sección Sesión y no puede: en Mac solo existe una lista escondida en Ajustes, la carpeta nunca llegó a añadirse (no tiene `.wave-session`) y en iOS solo aparece `sesion/` sin sus canciones.

## What Changes

- Servidor: índice general por tipo de archivo, listado de la sesión con carpetas vacías, historial de entradas y salidas, copia de seguridad por enlaces duros (sin duplicar) y restore.
- Mac: sección Sesión propia con parte local y parte del servidor, historial, sincronización revisada, añadir carpetas y canciones, crear carpetas.
- iOS: ver las canciones, historial, crear carpetas, añadir canciones y carpetas.
- Las bajadas desde el servidor al Mac pasan a ser elegidas por el usuario. Las subidas siguen siendo automáticas.

## Capabilities

### New Capabilities
- `session-library`: índice, historial, copia y restore en el servidor.
- `session-apps`: sección Sesión en Mac e iOS.

### Modified Capabilities
<!-- Ninguna: no hay specs principales. -->

## Impact

- Servidor: `session_api.py` (nuevo), registrado desde `app.py`. Sin migración destructiva.
- Mac: `sync-sessions.cjs`, `main.cjs`, `preload.cjs`, `ui/`.
- iOS: `SessionView.swift`, `SessionIndex.swift`, `SyncSessions.swift`.
- Depende de `rediseno-ios-sesion` y `server-library-sync`.
