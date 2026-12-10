# Graph Report - 25800469  (2026-12-11)

## Corpus Check
- 105 files · ~134,069 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 12 file(s) not represented in the graph (top: (none) 4, .plist 2, .entitlements 2)

## Summary
- 1937 nodes · 4416 edges · 93 communities (75 shown, 18 thin omitted)
- Extraction: 88% EXTRACTED · 12% INFERRED · 0% AMBIGUOUS · INFERRED: 533 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `7db27db7`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- app.js
- WavePlayer
- generate-project.py
- ExpandedPlayer
- app-staging.py
- WidgetPlayback.swift
- ServerLibrary
- cloud-integration.cjs
- .record
- package.json
- WaveAPI
- re
- .flush
- WaveSection
- json
- .testConcurrentViewsShareOneAnalysisAndLaterReuseMemory
- cloud-client.cjs
- build
- Tareas — 25800469-deteccion-de-errores-y-buzon-de-sugerenc
- WaveAccent
- AstralReporter
- String
- WaveSongMenu
- register_cloud_api
- DeviceSong
- Scroll a pantalla completa, explorador grande y atenuación · 0.12.0
- WaveArtwork
- Detección de errores y buzón de sugerencias dentro de las apps (iOS y macOS)
- Handoff — 25800469-deteccion-de-errores-y-buzon-de-sugerenc
- validate-xcode.py
- WaveWidgetBrowserService
- WaveformCache
- ios-build.yml
- WaveAdaptiveLayout
- PlaybackSong
- Wave para iPhone e iPad · 0.12.0 (build 27)
- Foundation
- WaveArtwork
- WaveWidgetSnapshot
- player.js
- WavePlaybackSeekBar
- on
- WaveChargingMonitor
- SwiftUI
- LikeSavingProtocol
- _party_cleanup
- AstralError
- .section
- DesktopAPITest
- properties
- .body
- WaveDockView
- AuthModal
- AstralReporterTests
- app.py
- WaveHome
- Wave para macOS · 1.5
- WaveSection
- main.cjs
- script.js
- ProjectTests
- WaveAppearance
- Coordinator
- 🎵 Wave
- WaveWidgetPlaybackCommand
- Coordinator
- UserMenu
- navigation.js
- base
- WaveWidgets
- project.yml
- Wave
- WaveTests
- LikeSavingProtocol
- Wave
- keepalive.sh
- Selector de música en widgets y En reposo · 0.10.0
- Horizontal, widgets y En reposo · 0.9.0
- Espacio horizontal, navegación y biblioteca En reposo · 0.11.0
- Nube y conexión con Mac en 0.8.0
- preprocess.sh
- createReporter
- library.cjs
- register_desktop_api
- astral.test.cjs
- Wave — Playlists de Spotify + links de compartir
- audio-response.test.cjs
- LikeEndpointTests
- smoke.cjs
- DiscoverSwipe
- run_scdl_playlist

## God Nodes (most connected - your core abstractions)
1. `WavePlayer` - 64 edges
2. `WaveAPI` - 59 edges
3. `AstralReporter` - 47 edges
4. `LibraryPreferences` - 46 edges
5. `PlaybackSong` - 46 edges
6. `WaveTrack` - 37 edges
7. `LocalSong` - 37 edges
8. `LocalLibrary` - 34 edges
9. `Wave para iPhone e iPad · 0.12.0 (build 27)` - 27 edges
10. `DiscoverFeed` - 26 edges

## Surprising Connections (you probably didn't know these)
- `1. Normalizador de URLs (`providers.py`)` --references--> `_is_soundcloud_url()`  [INFERRED]
  specs/feature/spotify-and-share-links.md → app.py
- `6. Links de compartir` --references--> `_is_soundcloud_url()`  [INFERRED]
  specs/research/spotify-viability-findings.md → app.py
- `Contexto verificado en el codigo actual` --references--> `run_scdl_playlist()`  [INFERRED]
  specs/feature/sounddrop-playlist-sync.md → app.py
- `3. Busqueda y matching en SoundCloud (`providers.py`)` --references--> `_normalize_track_name()`  [INFERRED]
  specs/feature/spotify-and-share-links.md → app.py
- `Cambios en los existentes` --references--> `_is_soundcloud_url()`  [INFERRED]
  specs/feature/spotify-and-share-links.md → app.py

## Import Cycles
- None detected.

## Communities (93 total, 18 thin omitted)

