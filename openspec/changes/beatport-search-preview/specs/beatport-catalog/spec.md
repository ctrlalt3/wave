# Spec Delta

## Purpose

Buscar y explorar el catálogo de Beatport dentro de Wave, usando la cuenta de Beatport que el usuario ya tiene configurada para descargar.

## ADDED Requirements

### Requirement: Catalog search
The system SHALL let the user search Beatport from the Descargas section and SHALL show results grouped as songs, releases, charts and playlists, with artwork, artists, mix name, BPM, key, genre and release date when Beatport provides them.

#### Scenario: Searching for an artist
- **WHEN** the user types «BYORN» and presses Enter
- **THEN** results appear grouped by type within 3 seconds on a normal connection, and each song shows BPM and key

#### Scenario: No results
- **WHEN** a search returns no items
- **THEN** the system shows «Sin resultados» and keeps the query editable

### Requirement: Browsing a result
The system SHALL open a release, chart, playlist, artist or label from the results into the download preview without leaving Wave.

#### Scenario: Opening a chart
- **WHEN** the user clicks a chart in the results
- **THEN** the download preview lists all its songs

### Requirement: Audio samples
The system SHALL play Beatport's sample of a song inside Wave's player when the user presses play on a search or preview row, and SHALL NOT download the full song for this.

#### Scenario: Listening to a sample
- **WHEN** the user presses play on a song row
- **THEN** the sample plays in Wave's player and is labelled as «Muestra»

### Requirement: Account reuse and secrecy
The system SHALL authenticate with the session already stored by beatportdl, SHALL renew it when it expires, and SHALL NOT display, log or send the Beatport password or tokens anywhere other than Beatport's API.

#### Scenario: Expired session
- **WHEN** the stored access token has expired
- **THEN** the system renews it and the search succeeds without asking the user

#### Scenario: Session cannot be renewed
- **WHEN** renewal fails
- **THEN** the system shows that the Beatport session must be renewed in beatportdl, and link downloads keep working
