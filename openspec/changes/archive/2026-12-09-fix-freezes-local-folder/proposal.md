# Proposal

## Why

Wave para Mac se queda congelada a ratos y el botón «Elegir carpeta» de Música de este Mac no responde. En el código hay causas concretas: un contador global `working` que hace que `localAction` salga en silencio mientras cualquier otra operación (subida/descarga de nube, guardado de orden, pegado) siga en curso; peticiones de nube con hasta 300 s de espera; tablas que se reconstruyen enteras en cada play/pausa; y cálculo de la onda y del análisis armónico que compiten con la interfaz.

## What Changes

- Elegir carpeta local funciona siempre: ya no depende de que no haya otra operación en curso, y si no puede abrirse lo explica en pantalla.
- Cada operación larga muestra su estado y se puede cancelar; ninguna bloquea controles de otras secciones.
- Las listas grandes (biblioteca local, servidor, análisis) se pintan por ventanas visibles y se actualizan fila a fila en vez de reconstruirse.
- La onda se calcula fuera del hilo de la interfaz y el análisis armónico se ejecuta con prioridad baja y menos procesos.
- Peticiones de red con tiempos máximos acotados y sin solaparse (sondeo de Me gusta).
- Detector de bloqueos en desarrollo: registra en consola cualquier tarea del hilo principal de más de 200 ms.

## Capabilities

### New Capabilities
- `local-library`: selección y lectura de la carpeta de música del Mac, con estados de carga y error visibles.
- `ui-responsiveness`: garantías de respuesta de la interfaz con bibliotecas grandes, tareas de fondo y red lenta.

### Modified Capabilities
<!-- Ninguna: el proyecto no tenía specs. -->

## Impact

- `desktop/ui/app.js`, `ui/player.js`, `ui/harmonic.js`, `ui/navigation.js` (estado de operaciones, render por ventanas, onda).
- `desktop/main.cjs`, `server-client.cjs`, `cloud-client.cjs` (tiempos máximos, cancelación).
- `desktop/harmonic.cjs`, `harmonic/bridge.py` (prioridad y número de procesos del análisis).
- Nuevos tests en `desktop/test/` y prueba de humo con una biblioteca sintética de 20 000 canciones.
