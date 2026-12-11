# Proposal

## Why

En la sección Sesión del Mac las canciones salen sin carátula, y para meter algo en Sesión hay que ir a la propia sección y buscar los archivos en el Finder.

## What Changes

- Las filas de Sesión (En este Mac y En el servidor) enseñan la carátula.
- Cada canción y cada playlist/carpeta tiene una acción visible «Añadir a Sesión» con selector de carpeta destino y «Nueva carpeta» en el mismo diálogo.
- En la vista Sesión se crean carpetas con un campo a la vista, sin diálogos del sistema.

Causa de las carátulas: las filas de Sesión no pedían ninguna imagen y el proceso principal no resolvía carátulas de archivos de sesión. El servidor ya sirve `/api/artwork/<ruta>` (rutas anidadas, FLAC e ID3): **no hay cambios de backend**.

## Impact

Solo `desktop/`: `main.cjs`, `preload.cjs`, `sync-sessions.cjs`, `ui/`.
