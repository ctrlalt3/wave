## 1. Carátulas FLAC y WAV

- [x] 1.1 Backend: función única de carátula (FLAC.pictures y APIC) en `app.py`, usada por `/api/artwork` y el escaneo, con test
- [x] 1.2 iOS: leer el bloque PICTURE de FLAC cuando AVFoundation no da imagen (`ArtworkCache`), con test
- [x] 1.3 Revisar en desktop un FLAC real que falle (límite de 5 MB, formato de imagen) en `wave:artwork` y corregir

## 2. Motor de ecualización en desktop

- [x] 2.1 Prueba: WebAudio suena con pista local y de servidor (CORS), WAV y FLAC 24/96
- [x] 2.2 Módulo de perfil (4 bandas, límites, preamp, JSON) con test
- [x] 2.3 Cadena de filtros en `player.js`, creada solo al activar

## 3. Asistente guiado en desktop

- [x] 3.1 Lógica de comparaciones (rondas, "no noto diferencia", volumen igualado) con test
- [x] 3.2 Selección de fragmentos desde favoritos y más escuchadas
- [x] 3.3 UI en Ajustes > Sonido: asistente, activar/desactivar, repetir, borrar
- [x] 3.4 `npm test` y smoke

## 4. iOS

- [x] 4.1 `MTAudioProcessingTap` con los 4 biquads y preamp, con test del filtro
- [x] 4.2 Asistente y controles en `WaveSettingsView`
- [ ] 4.3 Probar en el iPhone 15 Pro físico: WAV, FLAC, streaming, pantalla bloqueada
