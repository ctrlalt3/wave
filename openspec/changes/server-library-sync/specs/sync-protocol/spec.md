# Spec Delta

## Purpose

Definir cómo los clientes leen cambios y envían operaciones al servidor hub, y cómo convergen los conflictos.

## ADDED Requirements

### Requirement: Change feed with monotonic cursor
The server SHALL expose `GET /api/sync/changes?since=<cursor>` returning changes in cursor order with pagination, including tombstones for deletions, and SHALL answer `410` when the cursor is older than the retained tombstones.

#### Scenario: Paginated read
- **WHEN** 1200 changes exist after the cursor and the limit is 500
- **THEN** the server returns 500 changes, a next cursor and `has_more` true

#### Scenario: Deletion visible
- **WHEN** a track was deleted after the client's cursor
- **THEN** the feed contains a delete tombstone for that track

#### Scenario: Expired cursor
- **WHEN** a client sends a cursor older than the oldest retained tombstone
- **THEN** it gets `410` and performs a full paginated resync

### Requirement: Idempotent push
The server SHALL accept `POST /api/sync/push` with operations identified by an operation id and SHALL apply each operation at most once, returning the original result when it is resent.

#### Scenario: Retry after timeout
- **WHEN** a client resends a batch whose response was lost
- **THEN** no operation is applied twice and the results match the first response

#### Scenario: Partial failure
- **WHEN** one operation in a batch is invalid
- **THEN** the other operations are applied and the invalid one reports an error

### Requirement: Server-clock field-level resolution
The server SHALL resolve scalar metadata conflicts per field with last-writer-wins using the server clock, and MUST NOT order changes by any client clock.

#### Scenario: Two devices rename a playlist
- **WHEN** the Mac and the iPhone rename the same playlist offline and push in turn
- **THEN** the later push wins and both devices converge to that name

### Requirement: Likes as a set with tombstones
The server SHALL store each like as a per-track entry with liked state and server timestamp, SHALL apply queued operations from one device in their order, and SHALL NOT let a client replace the whole like set.

#### Scenario: Offline unlike
- **WHEN** a device unlikes a track offline, other devices change nothing, and the device reconnects
- **THEN** the unlike is applied and all devices converge to unliked

#### Scenario: Like on one device, unlike on another
- **WHEN** both change the same track concurrently
- **THEN** the operation applied last by the server wins and both devices converge to it

### Requirement: Playlist merge
The server SHALL treat playlist items as a set with additions and per-item tombstones and SHALL order them with fractional keys, so that concurrent edits from two devices are merged.

#### Scenario: Concurrent additions
- **WHEN** two devices add different tracks to the same playlist offline
- **THEN** after both sync the playlist contains both tracks on both devices

#### Scenario: Delete versus later edit
- **WHEN** a playlist is deleted on one device and edited later on another
- **THEN** the playlist is restored with the edit

### Requirement: File conflicts preserve data
The system MUST NOT delete a local file whose content differs from the last synced version when the server reports its deletion, and SHALL keep both files when two devices upload different content to the same path.

#### Scenario: Deleted on server, edited locally
- **WHEN** the server deletes a track that the Mac modified locally
- **THEN** the Mac keeps the file and marks it as locally modified

#### Scenario: Same path, different content
- **WHEN** two devices upload different files to the same path
- **THEN** both exist, the second with the device name as suffix
