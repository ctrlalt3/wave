# Spec Delta

## Purpose

Mantener la biblioteca del Mac sincronizada con el servidor hub de forma automática y visible.

## ADDED Requirements

### Requirement: Durable operation queue
The Mac app SHALL record every local library change (like, hidden, order, playlist, rename, delete, new file) as an operation in an on-disk queue written atomically, and SHALL keep it across restarts until the server confirms it.

#### Scenario: Offline like
- **WHEN** the user likes a track without connection and restarts the app
- **THEN** the like is still queued and is sent after reconnecting

### Requirement: Automatic background sync
The Mac app SHALL sync at startup, when the window gains focus, after local changes (debounced) and periodically, using exponential backoff with jitter after errors, and SHALL pause when there is no network or the app is hidden.

#### Scenario: Server unreachable
- **WHEN** the server is down for 30 minutes
- **THEN** retries slow down up to the maximum interval and the queue is sent when the server returns

### Requirement: Synchronized folders
The user SHALL be able to choose which server folders sync to the Mac, and the app MUST NOT upload or delete files outside the chosen folders.

#### Scenario: Folder not selected
- **WHEN** a folder is not selected
- **THEN** its files are not downloaded and its local files are not deleted by sync

### Requirement: Preview before deletions
The Mac app SHALL show a plan listing files to be deleted, locally or on the server, with counts and space, and SHALL execute it only after the user confirms it, executing exactly the plan shown.

#### Scenario: Server removed 20 tracks
- **WHEN** a sync would delete 20 local files
- **THEN** the app shows them and waits for confirmation before deleting

#### Scenario: Locally modified file
- **WHEN** a file to delete was modified locally
- **THEN** it is excluded from the plan and flagged

### Requirement: Visible sync status
The Mac UI SHALL show the sync state (up to date, syncing with progress, pending operations, error with cause, offline) and the time of the last successful sync.

#### Scenario: Pending operations
- **WHEN** 5 operations are queued while offline
- **THEN** the UI shows «5 pendientes» and an offline state
