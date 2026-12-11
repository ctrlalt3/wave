## Why

Wave no tiene ningún ajuste de sonido, y los FLAC se ven sin carátula en iOS y en la biblioteca del servidor. Queremos un ecualizador que se ajuste al gusto de cada persona sin tocar frecuencias a mano.

## What Changes

- Carátulas embebidas de FLAC y WAV en backend e iOS.
- Asistente "Ajusta tu sonido": comparaciones A/B sobre canciones propias, sin sliders. El resultado es un perfil de ecualización.
- Ecualizador aplicado solo en reproducción (desktop e iOS), con interruptor para activar, desactivar y repetir el asistente.
- Verificación de reproducción de WAV y FLAC (incluido 24 bit / 96 kHz) con y sin ecualizador. Los archivos nunca se modifican.

Fuera de alcance: ecualizador manual por bandas, normalización de volumen, crossfade, sincronizar el perfil entre dispositivos, ecualizar Spotify o SoundCloud.

## Capabilities

### New Capabilities
- `caratulas-lossless`: carátula embebida en FLAC y WAV.
- `ecualizador-guiado`: perfil de sonido creado por comparaciones y aplicado al reproducir.
- `audio-sin-perdida`: reproducción de WAV y FLAC sin conversión ni alteración del archivo.

### Modified Capabilities

Ninguna.

## Impact

`app.py`; `desktop/ui/player.js`, `index.html`, `style.css`, `desktop/main.cjs`; `ios/Wave/WavePlayer.swift`, `WaveTheme.swift`, `WaveApp.swift`. Sin dependencias nuevas.
