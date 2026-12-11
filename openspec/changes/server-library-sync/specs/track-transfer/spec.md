# Spec Delta

## Purpose

Subir y bajar audio de forma reanudable, deduplicada y sin bloquear el servidor.

## ADDED Requirements

### Requirement: Resumable chunked upload
The server SHALL accept uploads in chunks with explicit offsets, SHALL report the received offset so an interrupted upload resumes, and SHALL verify the complete SHA-256 before registering the track.

#### Scenario: Connection drops
- **WHEN** an upload of 300 MB stops after 120 MB and the client resumes
- **THEN** only the remaining bytes are sent and the committed file matches the hash

#### Scenario: Wrong offset
- **WHEN** a chunk arrives with an offset different from the received size
- **THEN** the server rejects it and returns the correct offset

#### Scenario: Hash mismatch
- **WHEN** the final hash differs from the declared one
- **THEN** the upload is rejected and no track is created

### Requirement: Deduplication by hash
The server SHALL NOT receive the bytes of a track whose SHA-256 already exists and SHALL only add the new path alias.

#### Scenario: Existing content
- **WHEN** a client announces an upload with a known hash
- **THEN** the server answers that it exists and no data is transferred

### Requirement: Uploads do not block the server
The server MUST NOT hold a global lock while receiving data; temporary files SHALL be written outside any lock and SHALL expire after 24 hours.

#### Scenario: Slow upload and other requests
- **WHEN** a slow upload is in progress
- **THEN** change queries, likes and downloads respond normally

### Requirement: Ranged downloads
The server SHALL serve track content by hash with `Range` support and SHALL return `409` if the content under that hash changed.

#### Scenario: Resumed download
- **WHEN** a client requests bytes from offset N
- **THEN** it receives a `206` response starting at N
