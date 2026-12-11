# Proposal

## Why

Tras usar Wave con su música, el usuario encuentra fricciones: no sabe en qué carpeta acaban las descargas de Beatport; los avisos dentro de la página desplazan el contenido; una carpeta vacía muestra un bloque grande arriba que rompe la vista; no puede mover canciones ni carpetas; el Análisis mezcla analizar con exportar a Rekordbox/Engine; la barra de descarga se ve como un panel separado; y escuchar muestras de Beatport ralentiza el Mac porque cada play repinta toda la lista con sus carátulas.

## What Changes

- Avisos como toasts apilados (abajo a la derecha) en lugar de mensajes dentro de la página; los de error y éxito se cierran solos.
- Las descargas de Beatport muestran la carpeta de destino (la de beatportdl) con botón para abrirla.
- Carpeta vacía: mensaje discreto dentro del área de canciones, sin desplazar la interfaz.
- Organizador: al arrastrar canciones o carpetas se abre un panel lateral con las carpetas de la biblioteca como destinos y categorías temporales creadas por el usuario; soltar en una carpeta mueve los archivos en disco; las categorías guardan elementos hasta moverlos de golpe.
- Análisis: analizar no exporta nada; «Exportar…» abre un panel con los destinos (AIFF, XML de Rekordbox, Engine DJ) desmarcados salvo AIFF.
- Barra de selección/descarga integrada sin separación, que se oculta al bajar y reaparece al subir.
- Rendimiento: reproducir muestras solo actualiza las filas afectadas y las listas largas de vista previa son virtuales.

## Capabilities

### New Capabilities
- `ui-feedback`: avisos no intrusivos (toasts) y estados vacíos en su sitio.
- `library-organizer`: mover canciones y carpetas arrastrando a un panel lateral con carpetas y categorías temporales.
- `harmonic-export`: separación entre analizar y exportar.

### Modified Capabilities
- `download-preview`: destino visible de la descarga, barra integrada que se oculta con el scroll y muestras sin repintados completos.

## Impact

- `desktop/ui/app.js` (notice → toast, vacío, arrastre), nuevo `ui/organizer.js`, `ui/downloads.js`, `ui/harmonic.js`, `ui/index.html`, CSS.
- `desktop/library.cjs` + `main.cjs`: mover archivos y carpetas dentro de la biblioteca local (sin sobrescribir).
- `ui/virtual-list.js`: umbral configurable.
