---
name: Wave para iOS
description: Hierro y señal. Neutros de hormigón, un naranja para actuar y titulares condensados.
colors:
  background: "#E9E9E5"
  background-dark: "#000000"
  panel: "#F7F7F4"
  panel-dark: "#20201E"
  ink: "#161614"
  ink-dark: "#F1EFEA"
  secondary: "#52524C"
  secondary-dark: "#A9A69D"
  accent: "#9E3000"
  accent-dark: "#FF6B3D"
  on-accent: "#FFFFFF"
  on-accent-dark: "#131312"
  danger: "#A8001C"
  danger-dark: "#FF8078"
typography:
  large-title:
    fontFamily: "SF Pro Condensed"
    fontSize: "38px"
    fontWeight: 800
  title:
    fontFamily: "SF Pro Condensed"
    fontSize: "22px"
    fontWeight: 800
  heading:
    fontFamily: "SF Pro Condensed"
    fontSize: "17px"
    fontWeight: 700
  row:
    fontFamily: "SF Pro Condensed"
    fontSize: "17px"
    fontWeight: 600
  body:
    fontFamily: "SF Pro"
    fontSize: "15px"
    fontWeight: 500
  label:
    fontFamily: "SF Pro"
    fontSize: "12px"
    fontWeight: 400
rounded:
  sm: "8px"
  md: "14px"
components:
  folder-plate:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.background}"
    rounded: "{rounded.sm}"
    size: "64px"
  player-bar:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "10px 16px"
---

# Design System: Wave para iOS

## Overview

**Creative North Star: "Hierro y señal"**

Propuesta pendiente de aprobación (tarea 2.1 de `rediseno-ios-sesion`).

Wave se ve como una caja de vinilos rotulada a mano de imprenta o un cartel de techno. El fondo es gris hormigón de día y casi negro hierro de noche. Un solo naranja marca lo que se puede tocar y lo que está sonando. Los nombres de pantalla y de carpeta van en letra estrecha y gruesa, para que se lean de un vistazo. **(supuesto)** Este lenguaje encaja con los géneros de las carpetas del usuario.

Es una herramienta de uso diario. La navegación, las listas, las hojas y los menús son los de iOS.

**Key Characteristics:**

- Neutros cálidos, sin el tinte azul de iOS.
- Un único color de acción.
- Titulares en SF condensada y canciones en SF normal.
- Carpetas sin carátula reconocibles por sus dos primeras letras.
- Listas planas.

Los valores viven en `ios/Wave/WaveTheme.swift`.

## Colors

Hormigón, hierro y un naranja de señal. Cada color tiene una variante clara y otra oscura (sufijo `-dark`).

### Primary

- **Naranja de señal** (`accent`): botones, iconos activos, progreso y la canción que suena. La fila activa lo usa al 12 % de opacidad.

El usuario puede cambiarlo en Ajustes. "Wave" es el valor por defecto; Sistema (azul), Verde, Rosa, Naranja y Morado tienen también sus dos variantes.

### Neutral

- **Hormigón / hierro** (`background`): fondo y filas.
- **Panel** (`panel`): barra del reproductor y tarjetas de opción.
- **Tinta** (`ink`): texto principal y placas de carpeta.
- **Gris de apoyo** (`secondary`): artista, duración, explicaciones.
- Los separadores usan el color de sistema.

### Estado

- **Rojo de error** (`danger`): mensajes de fallo, junto al texto que dice qué pasó.
- Las acciones destructivas y el corazón de "Me gusta" usan el rojo de sistema.

### Contraste

Peor caso entre los seis acentos (WCAG):

| Par | Claro | Oscuro |
|---|---|---|
| tinta sobre fondo | 14.89 | 16.18 |
| gris sobre fondo | 6.46 | 7.64 |
| gris sobre fila activa | 5.27 | 6.19 |
| acento sobre fondo | 5.90 | 6.57 |
| acento sobre panel | 6.69 | 5.77 |
| acento sobre fila activa | 4.92 | 5.64 |
| texto sobre acento | 7.18 | 6.57 |
| error sobre fondo | 6.43 | 7.62 |

