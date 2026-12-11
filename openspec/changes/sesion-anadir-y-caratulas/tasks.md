# Tasks

Orden: la fase 1 va primero (todo lo demás usa su API). Las fases 2 y 3 tocan los mismos archivos (`ui/session.js`, `ui/index.html`, `ui/style.css`), así que son secuenciales. La fase 4 admite paralelo: la revisión solo lee código.

## 1. Proceso principal (secuencial, primero)
- [x] 1.1 Carátulas de archivos de sesión y de canciones del servidor en Sesión (`main.cjs`)
- [x] 1.2 Añadir a Sesión desde la biblioteca (canciones o carpeta, local o servidor) y crear la primera carpeta (`main.cjs`, `preload.cjs`, `sync-sessions.cjs`)

## 2. Biblioteca → Sesión (secuencial, tras 1)
- [x] 2.1 Botón «Sesión» en cada canción, en la selección y en cada carpeta
- [x] 2.2 Selector de destino con «Nueva carpeta» dentro

## 3. Vista Sesión (secuencial, tras 2)
- [x] 3.1 Carátula en las filas de ambas pestañas
- [x] 3.2 Campo «Crear carpeta» a la vista

## 4. Cierre (4.1 y 4.2 en paralelo)
- [x] 4.1 `npm test` y prueba en la app con `wave-debug`
- [x] 4.2 Revisión de código (solo lectura)