### Community 0 - "app.js"
Cohesion: 0.09
Nodes (66): action(), adoptLocal(), artworkCache, audio, changeHidden(), copyCommand(), copySelection(), countText() (+58 more)

### Community 1 - "WavePlayer"
Cohesion: 0.10
Nodes (11): .artworkGesture, .nextButton, .previousButton, WavePlayer, .current, .duration, .elapsed, .error (+3 more)

### Community 2 - "generate-project.py"
Cohesion: 0.14
Nodes (7): code_directories(), verify(), add(), configurations(), ident(), reference(), serialize()

### Community 3 - "ExpandedPlayer"
Cohesion: 0.21
Nodes (7): ExpandedPlayer, .backGesture, .body, .headerDismissGesture, .repeatButton, .shuffleButton, .transport

### Community 4 - "app-staging.py"
Cohesion: 0.06
Nodes (43): add_to_playlist(), create_playlist(), delete_playlist(), _dir_entries(), _extract_metadata(), folder_tracks(), get_artwork(), get_likes() (+35 more)

### Community 5 - "WidgetPlayback.swift"
Cohesion: 0.19
Nodes (5): WavePlaybackStorage, .file, .root, WaveSavedPlayback, WaveSavedPlaybackSong

### Community 6 - "ServerLibrary"
Cohesion: 0.15
Nodes (7): serverURL(), encodePath(), safePath(), ServerLibrary, SpotifySearch, assert, {test}

### Community 7 - "cloud-integration.cjs"
Cohesion: 0.17
Nodes (8): electron@43.7.7, {contextBridge,ipcRenderer}, {app,net}, assert, fs, os, path, electron

### Community 8 - ".record"
Cohesion: 0.21
Nodes (3): Report, .body, Revisión — Revisor 1 (2026-12-11)

### Community 9 - "package.json"
Cohesion: 0.10
Nodes (20): author, dependencies, music-metadata@^12.0.0, description, devDependencies, electron-builder@26.15.3, main, name (+12 more)

### Community 10 - "WaveAPI"
Cohesion: 0.05
Nodes (29): Organization, ServerFolder, ServerSong, CloudManifest, CloudOperation, CloudTrack, SpotifyCatalog, SpotifyPage (+21 more)

### Community 11 - "re"
Cohesion: 0.21
Nodes (9): _normalize_track_name(), 3. Busqueda y matching en SoundCloud (`providers.py`), check_connectivity(), check_match(), check_spotify(), main(), parse_spotify_url(), sc_client_id() (+1 more)

### Community 13 - "WaveSection"
Cohesion: 0.22
Nodes (9): WaveSection, .icon, .id, local, playlists, server, settings, spotify (+1 more)

### Community 14 - "json"
Cohesion: 0.20
Nodes (9): add_to_playlist(), create_playlist(), delete_playlist(), get_playlist(), list_playlists(), remove_from_playlist(), _safe_name(), update_playlist() (+1 more)

### Community 16 - "cloud-client.cjs"
Cohesion: 0.10
Nodes (15): CloudClient, crypto, fs, {openAsBlob}, path, {pipeline}, {Readable}, assert (+7 more)

### Community 17 - "build"
Cohesion: 0.11
Nodes (19): build, appId, artifactName, asar, directories, dmg, files, mac (+11 more)

### Community 18 - "Tareas — 25800469-deteccion-de-errores-y-buzon-de-sugerenc"
Cohesion: 0.29
Nodes (6): 1. Análisis, 2. Búsqueda, 3. Crítica del plan, 4. Código, 5. Revisión, Tareas — 25800469-deteccion-de-errores-y-buzon-de-sugerenc

### Community 19 - "WaveAccent"
Cohesion: 0.25
Nodes (7): WaveAccent, .color, green, orange, pink, purple, system

### Community 20 - "AstralReporter"
Cohesion: 0.12
Nodes (9): AstralReporter, .canSend, .directory, .enabled, .hasToken, .isSimulator, .maxQueue, .token (+1 more)

### Community 21 - "String"
Cohesion: 0.06
Nodes (28): Kind, folder, song, WaveWidgetListing, DiscoverFeed, .body, .close, .song (+20 more)

### Community 22 - "WaveSongMenu"
Cohesion: 0.39
Nodes (3): WaveGlassPanel, WaveServerSongMenu, WaveSongMenu

### Community 23 - "register_cloud_api"
Cohesion: 0.16
Nodes (17): register_cloud_api(), atomic(), begin(), blob(), commit(), current(), digest(), finish() (+9 more)

