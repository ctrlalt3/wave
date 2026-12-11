# Product

<!-- impeccable:product-schema 1 -->

> Escrito sin entrevista. Lo marcado con **(supuesto)** se dedujo del repo y del encargo y está sin confirmar.

## Platform

ios

(El repo también tiene una app de escritorio en Electron y un backend en Flask. Este documento orienta el rediseño de iOS.)

## Users

Un solo usuario, DJ, con su colección personal organizada en carpetas (schranz, hard, industrial, dark, bocka). Usa el iPhone para encontrar y escuchar sus temas, preparar las carpetas de sesión que tiene en el Mac y mandar descargas al servidor. **(supuesto)** La consulta a menudo con poca luz y con prisa, en casa preparando sesión o en cabina.

## Product Purpose

Tener la música propia en el iPhone, en el servidor y en el Mac con las mismas carpetas. Va bien si el usuario sabe siempre dónde está, qué suena y que no va a perder archivos.

## Positioning

La biblioteca es suya, con sus archivos y sus carpetas. No hay catálogo ni recomendaciones de terceros.

## Operating Context

Cinco secciones:

- Mi iPhone (Mi iPad en iPad): la música guardada en el dispositivo.
- Servidor: la biblioteca remota.
- Playlists.
- Sesión: las carpetas de sesión del Mac, con sus mismas subcarpetas. Se pueden guardar sin conexión una a una.
- Descargas: pegar un enlace, elegir carpeta y descargar en el servidor.

Ajustes se abre desde un botón. La música guardada se escucha sin conexión y el servidor se conecta a mano.

## Capabilities and Constraints

- SwiftUI, iOS 17 o posterior, iPhone y iPad.
- Interfaz en español.
- El rediseño cambia el aspecto y conserva la estructura de pantallas.
- El usuario puede elegir modo (Sistema, Claro, Oscuro) y color de acento.
- Los borrados de Sesión piden confirmación y se pueden restaurar durante 30 días.

## Brand Commitments

- Nombre: Wave.
- El rediseño responde a dos quejas: la app se ve genérica (el azul y negro por defecto de iOS) y cuesta orientarse en ella.

## Product Principles

1. Primero, saber dónde estás y qué suena.
2. Las carpetas del usuario son el contenido principal y se reconocen de un vistazo.
3. Controles nativos de iOS. La identidad va en el color, la tipografía y los detalles.
4. Nada se borra sin que el usuario lo confirme.

## Accessibility & Inclusion

Dynamic Type, contraste mínimo de 4.5:1 en texto normal (en claro y oscuro), zonas táctiles de 44 pt y respeto a Reducir movimiento.
