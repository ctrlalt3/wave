# Tasks

## 1. Limpieza de navegación (iOS)

- [x] 1.1 Eliminar Spotify de iOS (`SpotifyView.swift`, sección, textos y ajustes del proyecto que solo use Spotify); verificar que el proyecto compila y no quedan referencias
- [x] 1.2 Sacar Ajustes de las pestañas y abrirlo desde un botón de engranaje en cada sección y en la barra lateral; verificar con los tests de iOS
- [ ] 1.3 Instalar en el iPhone 15 Pro y comprobar que se ven Mi iPhone, Servidor y Playlists y que Ajustes abre y cierra

## 2. Nuevo aspecto (iOS)

- [ ] 2.1 Definir PRODUCT.md y DESIGN.md con `impeccable`; verificar que el usuario aprueba la dirección visual
- [x] 2.2 Aplicar color y tipografía en `WaveTheme.swift`; verificar contraste en claro y oscuro
- [ ] 2.3 Aplicar los componentes en las secciones y el reproductor; verificar en el iPhone con texto grande

## 3. Sesión

- [x] 3.1 Mac: elegir carpetas de sesión y subirlas con su estructura; test de subcarpetas y nombres con caracteres especiales
- [x] 3.2 Mac: pausar si la carpeta no está accesible; test que verifica cero borrados con la ruta ausente
- [x] 3.3 iOS: pestaña Sesión con el árbol de carpetas y sin conexión por subcarpeta; tests del árbol
  - Tests del árbol pasan en el iPhone 15 Pro (2026-12-10); falta la comprobación visual
- [x] 3.4 iOS: importar archivos a una subcarpeta y subirlos; verificar que llegan al Mac (dado por bueno por el usuario: la sincronización de Sesión funciona)
  - Pendiente: tests de importación pasan en el iPhone; falta importar a mano y comprobar que llega al Mac
- [x] 3.5 Borrados con confirmación y papelera de 30 días en iOS; tests de restauración
  - Tests de restauración pasan en el iPhone 15 Pro (2026-12-10); `library_ops.py` desplegado; falta probar un borrado real contra el Mac
- [ ] 3.6 iOS: carátulas en Sesión, «Añadir a Sesión» al mantener pulsada una canción o carpeta (eligiendo destino) y «Nueva carpeta» arriba
  - Pendiente: instalado en el iPhone, tests de sesión pasan; falta comprobarlo a mano

## 4. Descargas

- [x] 4.1 Servidor: carpeta de destino en `/api/download` y playlists; tests incluyendo rutas maliciosas
- [ ] 4.2 iOS: pestaña Descargas (pegar URL, elegir carpeta, progreso, errores); tests de validación de URL
  - Pendiente: `DownloadsTests` pasan en el iPhone 15 Pro (2026-12-10) y `app.py` está desplegado; falta ver la pestaña y hacer una descarga real a mano

## 5. Revisión

- [ ] 5.1 Animaciones, accesibilidad y textos (`humanizer`); verificar en el iPhone 15 Pro
  - Pendiente: textos y etiquetas revisados (Mac visto en wave-debug); falta verificar en el iPhone
- [ ] 5.2 Revisión de código final; verificar que `npm test`, tests de Python y de iOS pasan
  - Pendiente: revisión hecha, `npm test` (85) y Python (124) pasan; tests de iOS compilan, sin ejecutar