### Community 24 - "DeviceSong"
Cohesion: 0.15
Nodes (17): DeviceCollection, DeviceMusicLibrary, .albums, .artists, DeviceMusicLibraryView, .body, DeviceSong, .album (+9 more)

### Community 25 - "Scroll a pantalla completa, explorador grande y atenuación · 0.12.0"
Cohesion: 0.67
Nodes (3): Límites del sistema y uso, Scroll a pantalla completa, explorador grande y atenuación · 0.12.0, Validación e instalación

### Community 26 - "WaveArtwork"
Cohesion: 0.26
Nodes (3): ArtworkCache, .body, .image

### Community 29 - "Handoff — 25800469-deteccion-de-errores-y-buzon-de-sugerenc"
Cohesion: 0.11
Nodes (18): Análisis — Analista (2026-12-10), Análisis — Analista (2026-12-10), Análisis — Analista (2026-12-10), Análisis — Analista (2026-12-10), Búsqueda — Buscador (2026-12-10), Crítica — Crítico de eficiencia (2026-12-10), Crítica — Crítico de eficiencia (2026-12-10), Crítica — Crítico de eficiencia (2026-12-10) (+10 more)

### Community 30 - "validate-xcode.py"
Cohesion: 0.07
Nodes (9): _resolve_scdl_bin(), _sc_playlist_info(), name, permissions, contents, GateTests, runtime_version(), require_verified_build() (+1 more)

### Community 31 - "WaveWidgetBrowserService"
Cohesion: 0.05
Nodes (43): WaveWidgetBrowseCommand, folder, home, local, nextPage, previousPage, refresh, server (+35 more)

### Community 32 - "WaveformCache"
Cohesion: 0.15
Nodes (7): AudioToolbox, CoreMedia, CryptoKit, WaveformAnalyzer, WaveformCache, Work, WaveformTests

### Community 33 - "ios-build.yml"
Cohesion: 0.15
Nodes (13): runs-on, steps, timeout-minutes, jobs, ios, if, name, run (+5 more)

### Community 34 - "WaveAdaptiveLayout"
Cohesion: 0.16
Nodes (9): EnvironmentValues, .waveLayout, WaveAdaptiveLayout, .compactHeader, .compactSidebar, .isLandscape, .sidebarWidth, .usesSidebar (+1 more)

### Community 35 - "PlaybackSong"
Cohesion: 0.07
Nodes (22): CloudLibrarySection, .body, .folders, .body, .summary, LocalFolderBrowser, .body, .children (+14 more)

### Community 36 - "Wave para iPhone e iPad · 0.12.0 (build 27)"
Cohesion: 0.09
Nodes (22): Ajuste de navegación en 0.6.4, Bibliotecas y reproductor, Cambios en 0.4, Cambios en 0.5, Cambios en 0.6, Cambios en 0.6.3, Cambios en 0.7.2, Carátula y favoritos en los controles de iOS (0.7.6) (+14 more)

### Community 37 - "Foundation"
Cohesion: 0.29
Nodes (3): Foundation, Wave, XCTest

### Community 38 - "WaveArtwork"
Cohesion: 0.11
Nodes (15): .body, LiquidAccessoryModifier, LiquidPlayerAccessory, .body, PlayerBar, .body, PlayerProgressBar, .body (+7 more)

### Community 39 - "WaveWidgetSnapshot"
Cohesion: 0.11
Nodes (15): .root, WaveWidgetDestination, dock, local, player, playlists, server, .url (+7 more)

### Community 40 - "player.js"
Cohesion: 0.39
Nodes (6): drawWaveform(), loadWaveform(), renderSong(), seekTo(), timeLabel(), updateProgress()

### Community 41 - "WavePlaybackSeekBar"
Cohesion: 0.26
Nodes (6): WavePlaybackSeekBar, .body, .duration, .position, WaveSeekPosition, PlaybackSeekBarTests

### Community 42 - "on"
Cohesion: 0.33
Nodes (6): on, pull_request, push, workflow_dispatch, paths, paths

### Community 44 - "SwiftUI"
Cohesion: 0.10
Nodes (15): AVFoundation, Combine, ImageIO, PlaylistLibraryView, .visiblePlaylists, LocalLibraryView, .folders, WaveSettingsView (+7 more)

### Community 47 - "AstralError"
Cohesion: 0.22
Nodes (8): AstralError, disabled, empty, .errorDescription, full, keychain, AstralSuggestionView, Security

