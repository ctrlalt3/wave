# local-library Specification

## Purpose

Selección, lectura y estado de la carpeta de música local del Mac en Wave, de forma que el usuario siempre pueda cambiarla y entienda qué está pasando.

## Requirements

### Requirement: Choosing a folder is always available
The system SHALL open the macOS folder picker when the user activates «Elegir carpeta» or «Abrir carpeta de música», regardless of uploads, downloads, analysis, ordering or paste operations running elsewhere in the app.

#### Scenario: Cloud download in progress
- **WHEN** a cloud download is running and the user clicks «Elegir carpeta»
- **THEN** the folder picker opens immediately and the cloud download continues

#### Scenario: Previous folder scan still running
- **WHEN** a folder scan is running and the user chooses a different folder
- **THEN** the previous scan is cancelled and only the newly chosen folder is shown

### Requirement: Folder selection never fails silently
The system SHALL show a visible message whenever choosing or reading a folder does not succeed, stating the cause (permission denied, disconnected disk, empty folder or unreadable files) and an action to recover.

#### Scenario: macOS denies access
- **WHEN** the chosen folder cannot be read because of macOS privacy permissions
- **THEN** the library shows a message naming the folder and how to grant access, and keeps the previous library loaded

#### Scenario: Folder without audio
- **WHEN** the chosen folder contains no supported audio files
- **THEN** the library shows the folder as selected with zero songs and the supported formats

### Requirement: Scan progress is visible
The system SHALL show the number of songs found while a folder is being read and SHALL keep playback and navigation usable during the scan.

#### Scenario: Large folder
- **WHEN** the user selects a folder with 20 000 songs
- **THEN** a progress indicator updates at least once per second with the songs found so far and the current song keeps playing

### Requirement: No folder opens by default
The system SHALL NOT open any local folder automatically at startup unless the user has marked one with «Abrir al iniciar», SHALL show the recently opened folders so the user can pick one, and SHALL never use the whole disk or a system folder as a library.

#### Scenario: Startup without a marked folder
- **WHEN** the user opens Música de este Mac and no folder is marked «Abrir al iniciar»
- **THEN** no folder is read and the section offers «Elegir carpeta» and the list of recent folders

#### Scenario: Marked folder
- **WHEN** the user has marked ~/Music with «Abrir al iniciar»
- **THEN** ~/Music opens when the user enters Música de este Mac

#### Scenario: Whole disk chosen
- **WHEN** the chosen folder is the startup disk or a system folder
- **THEN** the system rejects it with a message and keeps the previous library

### Requirement: Folders load on demand
The system SHALL read only the opened folder's direct contents, SHALL read a subfolder when the user opens it, and SHALL read the whole tree only for «Todas las canciones», cloud upload or search across the library.

#### Scenario: Opening a library with many subfolders
- **WHEN** the user opens a folder with 40 subfolders
- **THEN** only the top level is read and each subfolder is read when opened

### Requirement: Space for the song list
The system SHALL let the user collapse the area above the song list (description, cloud controls and notes) so the list uses the maximum height, SHALL remember that choice, and every folder list SHALL scroll when it does not fit.

#### Scenario: Collapsing
- **WHEN** the user clicks «Contraer»
- **THEN** only the title, path, search and the list remain and the list grows to fill the window

#### Scenario: Many folders
- **WHEN** a folder has more subfolders than fit on screen
- **THEN** the folder list can be scrolled and the song list stays visible
