# Spec Delta

## Purpose

Mantener en el servidor un índice transaccional de la biblioteca con identidad estable por contenido y metadatos versionados.

## ADDED Requirements

### Requirement: Transactional SQLite index
The server SHALL keep library metadata in a SQLite database in WAL mode shared safely by several gunicorn workers, and SHALL write each mutation and its change-log entry in a single transaction.

#### Scenario: Concurrent writers
- **WHEN** four workers apply like changes at the same time
- **THEN** every change is stored once and the change log has no gaps or duplicate cursors

### Requirement: Content identity with path aliases
The server SHALL identify a track by its SHA-256, SHALL keep one primary path and any number of NFC-normalized aliases, and SHALL treat identical content in several paths as one track.

#### Scenario: Same song in two folders
- **WHEN** two files with the same bytes exist in different folders
- **THEN** the index has one track with two paths

#### Scenario: NFD path from macOS
- **WHEN** a client sends a path in NFD form
- **THEN** it resolves to the same track as the NFC form

### Requirement: Versioned metadata
The server SHALL store likes, hidden flags, folder orders, playlists (as lists of tracks) and folders with a per-entity version and server timestamp.

#### Scenario: Playlist of tracks
- **WHEN** a playlist is created with three tracks
- **THEN** it is stored as an ordered list of three track ids and keeps its items after a track is renamed

### Requirement: Safe delete and rename
The server SHALL move deleted tracks and folders to a trash directory instead of removing them, SHALL keep them for a configurable retention (30 days by default), and SHALL update aliases without losing likes or playlist membership on rename or move.

#### Scenario: Delete and restore
- **WHEN** a track is deleted and then restored within the retention period
- **THEN** it returns with its likes and playlist membership

#### Scenario: Rename keeps likes
- **WHEN** a folder is renamed
- **THEN** its tracks keep their ids, likes and playlist items

### Requirement: Migration from current files
The server SHALL provide an idempotent migration from `play_stats.json`, `.wave-library.json`, the cloud aliases and `playlists/`, with a dry-run mode and a backup of the originals.

#### Scenario: Dry run
- **WHEN** the migration runs with `--dry-run`
- **THEN** it reports counts of tracks, likes, hidden items and playlists and writes nothing

#### Scenario: Re-running
- **WHEN** the migration runs twice
- **THEN** the second run changes nothing

### Requirement: Incremental hashing
The server MUST NOT hash the library inside a request or under a global lock; a background job SHALL hash only new or changed files, using a cache keyed by size, mtime and inode, and SHALL record external changes (for example files added by the playlist scheduler) as server changes.

#### Scenario: Manifest request during hashing
- **WHEN** a client requests changes while the background job hashes a large file
- **THEN** the request answers immediately

#### Scenario: File added outside the API
- **WHEN** the scheduler writes a new file in `downloads/`
- **THEN** the index registers it and the next change query returns it
