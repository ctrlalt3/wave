# Spec Delta

## Purpose

Buscar en SoundCloud y escuchar sus canciones y sets dentro de Wave, servidos por el servidor Wave y sin descargarlos.

## ADDED Requirements

### Requirement: SoundCloud search
The system SHALL let the user search SoundCloud from Wave and SHALL show songs, sets and users with title, uploader, artwork and duration.

#### Scenario: Searching
- **WHEN** the user searches «hard techno set»
- **THEN** matching songs and sets appear within 5 seconds

### Requirement: Streaming through the server
The system SHALL play SoundCloud songs and sets in Wave's player using audio served by the Wave server, with seeking, and SHALL NOT store the audio as files in the library.

#### Scenario: Playing a set
- **WHEN** the user plays a SoundCloud set
- **THEN** its songs play in order in Wave's player and no file is added to the server or the Mac

#### Scenario: Song not streamable
- **WHEN** SoundCloud does not allow streaming a song
- **THEN** Wave shows it as not available and skips to the next one

### Requirement: From streaming to library
The system SHALL let the user add a streamed SoundCloud set to the server as an auto-synced playlist in one action.

#### Scenario: Following a set
- **WHEN** the user clicks «Seguir en el servidor» on a set
- **THEN** a server playlist linked to that set is created and synced according to `playlist-auto-sync`
