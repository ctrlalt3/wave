# Design

## Context

Hallazgos en el código actual (ver proposal.md):

- `ui/app.js`: `localAction` empieza con `if(working)return;`. `working` es un contador global que también suben la subida/descarga de nube, `changeHidden`, `reorder` y `pasteSongs`. Mientras alguna siga viva, «Elegir carpeta» no hace nada y no avisa. Las operaciones de nube aceptan esperas de hasta 300 s.
- `renderTracks()` vuelve a crear todas las filas (con `waveMotion.captureRows()` midiendo cada una) en cada `play`/`pause` del audio. Con miles de canciones esto bloquea el hilo.
- `ui/player.js` decodifica el audio y recorre todas las muestras en el hilo de la interfaz para calcular la onda.
- `syncLikes()` se lanza cada 15 s y al enfocar la ventana, sin comprobar si la anterior terminó.
- `ui/harmonic.js` repinta la tabla completa en cada evento de análisis si hay orden o filtro, y el análisis usa la mitad de los núcleos con prioridad normal.

## Goals / Non-Goals

**Goals:** eliminar los bloqueos observables, hacer que elegir carpeta funcione siempre y dar visibilidad y cancelación a las tareas largas.

**Non-Goals:** cambiar el diseño visual, migrar a un framework de UI, o reescribir el cliente de nube.

## Decisions

1. **Estado de operaciones por ámbito en vez de un contador global.** Un pequeño registro `ops` con claves (`local-scan`, `cloud`, `order`, `paste`, `analysis`, `download`). Cada botón solo se desactiva si su ámbito está ocupado. Alternativa descartada: mantener `working` y añadir excepciones, porque deja el mismo fallo para el siguiente botón.
2. **Escaneo cancelable en el proceso principal.** `scanLibrary` recibe un `AbortSignal` y emite progreso cada 500 canciones por `wave:scan-progress`. Una nueva selección aborta la anterior. Errores de permiso (`EACCES`/`EPERM`) se traducen a mensajes con la ruta y la indicación de Ajustes → Privacidad → Archivos y carpetas.
3. **Lista virtual.** Un componente sencillo de ventana visible (altura de fila fija, filas recicladas, 30 de margen) para la biblioteca y el análisis. `play`/`pause` solo cambia clases de la fila afectada. Se descarta una librería externa para no ampliar dependencias y mantener la CSP actual.
4. **Onda sin tareas largas.** `decodeAudioData` ya decodifica fuera del hilo de la interfaz; el cálculo de 240 picos se hace en bloques de ~8 ms cediendo el hilo entre bloques y muestreando 1 de cada 8 valores. Se descartó el Web Worker porque la página se sirve desde `file://` con `script-src 'self'` (sin `blob:`), lo que hace frágil crear workers en Electron; el resultado visible es el mismo.
5. **Análisis con prioridad baja:** el puente Python hace `os.nice(10)` y usa `min(4, núcleos/3)` procesos; se puede cambiar en Ajustes.
6. **Red acotada:** `request()` usa 25 s; las transferencias de nube usan un temporizador de inactividad de 60 s (se reinicia con cada bloque recibido) en lugar de 300 s fijos. `syncLikes` se salta si hay una en vuelo.
7. **Vigilancia en desarrollo:** `PerformanceObserver('longtask')` registra tareas > 200 ms con la sección activa, solo con `WAVE_DEBUG=1`.

## Risks / Trade-offs

- [Lista virtual rompe el arrastre para reordenar] → el arrastre usa índices de datos, no nodos; test de reordenación en la prueba de humo.
- [`OfflineAudioContext` no disponible en el worker de Electron] → ruta alternativa descrita en la decisión 4.
- [Cancelar un escaneo deja `library` a medias] → el resultado solo se adopta si el escaneo termina sin abortar.

## Migration Plan

Sin migración de datos. Si aparece una regresión, cada decisión se puede revertir por separado (archivos distintos).