### Named Rules

**La regla de la señal.** El acento significa "puedes tocarlo" o "esto está sonando". No se usa de adorno.

## Typography

**Display Font:** SF Pro Condensed
**Body Font:** SF Pro

Siempre con estilos de Dynamic Type. Los tamaños de arriba son los del ajuste de texto por defecto.

### Hierarchy

- **Large title** (heavy, 38 pt): nombre de la sección en la barra de navegación. Dentro de una carpeta, 18 pt bold.
- **Title** (heavy, `title2`): reproductor y estados vacíos.
- **Heading** (bold, `headline`, mayúsculas): cabeceras de sección como CARPETAS o NUEVA DESCARGA.
- **Row** (semibold, `body`): nombres de carpeta y de playlist.
- **Body** (medium, `subheadline`; bold si está sonando): títulos de canción.
- **Label** (regular, `caption`): artista, contadores y avisos. Las duraciones usan cifras de ancho fijo.

## Layout

Una columna de lista a todo el ancho en iPhone; barra lateral en iPad y en horizontal. La barra del reproductor flota abajo, con 12 pt de margen lateral. Las filas miden 64 pt como mínimo y las zonas táctiles, 44 pt.

En tamaños de accesibilidad los nombres no se recortan y la duración pasa debajo del artista. La barra del reproductor deja de crecer en `accessibility1` para no tapar la lista.

## Elevation & Depth

Plano. La profundidad sale del cambio de tono entre fondo y panel y de un borde de 0,5 pt en la barra del reproductor. Los desenfoques son los materiales de sistema y solo aparecen en controles que flotan sobre una carátula o sobre la lista.

## Shapes

- 8 pt en carátulas y placas (en miniaturas pequeñas, proporcional al tamaño).
- 14 pt en la barra del reproductor y las tarjetas de opción.

## Components

### Título de pantalla

Siempre visible. Grande en la raíz de cada sección, pequeño dentro de una carpeta.

### Placa de carpeta

Cuadrado de tinta con las dos primeras letras del nombre en condensada muy gruesa. Aparece cuando la carpeta no tiene carátula.

### Fila de canción

Carátula de 52 pt, título, artista y duración. La que suena lleva el título en acento y negrita e icono de altavoz. La selección también se anuncia a VoiceOver.

### Barra del reproductor

Panel flotante con carátula, título, "Me gusta", pausa, siguiente y una línea de progreso en acento.

### Botón de reproducir

En el reproductor grande, un cuadrado de esquinas redondeadas (14 pt) relleno de acento, como un pad. Todavía no está aplicado: hoy es un círculo con borde.

### Formularios y estados (Sesión, Descargas)

Secciones de lista con controles nativos (campo de texto, selector, interruptor, deslizar para borrar). El progreso lleva siempre texto al lado. Un error dice qué pasó en rojo y, si se puede, ofrece "Reintentar".

### Estado vacío

Icono en acento, una frase en Title y otra en gris que dice qué hacer.

## Do's and Don'ts

### Do:

- **Do** tomar color y tipografía de `WaveTheme`.
- **Do** probar cada pantalla en claro, oscuro y con texto grande.
- **Do** usar SF Symbols y controles de iOS.

### Don't:

- **Don't** usar el acento como decoración.
- **Don't** meter la lista en tarjetas.
- **Don't** escribir tamaños de letra fijos en texto que se lee.
- **Don't** dar un color distinto a cada carpeta.

## Pendiente de alinear en el código (tarea 2.3)

- Botón de reproducir: sigue circular (`PlayerViews.swift`).
- `LocalStorageView.swift`: paleta de siete colores por carpeta, tamaños de letra fijos y esquinas de 20 pt.
- Avisos en naranja de sistema en lugar de `danger` (`WaveDockView.swift`, `WaveDockLibraryView.swift`).
- Esquinas de 12 y 20 pt sueltas en la barra lateral, la cola, Descubrir y la carátula grande.
