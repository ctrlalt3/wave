# Spec Delta

## Purpose

Conseguir desde SoundCloud las canciones de Spotify que Beatport no puede dar, sin bajar canciones equivocadas.

## ADDED Requirements

### Requirement: Fallback to SoundCloud
When a Spotify song has no Beatport match, or Beatport fails to download its match, the server SHALL search it on SoundCloud and download an accepted result into the same folder. This SHALL apply to single downloads and to linked playlist refreshes. Beatport SHALL remain the first choice.

#### Scenario: Not on Beatport
- **WHEN** a song of the playlist is not on Beatport and SoundCloud has it
- **THEN** it is downloaded from SoundCloud and counted as a new song

#### Scenario: On Beatport
- **WHEN** a song has an accepted Beatport match that downloads
- **THEN** SoundCloud is not searched

### Requirement: Strict matching
The server MUST download a SoundCloud result only if artist and title match with high confidence, it is the same version, its full audio is available, and its duration differs by at most 5 seconds from Spotify's. If the Spotify duration is unknown, the server MUST NOT download from SoundCloud. When in doubt it SHALL skip the song.

#### Scenario: Unrequested remix
- **WHEN** Spotify has the original and SoundCloud only has a remix, edit, sped up, slowed, live, instrumental or cover version
- **THEN** nothing is downloaded

#### Scenario: Preview or DJ set
- **WHEN** the result is a 30 second preview or a much longer recording
- **THEN** it is rejected

#### Scenario: Same title, other artist
- **WHEN** the title matches but the artist does not
- **THEN** it is rejected

### Requirement: Fallback failure is reported
When neither source gives the song, the server SHALL report it with a reason naming both, and MUST continue with the remaining songs.

#### Scenario: Found nowhere
- **WHEN** a song is neither on Beatport nor on SoundCloud
- **THEN** it appears as «No está en Beatport ni en SoundCloud.» and the job continues

### Requirement: Last resort with YouTube
When SoundCloud does not give the song, the server SHALL search it on YouTube and download a result only if it passes the same strict matching. Without yt-dlp the behaviour SHALL be unchanged.

#### Scenario: Only YouTube has it
- **WHEN** a song is neither on Beatport nor on SoundCloud and YouTube has the same version
- **THEN** it is downloaded and counted as a new song

#### Scenario: Only another version
- **WHEN** YouTube only has a version with a different duration or an unrequested remix
- **THEN** nothing is downloaded and the job continues
