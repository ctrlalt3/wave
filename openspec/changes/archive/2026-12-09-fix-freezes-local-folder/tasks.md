# Tasks

## 1. Estado de operaciones y selector de carpeta

- [x] 1.1 Sustituir el contador `working` por un registro de operaciones por ámbito en `ui/app.js` y verificar que «Elegir carpeta» abre el selector durante una descarga de nube simulada (prueba de humo)
- [x] 1.2 Hacer `scanLibrary` cancelable y con progreso (`AbortSignal`, `wave:scan-progress`) y verificar con un test en `test/library.test.cjs` que un escaneo abortado no sustituye la biblioteca
- [x] 1.3 Traducir errores de permiso, disco desconectado y carpeta vacía a mensajes visibles y verificar cada caso con tests unitarios
- [x] 1.4 Documentar el comportamiento en `desktop/README.md` (sección Bibliotecas) y verificar que el texto coincide con los mensajes de la app

## 2. Render de listas grandes

- [x] 2.1 Implementar la lista virtual reutilizable en `ui/virtual-list.js` y verificar con 20 000 filas sintéticas que el render inicial tarda menos de 100 ms
- [x] 2.2 Usarla en la tabla de biblioteca, manteniendo selección, reordenación por arrastre y teclado, y verificar la reordenación en la prueba de humo
- [x] 2.3 Actualizar solo la fila afectada en `play`/`pause`/`wave-track` y verificar con `longtask` que no hay tareas > 200 ms al alternar reproducción
- [x] 2.4 Usar la lista virtual y actualizaciones por fila en `ui/harmonic.js` y verificar con 5 000 canciones restauradas

## 3. Trabajo de fondo y red

- [x] 3.1 Calcular la onda sin tareas largas (bloques que ceden el hilo, ver diseño) y verificar que la vista de canción responde mientras se calcula la onda de un FLAC de 30 MB
- [x] 3.2 Bajar la prioridad y el número de procesos del análisis (`os.nice`, ajuste en Ajustes) y verificar que el análisis de 50 canciones no produce tareas largas en la interfaz
- [x] 3.3 Acotar tiempos de red e inactividad en `server-client.cjs`/`cloud-client.cjs`, evitar solapes en `syncLikes` y verificar con tests de servidor que no responde
- [x] 3.4 Añadir cancelación visible a subida/descarga de nube y verificar que se detienen en menos de 3 s

## 4. Verificación integrada

- [x] 4.1 Ejecutar `npm test` y la prueba de humo con `WAVE_DEBUG=1` y verificar cero tareas largas > 200 ms en navegación, reproducción y análisis

## 5. Carpeta por defecto, carga bajo demanda y espacio de la lista

- [x] 5.1 Cargar carpetas bajo demanda (`openLibrary`/`loadFolder`/`loadAll`) y rechazar el disco entero y carpetas del sistema; verificar con tests en `test/library.test.cjs`
- [x] 5.2 No abrir ninguna carpeta al iniciar salvo la marcada con «Abrir al iniciar», con lista de carpetas recientes; verificar con la configuración real del usuario (`folder: "/"`) y ~/Music
- [x] 5.3 Cabecera contraíble en Música de este Mac, Servidor y Análisis, recordada entre sesiones; verificar con captura de ~/Music real
- [x] 5.4 Scroll en la lista de carpetas y el explorador en columnas; verificar con ~/Music real que se puede desplazar
- [x] 5.5 Carpetas contraíbles y contraídas por defecto, cabecera contraída por defecto, lista de canciones sin contenedor; verificado con ~/Music real (`test/real-library.cjs`)
- [x] 5.6 Refinamiento impeccable (Operate): sin etiquetas sobre títulos, sin monoespaciada decorativa, iconos SVG de Me gusta, contraste ≥4.5:1, selección y scroll con la paleta; verificado con `impeccable detect` (solo quedan avisos de 11px y la imagen vacía oculta del diálogo Descubre)
