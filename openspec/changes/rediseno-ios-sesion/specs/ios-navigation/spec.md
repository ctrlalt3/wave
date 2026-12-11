# Spec Delta

## Purpose
Define las secciones principales de la app de Wave para iOS y cómo se llega a los ajustes desde cualquiera de ellas.

## ADDED Requirements

### Requirement: Secciones principales sin Spotify
La app de iOS MUST NOT ofrecer ninguna sección ni acceso a Spotify. Sus secciones principales SHALL ser Mi iPhone (Mi iPad en iPad), Servidor y Playlists, a las que se añaden Sesión y Descargas cuando estén disponibles.

#### Scenario: Arranque de la app
- **WHEN** el usuario abre la app
- **THEN** ve las secciones principales y ninguna es Spotify ni Ajustes

### Requirement: Ajustes desde un botón
La app SHALL ofrecer un botón de Ajustes en la pantalla raíz de cada sección y, en el diseño con barra lateral, en la barra lateral.

#### Scenario: Abrir Ajustes en iPhone
- **WHEN** el usuario toca el botón de engranaje en una sección
- **THEN** se abren los Ajustes y al volver regresa a la misma sección
