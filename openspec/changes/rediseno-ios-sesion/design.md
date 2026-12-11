# Design

## Context

Las pestañas de iOS salen de `WaveSection.allCases` (`WaveApp.swift`), que usan la `TabView`, la barra lateral (`AdaptiveLayout.swift`) y el gesto de cambio de sección (`WaveNavigation.swift`). El servidor ya tiene índice, `/api/uploads`, `/api/sync/*` y `/api/download` (solo SoundCloud, sin carpeta de destino). iOS ya agrupa aparte las carpetas bajo `sesion` en Almacenamiento.

## Goals / Non-Goals

**Goals:**
- Cambios pequeños sobre lo que existe: reutilizar sync, subidas y el estilo nativo de SwiftUI.

**Non-Goals:**
- Reescribir la navegación o el motor de sync.

## Decisions

- **Ajustes sale de las pestañas** quitando `settings` de la enumeración de secciones y presentándolo como hoja desde un botón en la barra de navegación. Alternativa descartada: dejarlo como sexta pestaña (iOS la esconde bajo «Más»).
- **Sesión son carpetas del índice del servidor** con un prefijo común, no un almacén nuevo. Así hereda papelera, borrados con confirmación y descargas bajo demanda.
- **El Mac guarda una lista de carpetas de sesión** (rutas absolutas); si una ruta no existe, se salta entera antes de calcular borrados.
- **Descargas amplía `/api/download`** con una carpeta de destino opcional validada con `safe_library_path`.

## Risks / Trade-offs

- [El volumen externo desmontado parece una carpeta vacía] → comprobar la raíz antes de comparar y cubrirlo con test.
- [Nombres con caracteres especiales, como `K Ø Z L Ø V`] → rutas en NFC, que el índice ya usa.
- [8,6 GB en el iPhone] → bajo demanda por defecto.
