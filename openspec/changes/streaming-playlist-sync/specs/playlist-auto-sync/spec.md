# Spec Delta

## Purpose

Mantener actualizadas en el servidor las playlists ligadas a fuentes externas, sin intervención del usuario, y avisar de las novedades en Mac e iPhone.

## ADDED Requirements

### Requirement: Periodic refresh
The server SHALL refresh every playlist linked to a SoundCloud source at the interval set for it (default every 6 hours, minimum 15 minutes) and every connected Spotify playlist at most every 15 minutes, running only one refresh per playlist at a time even with several server workers.

#### Scenario: New song in a SoundCloud playlist
- **WHEN** a song is added to a linked SoundCloud playlist
- **THEN** the server downloads it into that playlist's folder at the next refresh, without duplicating existing songs

#### Scenario: Several server workers
- **WHEN** the server runs with 4 workers
- **THEN** each scheduled refresh runs exactly once

### Requirement: Per-playlist control
The system SHALL let the user, from the Mac app, see each linked playlist with its source, last refresh, result and next refresh, change its interval, pause it, and refresh it now.

#### Scenario: Pausing
- **WHEN** the user pauses a playlist
- **THEN** the server stops refreshing it until it is resumed

### Requirement: Removals are not destructive
The server SHALL NOT delete songs from a playlist folder when they disappear from the source; it SHALL list them as «Ya no está en la fuente» so the user decides.

#### Scenario: Song removed at the source
- **WHEN** a song is removed from the SoundCloud playlist
- **THEN** the file stays and is marked as no longer in the source

### Requirement: Change notifications
The Mac and iPhone apps SHALL show «N canciones nuevas en <playlist>» after a refresh that added songs, and their libraries SHALL include the new songs without a manual reload.

#### Scenario: App open during a refresh
- **WHEN** a refresh adds 3 songs while the Mac app is open
- **THEN** a notice appears and the playlist shows the 3 songs

### Requirement: Failure reporting
The server SHALL record each refresh with its result and error, SHALL retry failed refreshes with increasing delay, and the apps SHALL show playlists whose last 3 refreshes failed.

#### Scenario: Source unavailable
- **WHEN** a SoundCloud playlist becomes private
- **THEN** the playlist shows the error and refreshes back off instead of retrying every interval
