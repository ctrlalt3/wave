# Spec Delta

## Purpose

Mostrar qué contiene un enlace o resultado antes de descargarlo, elegir qué canciones bajar y seguir el estado de cada una.

## ADDED Requirements

### Requirement: Preview before download
The system SHALL show a preview of the songs contained in a pasted Beatport track, release, chart, playlist, artist or label link, and in SoundCloud sets or other yt-dlp playlists, before any file is downloaded.

#### Scenario: Pasting a Beatport playlist
- **WHEN** the user pastes a Beatport playlist link
- **THEN** a preview lists its songs with title, artists, mix, BPM, key, genre and length, and nothing is downloaded yet

#### Scenario: Pasting a SoundCloud set
- **WHEN** the user pastes a SoundCloud set link
- **THEN** the preview lists its songs with title, uploader and length

#### Scenario: Link without preview support
- **WHEN** the link cannot be previewed
- **THEN** the system says so and still offers to download it directly

### Requirement: Choosing songs
The system SHALL let the user select and deselect songs in the preview, select all, and filter by text, BPM range and key, and SHALL download only the selected songs.

#### Scenario: Downloading part of a playlist
- **WHEN** the user deselects 3 of 20 songs and confirms
- **THEN** only the 17 selected songs are downloaded

### Requirement: Already owned songs
The system SHALL mark songs that already exist in the download folder as «Ya la tienes» and SHALL leave them unselected by default.

#### Scenario: Partial duplicate playlist
- **WHEN** 5 songs of a previewed playlist already exist in the download folder
- **THEN** those 5 appear marked and unselected, and the rest selected

### Requirement: Per-song download queue
The system SHALL show each queued song with its state (en cola, descargando, hecha, error with reason) and SHALL allow cancelling the remaining queue.

#### Scenario: One song fails
- **WHEN** one song fails because it is territory restricted
- **THEN** that row shows the error and the remaining songs continue downloading