### Community 57 - "properties"
Cohesion: 0.14
Nodes (15): CFBundleURLName, CFBundleURLSchemes, path, properties, NSExtensionPointIdentifier, CFBundleDisplayName, CFBundleURLTypes, NSAppleMusicUsageDescription (+7 more)

### Community 58 - ".body"
Cohesion: 0.08
Nodes (33): .body, FolderRow, .body, LocalPlaylistRow, PlaylistRow, .body, TrackRow, TrackSort (+25 more)

### Community 59 - "WaveDockView"
Cohesion: 0.22
Nodes (5): WaveDockIdlePolicy, View, LikeButton, WaveDockView, .body

### Community 61 - "AstralReporterTests"
Cohesion: 0.25
Nodes (4): AstralReporterTests, DiscoverFavoritesTests, FolderSummaryTests, PlaybackResponsivenessTests

### Community 62 - "app.py"
Cohesion: 0.05
Nodes (43): delete_source(), _dir_entries(), download_folder_zip(), _existing_playlist_folder(), _extract_metadata(), folder_tracks(), get_artwork(), get_likes() (+35 more)

### Community 63 - "WaveHome"
Cohesion: 0.22
Nodes (3): WaveHome, .automaticDockActive, .showsDock

### Community 67 - "Wave para macOS · 1.5"
Cohesion: 0.17
Nodes (12): Bandeja de copias y edición real de archivos, Bibliotecas, Cambios en 1.2, Cambios en 1.3, Cambios en 1.4, Cambios en 1.5, Configuración, Desarrollo y empaquetado (+4 more)

### Community 68 - "WaveSection"
Cohesion: 0.25
Nodes (4): SidebarLabelStyle, WaveLayoutKey, WaveSidebar, .body

### Community 69 - "main.cjs"
Cohesion: 0.11
Nodes (23): addToTray(), {app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell, net, clipboard, safeStorage}, astral, astralOn(), cloudClient(), config, configPath(), createWindow() (+15 more)

### Community 71 - "script.js"
Cohesion: 0.32
Nodes (11): currentFiles, delay(), downloadAll(), PLATFORMS, pollStatus(), resetUI(), selectPlatform(), showDone() (+3 more)

### Community 74 - "WaveAppearance"
Cohesion: 0.18
Nodes (7): WaveApp, .body, WaveAppearance, dark, light, .scheme, system

### Community 77 - "Coordinator"
Cohesion: 0.07
Nodes (9): WaveDockActivityObserver, ActivityGesture, Coordinator, ProbeView, WaveScrollChromeObserver, Coordinator, ProbeView, WaveScrollChromePolicy (+1 more)

### Community 78 - "🎵 Wave"
Cohesion: 0.18
Nodes (8): App de iOS, App de macOS, Descarga desde SoundCloud, Estructura del repo, Instalación — Backend / Web, Producción (opcional), Versionado de iOS, 🎵 Wave

### Community 79 - "WaveWidgetPlaybackCommand"
Cohesion: 0.06
Nodes (25): AppIntents, WaveBrowseLibraryIntent, WaveChooseSongIntent, WavePlaybackIntent, WaveWidgetPlaybackCommand, next, previous, toggle (+17 more)

### Community 85 - "Coordinator"
Cohesion: 0.12
Nodes (3): WaveTabReselectionObserver, Coordinator, Probe

### Community 90 - "navigation.js"
Cohesion: 0.40
Nodes (8): beginNavigation(), moveNavigation(), navigationHistory, navigationSnapshot(), recordNavigation(), routeKey(), showGestureFeedback(), updateNavigationButtons()

### Community 93 - "base"
Cohesion: 0.20
Nodes (10): APPLICATION_EXTENSION_API_ONLY, CURRENT_PROJECT_VERSION, GENERATE_INFOPLIST_FILE, MARKETING_VERSION, PRODUCT_BUNDLE_IDENTIFIER, SKIP_INSTALL, SWIFT_ACTIVE_COMPILATION_CONDITIONS, SWIFT_VERSION (+2 more)

### Community 94 - "WaveWidgets"
Cohesion: 0.22
Nodes (10): path, properties, com.apple.security.application-groups, WaveWidgets, entitlements, entitlements, platform, settings (+2 more)

### Community 98 - "project.yml"
Cohesion: 0.25
Nodes (7): iOS, name, options, bundleIdPrefix, deploymentTarget, settings, targets

### Community 107 - "Wave"
Cohesion: 0.29
Nodes (7): embed, Wave, dependencies, platform, settings, sources, type

