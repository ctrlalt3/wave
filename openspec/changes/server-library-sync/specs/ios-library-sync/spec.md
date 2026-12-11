# Spec Delta

## Purpose

Hacer que la app iOS sincronice con el servidor hub sin trabajo redundante, sin pérdida de datos y con control del espacio.

## ADDED Requirements

### Requirement: Persisted content hash
The iOS app SHALL store the SHA-256, size and modification time of every imported song and SHALL recompute the hash only when size or modification time changes.

#### Scenario: App launch with a large library
- **WHEN** the app starts with 5000 unchanged songs
- **THEN** no song file is read to compute hashes

### Requirement: Batched local index
The iOS app MUST NOT rewrite the whole library index per song; it SHALL store the index in SQLite or write it in batches, and importing N songs SHALL perform a bounded number of writes.

#### Scenario: Importing a folder
- **WHEN** 2000 songs are imported
- **THEN** the index is written in batches, not 2000 times

### Requirement: Local operation queue and optimistic likes
The iOS app SHALL apply likes immediately in the UI, SHALL queue the operation durably, and SHALL reconcile with the server without blocking other actions.

#### Scenario: Like without connection
- **WHEN** the user likes or unlikes a song in airplane mode
- **THEN** the heart changes at once and the operation is sent when the network returns

### Requirement: Background downloads
The iOS app SHALL download tracks using a background `URLSession` so transfers continue when the app is suspended, and SHALL resume or retry interrupted downloads without leaving orphan files.

#### Scenario: App suspended mid-download
- **WHEN** the user leaves the app during a folder download
- **THEN** downloads continue and the index reflects the finished files on return

### Requirement: On-demand versus offline folders
The iOS app SHALL let the user mark each folder as on-demand or offline, SHALL show the space needed versus free space before marking a folder offline, and SHALL bound the on-demand cache size.

#### Scenario: Not enough space
- **WHEN** an offline folder needs more space than is free
- **THEN** the app warns and does not start the download

### Requirement: No deletion without local-change check
The iOS app MUST NOT delete a local song because the server reports a deletion unless its hash equals the last synced hash; otherwise it SHALL keep it and flag it.

#### Scenario: Edited local file
- **WHEN** the server deletes a track whose local copy differs from the last synced hash
- **THEN** the song stays and is marked as locally modified
