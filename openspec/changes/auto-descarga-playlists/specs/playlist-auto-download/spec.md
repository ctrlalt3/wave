# Spec Delta

## Purpose

Descargar solas, en una carpeta por playlist, las canciones que el usuario añade a sus playlists de Spotify y SoundCloud.

## ADDED Requirements

### Requirement: Follow from the download flow
The server SHALL link a Spotify or SoundCloud playlist when its link is sent through the download flow with no folder or with the default folder «Descargas», creating a folder named after the playlist and downloading its songs into it. The response MUST include that folder name. Requests from the web page (they send `platform`) MUST NOT link anything.

#### Scenario: SoundCloud set pasted on the web page
- **WHEN** the user pastes the link of a SoundCloud set on the web page
- **THEN** it is downloaded once and its files can be fetched from the page, and nothing is linked

#### Scenario: Spotify playlist pasted on the iPhone
- **WHEN** the user pastes the link of the Spotify playlist «Viernes» and leaves «Descargas» as destination
- **THEN** the songs are downloaded into the folder `Viernes` and the playlist appears as linked

#### Scenario: SoundCloud set pasted on the iPhone
- **WHEN** the user pastes the link of a SoundCloud set and leaves «Descargas» as destination
- **THEN** the songs are downloaded into a folder named after the set and the set appears as linked

#### Scenario: Specific folder chosen
- **WHEN** the user pastes a playlist link and chooses `sesion/Viernes`
- **THEN** the songs are downloaded once into that folder and nothing is linked

#### Scenario: Single song
- **WHEN** the user pastes the link of a single song
- **THEN** it is downloaded as before and nothing is linked

#### Scenario: Same playlist twice
- **WHEN** the user pastes again the link of an already linked playlist
- **THEN** its existing folder is refreshed and no second folder is created

#### Scenario: Name already taken
- **WHEN** a folder with the playlist's name already holds other music
- **THEN** the server uses a new folder with a numeric suffix

### Requirement: Spotify playlists are refreshed
The server SHALL refresh every linked Spotify playlist with the same interval, pause, manual refresh, history, notices and retry rules as linked SoundCloud playlists, and SHALL download into its folder only the songs not downloaded before.

#### Scenario: New song added in Spotify
- **WHEN** a song is added to a linked Spotify playlist
- **THEN** at the next refresh only that song is downloaded into the playlist's folder and the apps announce 1 new song

#### Scenario: File deleted by the user
- **WHEN** the user deletes a downloaded song that is still in the Spotify playlist
- **THEN** later refreshes do not download it again

#### Scenario: Playlist unreadable
- **WHEN** Spotify cannot be read or the Beatport session of the server is not usable
- **THEN** the refresh is recorded as failed with the reason and retried with increasing delay

### Requirement: Missing songs are retried and reported
The server SHALL retry on each refresh the songs it could not download, and SHALL expose their title and reason with the linked playlist so the Mac app can show them.

#### Scenario: Song released later
- **WHEN** a song that was found nowhere becomes available
- **THEN** a later refresh downloads it and it leaves the missing list

### Requirement: Removals from Spotify keep files
The server SHALL NOT delete a file when its song leaves the Spotify playlist; it SHALL list it as «Ya no está en la fuente». It MUST NOT mark anything when the playlist was read only partially.

#### Scenario: Song removed in Spotify
- **WHEN** a downloaded song is removed from the playlist
- **THEN** the file stays and is listed as no longer in the source

#### Scenario: Only the first 100 songs readable
- **WHEN** no account is connected and the public page returns 100 songs
- **THEN** no file is marked as removed

### Requirement: Spotify linking requires a device
The server MUST require an enrolled device to link or manually refresh a Spotify playlist, and MUST accept only Spotify playlist links that pass the existing link validation.

#### Scenario: Request without token
- **WHEN** a request without a device token tries to link a Spotify playlist
- **THEN** the server answers 401 and saves nothing

### Requirement: Manual refresh from every client
The web page, the Mac app and the iOS app SHALL offer a button on each linked playlist that refreshes it at once. The iOS app SHALL list the linked playlists in Descargas with their refresh in progress, last refresh time, the server's error text and the songs not downloaded. When the server rejects the web page's request for lack of a device, the page SHALL ask for an enrollment code, enroll the browser and retry.

#### Scenario: Refresh from the iPhone
- **WHEN** the user taps «Actualizar ahora» on a linked playlist
- **THEN** the playlist shows as updating until the server records the refresh, and then shows its new date or error

#### Scenario: Already refreshing
- **WHEN** the server answers that the playlist is already being refreshed
- **THEN** the app waits for that refresh to finish without showing an error

#### Scenario: Spotify playlist from a browser without a device
- **WHEN** the user refreshes a Spotify playlist on the web page for the first time
- **THEN** the page asks for an enrollment code and, if it is valid, starts the refresh
