# Spec Delta

## Purpose

Decidir qué música se sincroniza entre el Mac y el iPhone, en qué sentido, cómo y cuándo, y aplicarlo de forma segura y visible.

## ADDED Requirements

### Requirement: Sync rules
The user SHALL be able to create, edit, pause and delete sync rules, each linking one Mac folder (local library, external disk or analysis export) with one folder of the iPhone's Wave library and defining direction (Mac → iPhone, iPhone → Mac, both), mode (add only, or mirror), format towards the iPhone (original, AAC 256 kbps, ALAC) and trigger (manual or on connect).

#### Scenario: Creating a rule
- **WHEN** the user links «~/Music/Techno» to the iPhone folder «Techno» as Mac → iPhone, add only, AAC 256 kbps, on connect
- **THEN** the rule is saved and applied the next time the iPhone connects

### Requirement: Preview before applying
The system SHALL show, before applying a sync, the songs that will be copied, converted, replaced and deleted on each device and the space needed, and SHALL NOT change any file until the user confirms, except for rules with trigger «on connect» and mode «add only».

#### Scenario: Not enough space
- **WHEN** the planned sync needs more space than is free on the iPhone
- **THEN** the preview shows the shortfall and the user can deselect songs before confirming

### Requirement: Deletions require mirror mode and confirmation
The system SHALL delete files only in rules with mode «mirror», SHALL list every deletion in the preview, and SHALL require an explicit confirmation for them each time.

#### Scenario: Song removed on the Mac
- **WHEN** a song is removed from a mirrored Mac folder
- **THEN** its deletion on the iPhone appears in the preview and only happens after confirmation

### Requirement: Integrity and conflicts
The system SHALL verify every transferred file with a SHA-256 checksum before replacing the previous copy, SHALL keep the previous copy if a transfer fails, and SHALL keep both versions with a suffix when the same song changed on both devices since the last sync.

#### Scenario: Connection lost mid-transfer
- **WHEN** the Wi-Fi drops during a transfer
- **THEN** no partial file replaces the original and the sync can resume later

#### Scenario: Changed on both sides
- **WHEN** a song was edited on the Mac and on the iPhone since the last sync in a two-way rule
- **THEN** both versions are kept and the conflict is listed in the result

### Requirement: Progress and history
The system SHALL show progress per song and overall during a sync, SHALL allow cancelling it, and SHALL keep a history of the last 50 syncs with their result.

#### Scenario: Cancelling
- **WHEN** the user cancels a running sync
- **THEN** it stops after the current file, completed files stay, and the history records it as cancelled

### Requirement: Cloud fallback
The system SHALL offer to run a sync rule through the existing Wave server cloud when the iPhone is not on the same network, using the same preview and confirmation.

#### Scenario: iPhone away from home
- **WHEN** the iPhone is not reachable locally and the user runs a rule through the cloud
- **THEN** the Mac uploads the planned songs to the cloud and the iPhone applies them the next time it opens Wave
