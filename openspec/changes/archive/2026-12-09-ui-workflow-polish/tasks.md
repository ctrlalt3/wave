# Tasks

## 1. Avisos y estados vacíos

- [x] 1.1 Sustituir los avisos en página por toasts en todas las secciones y verificar con captura que no se desplaza el contenido
- [x] 1.2 Mostrar la carpeta vacía dentro del área de canciones; verificar con «carpeta sin título» de ~/Music

## 2. Descargas

- [x] 2.1 Mostrar la carpeta de destino de Beatport con botón para abrirla; verificar con la sesión real
- [x] 2.2 Barra integrada que se oculta al bajar y aparece al subir; verificar con la playlist real de 238 canciones
- [x] 2.3 Actualizar solo filas afectadas al reproducir muestras y lista virtual; verificar sin tareas largas > 50 ms

## 3. Organizador

- [x] 3.1 Mover archivos y carpetas en disco sin sobrescribir (`moveEntries`) con tests en `test/library.test.cjs`
- [x] 3.2 Panel lateral al arrastrar con carpetas destino y categorías temporales persistentes; verificar con una copia temporal de carpetas reales

## 4. Análisis y exportación

- [x] 4.1 Separar analizar de exportar: botón «Exportar…» con panel de destinos, solo AIFF marcado por defecto; verificar que analizar no crea archivos