### Community 108 - "WaveTests"
Cohesion: 0.29
Nodes (7): target, WaveTests, dependencies, platform, settings, sources, type

### Community 115 - "Wave"
Cohesion: 0.33
Nodes (6): targets, schemes, Wave, targets, build, test

### Community 119 - "keepalive.sh"
Cohesion: 0.70
Nodes (3): check_running(), keepalive.sh script, start_server()

### Community 122 - "Selector de música en widgets y En reposo · 0.10.0"
Cohesion: 0.50
Nodes (4): Preparar y usar, Qué widget elegir, Selector de música en widgets y En reposo · 0.10.0, Validación de esta entrega

### Community 125 - "Horizontal, widgets y En reposo · 0.9.0"
Cohesion: 0.67
Nodes (3): Comprobaciones y pruebas en dispositivo, Horizontal, widgets y En reposo · 0.9.0, Instalar y conectar los widgets

### Community 130 - "createReporter"
Cohesion: 0.26
Nodes (15): at(), createReporter(), ack(), enqueue(), flush(), getToken(), purge(), record() (+7 more)

### Community 146 - "library.cjs"
Cohesion: 0.11
Nodes (25): AUDIO, copyInto(), crypto, editState(), emptyState(), fs, inside(), path (+17 more)

### Community 164 - "register_desktop_api"
Cohesion: 0.48
Nodes (7): register_desktop_api(), credentials(), library_state(), read_state(), spotify_status(), spotify_token(), valid_track()

### Community 169 - "astral.test.cjs"
Cohesion: 0.10
Nodes (19): crypto, fingerprint(), nodeFs, path, version, fs, path, {spawnSync} (+11 more)

### Community 180 - "Wave — Playlists de Spotify + links de compartir"
Cohesion: 0.06
Nodes (29): Background & Motivation, Implementation Steps, Objective, Plan de Rediseño y Nuevas Funcionalidades para Wave, Proposed Solution, Verification & Testing, 0. Hallazgos verificados en este servidor (2026-08-05), 1. Normalizador de URLs (`providers.py`) (+21 more)

### Community 217 - "audio-response.test.cjs"
Cohesion: 0.14
Nodes (11): audioResponse(), fs, path, {Readable}, {stat}, TYPES, assert, fs (+3 more)

### Community 222 - "smoke.cjs"
Cohesion: 0.20
Nodes (9): {app,BrowserWindow,dialog,net,Menu}, assert, delay(), fs, http, os, path, sync (+1 more)

### Community 236 - "DiscoverSwipe"
Cohesion: 0.22
Nodes (6): DiscoverSwipe, next, none, previous, save, DiscoverTests

### Community 249 - "run_scdl_playlist"
Cohesion: 0.12
Nodes (22): _is_soundcloud_url(), _load_sources(), run_scdl_playlist(), _save_sources(), _set_source(), start_playlist_download(), sync_playlist(), 1. Registro de fuentes (backend, base de todo) (+14 more)

## Knowledge Gaps
- **119 isolated node(s):** `.duration`, `.elapsed`, `.errorDescription`, `.id`, `.id` (+114 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 656 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **18 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Work` connect `WaveformCache` to `validate-xcode.py`?**
  _High betweenness centrality (0.174) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `WavePlayer` (e.g. with `.body()` and `.testProgressTicksDoNotInvalidateLibrariesObservingPlayer()`) actually correct?**
  _`WavePlayer` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `.duration`, `.elapsed`, `.errorDescription` to the rest of the system?**
  _119 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.08732394366197183 - nodes in this community are weakly interconnected._
- **Why does `View` connect `WaveDockView` to `WavePlayer`, `PlaybackSong`, `WaveSection`, `ExpandedPlayer`, `WaveArtwork`, `WavePlaybackSeekBar`, `WaveAPI`, `SwiftUI`, `AstralError`, `WaveWidgetPlaybackCommand`, `String`, `WaveSongMenu`, `DeviceSong`, `.body`, `WaveWidgetBrowserService`, `WaveHome`?**
  _High betweenness centrality (0.120) - this node is a cross-community bridge._
- **Are the 11 inferred relationships involving `WaveAPI` (e.g. with `.body` and `.destination()`) actually correct?**
  _`WaveAPI` has 11 INFERRED edges - model-reasoned connections that need verification._
- **Should `WavePlayer` be split into smaller, more focused modules?**
  _Cohesion score 0.1039136302294197 - nodes in this community are weakly interconnected._