# Spec Delta

## Purpose

Ver desde Wave para Mac lo que hay en el iPhone: la biblioteca de Wave con sus carpetas y, solo para consulta, la biblioteca de la app Música.

## ADDED Requirements

### Requirement: Browsing the Wave library on the iPhone
The Mac app SHALL show the paired iPhone's Wave library as folders and songs with title, artist, format, size, duration, likes and free space on the iPhone, and SHALL allow searching and sorting it like the other libraries.

#### Scenario: Opening the iPhone section
- **WHEN** a paired iPhone is connected and the user opens the iPhone section
- **THEN** its folders and songs appear, with the iPhone's free space

### Requirement: Listening to iPhone songs from the Mac
The Mac app SHALL play a song stored in the iPhone's Wave library through Wave's player by streaming it over the local connection, without copying it to the Mac.

#### Scenario: Playing from the iPhone
- **WHEN** the user plays an iPhone song in the Mac app
- **THEN** it plays in Wave's player and no file is added to the Mac

### Requirement: Music app library is read-only
The Mac app SHALL show the songs, albums and playlists of the iPhone's Music app when the user has granted Wave access on the iPhone, SHALL mark them as «Solo consulta», and SHALL NOT offer to copy, sync or play them.

#### Scenario: Access not granted
- **WHEN** Wave on the iPhone has no access to the Music library
- **THEN** the Mac shows how to grant it on the iPhone and still shows the Wave library
