## Context

Comprobado con un FLAC de prueba con carátula:
- `music-metadata` (desktop, biblioteca local) sí la lee.
- AVFoundation (iOS) devuelve `commonMetadata` vacío: no la expone.
- `app.py` (`/api/artwork` y escaneo) solo usa `ID3` APIC; con FLAC lanza y se traga el error.

Reproducción: desktop usa `<audio>` HTML; iOS usa `AVPlayer`. No hay EQ en ninguno.

## Goals / Non-Goals

**Goals:** carátulas visibles; perfil de sonido en menos de 2 minutos sin conocimientos; archivos intactos.
**Non-Goals:** EQ paramétrico manual, bit-perfect con EQ activo, recomendaciones automáticas por género (no hay datos de género fiables).

## Decisions

1. **Carátulas backend**: `mutagen.File` y leer `FLAC.pictures`, o `tags` APIC en MP3/WAV. Una sola función usada por el endpoint y el escaneo.
2. **Carátulas iOS**: si AVFoundation no da imagen y el archivo local es FLAC, leer el bloque `PICTURE` (tipo 6) de la cabecera (~30 líneas, sin librería).
3. **Perfil**: 4 ganancias (graves 90 Hz low-shelf, medios-bajos 400 Hz, presencia 3 kHz, agudos 10 kHz high-shelf), cada una limitada a ±6 dB, y un preamp igual a menos la mayor ganancia positiva para evitar clipping. Mismo formato JSON en ambas plataformas.
4. **Asistente**: un paso por banda. A y B suenan sobre el mismo fragmento, se alterna sin cortar, y se elige "A", "B" o "No noto diferencia". Segunda ronda con salto menor para afinar. Máximo 8 comparaciones. Las canciones salen de favoritos y más escuchadas; si no hay, de la biblioteca. A y B se igualan en volumen para que no gane la más fuerte.
5. **Desktop**: WebAudio `MediaElementSource` → 4 `BiquadFilterNode` → salida. El grafo se crea solo al activar el EQ por primera vez, así quien no lo usa conserva la ruta actual.
6. **iOS**: `MTAudioProcessingTap` en el `AVPlayerItem` con biquads (vDSP). Alternativa descartada: migrar a `AVAudioEngine`, porque obliga a rehacer reproducción, streaming y controles del sistema.

## Risks / Trade-offs

- WebAudio silencia fuentes sin CORS → probarlo con cada origen (local, servidor) antes de construir la UI; si un origen falla, se reproduce sin EQ y se avisa.
- `MTAudioProcessingTap` puede no engancharse en streaming remoto → se garantiza en archivos locales y descargados; en streaming, si no hay pista de audio, se reproduce sin EQ.
- Con EQ activo la señal se procesa y puede remuestrearse al formato del dispositivo → con EQ apagado no se procesa nada.
