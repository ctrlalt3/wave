# Spec Delta

## Purpose

Escuchar Spotify desde Wave y tener a mano las playlists de Spotify del usuario, siempre actualizadas por el servidor.

## ADDED Requirements

### Requirement: Account connection
The system SHALL let the user connect a Spotify account once through Spotify's own authorization page, SHALL store the resulting access only on the Wave server, and SHALL let the user disconnect it from Ajustes.

#### Scenario: Connecting
- **WHEN** the user clicks «Conectar Spotify» and approves access on Spotify's page
- **THEN** the Spotify section shows the account name and their playlists

#### Scenario: Disconnecting
- **WHEN** the user clicks «Desconectar Spotify»
- **THEN** the server deletes the stored access and the section returns to search only

### Requirement: Playback from Wave
With a Premium account, the system SHALL start playback of a Spotify song, album or playlist from Wave on a Spotify Connect device the user picks (the Mac's Spotify app by default) and SHALL control play, pause, next, previous, seek and volume from Wave's player, showing the current song and position.

#### Scenario: Playing a playlist
- **WHEN** the user plays one of their Spotify playlists in Wave
- **THEN** it starts on the selected device within 3 seconds and Wave's player shows the song, artwork and progress

#### Scenario: No active device
- **WHEN** no Spotify Connect device is available
- **THEN** Wave offers to open the Spotify app and retries when it appears

#### Scenario: Free account
- **WHEN** the connected account is not Premium
- **THEN** Wave explains that playback needs Premium and keeps search, playlists and «Abrir en Spotify»

### Requirement: Personal playlists kept up to date
The system SHALL show the user's Spotify playlists and saved songs as refreshed by the server, and SHALL mark each song as available in the Wave server, on this Mac, or missing.

#### Scenario: Song added in Spotify
- **WHEN** the user adds a song to a Spotify playlist on their phone
- **THEN** it appears in that playlist in Wave after the next server refresh, at most 15 minutes later

#### Scenario: Missing song
- **WHEN** a playlist song is not in the user's libraries
- **THEN** it is marked as missing with an action to search it on Beatport
