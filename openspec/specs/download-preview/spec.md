# download-preview Specification

## Purpose

TBD - created by archiving change ui-workflow-polish. Update Purpose after archive.

## Requirements

### Requirement: Visible download destination
The system SHALL show, next to the download button, the folder where the selected songs will be saved and SHALL offer to open it.

#### Scenario: Downloading from a Beatport search
- **WHEN** the user selects songs from a Beatport search
- **THEN** the bar shows «Se guardan en <carpeta>» with a button to open it

### Requirement: Integrated selection bar
The selection bar with the count, «Analizar al terminar» and «Descargar» SHALL be part of the page without a separating panel, SHALL hide while scrolling down and SHALL reappear when scrolling up or reaching the end of the list.

#### Scenario: Scrolling a long playlist
- **WHEN** the user scrolls down the preview
- **THEN** the bar hides, and it shows again when scrolling up

### Requirement: Light sample playback
Playing, pausing or switching Beatport samples SHALL only update the affected rows and SHALL NOT produce interface tasks longer than 50 ms.

#### Scenario: Switching samples in a 238-song playlist
- **WHEN** the user plays six samples in a row
- **THEN** no long task above 50 ms is recorded
