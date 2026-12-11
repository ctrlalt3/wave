# Handoff

## Punto de partida (2026-12-09)
Un agente anterior dejó las fases 1–3 escritas pero sin marcar ni probar en la app. `npm test` 100/100. Se aprovechan tal cual; falta verificar y revisar. iOS lo lleva otra sesión (`rediseno-ios-sesion`): no tocar.

## Cierre (2026-12-09)
Hecho: verificado lo heredado; añadido botón «+» a carpetas y canciones en la vista Columnas; arreglado crear carpeta con el nombre de una sesión de disco desconectado (antes decía «creada»).
Archivos extra: `ui/player.js`, `ui/app.js`, `ui/style.css`, `main.cjs`.
Verificado: `npm test` 100/100. `wave-debug` (backend Flask): canción a carpeta nueva y a subcarpeta nueva, playlist a carpeta existente, crear carpeta en Sesión, carátulas en «En este Mac». En «En el servidor» la URL de la carátula responde 200, pero no se ve en pruebas porque el servidor local es http y la interfaz solo carga https (el real lo es).
Pendiente: sin botón en «Ahora suena», cola ni Descubre. No reinstalado en el Mac. Sin commit.
