# ui-responsiveness Specification

## Purpose

Garantías de que la interfaz de Wave para Mac responde a clics, teclado y reproducción aunque haya bibliotecas grandes, tareas largas o red lenta.

## Requirements

### Requirement: Input stays responsive
The system SHALL respond to clicks, scrolling and keyboard input within 100 ms in normal use, and no single task on the interface thread SHALL exceed 200 ms with libraries of up to 20 000 songs.

#### Scenario: Play and pause in a large list
- **WHEN** «Todas las canciones» shows 20 000 songs and the user toggles play/pause
- **THEN** only the affected rows update and the toggle takes effect in under 100 ms

#### Scenario: Scrolling a large list
- **WHEN** the user scrolls a list of 20 000 songs
- **THEN** scrolling stays smooth and rows appear without blank gaps longer than one frame burst

### Requirement: Background work does not block the interface
The system SHALL run waveform computation, harmonic analysis, downloads and cloud transfers outside the interface thread, at reduced priority for CPU-heavy work.

#### Scenario: Analysis running while browsing
- **WHEN** a harmonic analysis of 200 songs is running
- **THEN** the user can browse libraries, play music and change sections without delays above 100 ms

#### Scenario: Opening the song view
- **WHEN** the user opens the song view of a 30 MB file
- **THEN** controls stay usable while the waveform is computed and the waveform appears when ready

### Requirement: Long operations are visible and cancellable
The system SHALL show every operation that lasts more than one second with its progress, SHALL allow cancelling it, and SHALL NOT disable unrelated controls while it runs.

#### Scenario: Cancelling a cloud upload
- **WHEN** the user cancels a running cloud upload
- **THEN** the upload stops within 3 seconds and the controls that it disabled become available again

### Requirement: Network calls are bounded
The system SHALL limit each server request to a maximum waiting time (25 s for library data, 60 s without progress for transfers) and SHALL NOT start a periodic request while the previous one is still pending.

#### Scenario: Server unreachable
- **WHEN** the Wave server does not answer
- **THEN** the app shows «Servidor no disponible» within 25 seconds and local music, analysis and downloads keep working
