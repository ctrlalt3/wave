# Graph Report - 25800469  (2026-12-10)

## Corpus Check
- 105 files · ~132,730 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 12 file(s) not represented in the graph (top: (none) 4, .plist 2, .entitlements 2)

## Summary
- 1929 nodes · 4401 edges · 92 communities (72 shown, 20 thin omitted)
- Extraction: 88% EXTRACTED · 12% INFERRED · 0% AMBIGUOUS · INFERRED: 528 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `60784650`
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
- View
- package.json
- WaveAPI
- re
- .section
- String
- json
- .testConcurrentViewsShareOneAnalysisAndLaterReuseMemory
- cloud-client.cjs
- build
- Tareas — 25800469-deteccion-de-errores-y-buzon-de-sugerenc
- WaveWidgets.swift
- AstralReporter
- LibraryPreferencesStorage
- WaveWidgetPlaybackCommand
- register_cloud_api
- .liked
- Scroll a pantalla completa, explorador grande y atenuación · 0.12.0
- WaveArtwork
- LocalSong
- Detección de errores y buzón de sugerencias dentro de las apps (iOS y macOS)
- Handoff — 25800469-deteccion-de-errores-y-buzon-de-sugerenc
- WaveWidgetExplorerLayout
- WaveWidgetBrowserService
- WaveformCache
- ios-build.yml
- WaveHome
- WaveWidgetEntry
- Wave para iPhone e iPad · 0.12.0 (build 27)
- Foundation
- WaveFixtureProtocol
- WaveWidgetSnapshot
- player.js
- WavePlaybackSeekBar
- String
- SwiftUI
- .snapshot
- WaveWidgetBrowseCommand
- SwiftUI
- DesktopAPITest
- PlaybackSong
- WaveWidgetBrowserView
- WaveDockLibraryView
- properties
- AuthModal
- XCTestCase
- app.py
- cloud_api.py
- Wave para macOS · 1.5
- main.cjs
- script.js
- ProjectTests
- WaveAppearance
- Coordinator
- 🎵 Wave
- Coordinator
- UserMenu
- navigation.js
- base
- WaveWidgets
- project.yml
- Wave
- WaveTests
- WaveFixtureProtocol
- Wave
- keepalive.sh
- Selector de música en widgets y En reposo · 0.10.0
- Horizontal, widgets y En reposo · 0.9.0
- Espacio horizontal, navegación y biblioteca En reposo · 0.11.0
- Nube y conexión con Mac en 0.8.0
- preprocess.sh
- createReporter
- library.cjs
- View
- register_desktop_api
- astral.test.cjs
- Wave — Playlists de Spotify + links de compartir
- audio-response.test.cjs
- LikeEndpointTests
- smoke.cjs
- DiscoverSwipe
- run_scdl_playlist
- LikeSavingProtocol

## God Nodes (most connected - your core abstractions)
1. `WavePlayer` - 64 edges
2. `WaveAPI` - 59 edges
3. `AstralReporter` - 47 edges
4. `LibraryPreferences` - 46 edges
5. `PlaybackSong` - 46 edges
6. `LocalSong` - 37 edges
7. `WaveTrack` - 37 edges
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
- `1. Registro de fuentes (backend, base de todo)` --references--> `_load_sources()`  [INFERRED]
  specs/feature/sounddrop-playlist-sync.md → app.py
- `1. Registro de fuentes (backend, base de todo)` --references--> `_save_sources()`  [INFERRED]
  specs/feature/sounddrop-playlist-sync.md → app.py

## Import Cycles
- None detected.

## Communities (92 total, 20 thin omitted)

### Community 0 - "app.js"
Cohesion: 0.09
Nodes (66): action(), adoptLocal(), artworkCache, audio, changeHidden(), copyCommand(), copySelection(), countText() (+58 more)

### Community 1 - "WavePlayer"
Cohesion: 0.10
Nodes (9): .body, WavePlayer, .current, .duration, .elapsed, .error, .playing, .repeatQueue (+1 more)

### Community 2 - "generate-project.py"
Cohesion: 0.14
Nodes (7): code_directories(), verify(), add(), configurations(), ident(), reference(), serialize()

### Community 3 - "ExpandedPlayer"
Cohesion: 0.10
Nodes (20): LikeButton, ExpandedPlayer, .artworkGesture, .backGesture, .body, .headerDismissGesture, .nextButton, .portraitPlayer (+12 more)

### Community 4 - "app-staging.py"
Cohesion: 0.05
Nodes (44): _party_cleanup(), add_to_playlist(), create_playlist(), delete_playlist(), _dir_entries(), _extract_metadata(), folder_tracks(), get_artwork() (+36 more)

### Community 5 - "WidgetPlayback.swift"
Cohesion: 0.21
Nodes (5): WavePlaybackStorage, .file, .root, WaveSavedPlayback, WaveSavedPlaybackSong

### Community 6 - "ServerLibrary"
Cohesion: 0.15
Nodes (7): serverURL(), encodePath(), safePath(), ServerLibrary, SpotifySearch, assert, {test}

### Community 7 - "cloud-integration.cjs"
Cohesion: 0.17
Nodes (8): electron@43.7.7, {contextBridge,ipcRenderer}, {app,net}, assert, fs, os, path, electron

### Community 9 - "package.json"
Cohesion: 0.10
Nodes (20): author, dependencies, music-metadata@^12.0.0, description, devDependencies, electron-builder@26.15.3, main, name (+12 more)

### Community 10 - "WaveAPI"
Cohesion: 0.05
Nodes (31): CloudLibrarySection, .body, CloudManifest, CloudOperation, CloudTrack, DiscoverSection, DiscoverSession, SpotifyCatalog (+23 more)

### Community 11 - "re"
Cohesion: 0.21
Nodes (9): _normalize_track_name(), 3. Busqueda y matching en SoundCloud (`providers.py`), check_connectivity(), check_match(), check_spotify(), main(), parse_spotify_url(), sc_client_id() (+1 more)

### Community 13 - "String"
Cohesion: 0.20
Nodes (4): WaveBrowseLibraryIntent, WaveChooseSongIntent, Organization, ServerSong

### Community 14 - "json"
Cohesion: 0.17
Nodes (10): add_to_playlist(), create_playlist(), delete_playlist(), get_playlist(), list_playlists(), remove_from_playlist(), _safe_name(), _sc_playlist_info() (+2 more)

### Community 16 - "cloud-client.cjs"
Cohesion: 0.10
Nodes (15): CloudClient, crypto, fs, {openAsBlob}, path, {pipeline}, {Readable}, assert (+7 more)

### Community 17 - "build"
Cohesion: 0.11
Nodes (19): build, appId, artifactName, asar, directories, dmg, files, mac (+11 more)

### Community 18 - "Tareas — 25800469-deteccion-de-errores-y-buzon-de-sugerenc"
Cohesion: 0.29
Nodes (6): 1. Análisis, 2. Búsqueda, 3. Crítica del plan, 4. Código, 5. Revisión, Tareas — 25800469-deteccion-de-errores-y-buzon-de-sugerenc

### Community 19 - "WaveWidgets.swift"
Cohesion: 0.26
Nodes (10): WaveFolderExplorerWidget, .body, WaveLibraryWidget, .body, WaveMusicConsoleWidget, .body, WaveNowPlayingWidget, .body (+2 more)

### Community 20 - "AstralReporter"
Cohesion: 0.06
Nodes (19): AstralError, disabled, empty, .errorDescription, full, keychain, AstralReporter, .canSend (+11 more)

### Community 21 - "LibraryPreferencesStorage"
Cohesion: 0.13
Nodes (9): FolderPlaylist, FolderPlaylistSource, local, server, LibraryPreferences, LibraryPreferencesState, .visiblePlaylists, LibraryPreferencesStorage (+1 more)

### Community 22 - "WaveWidgetPlaybackCommand"
Cohesion: 0.16
Nodes (8): AppIntents, WavePlaybackIntent, WaveWidgetPlaybackCommand, next, previous, toggle, WaveNowPlayingWidgetView, .body

### Community 23 - "register_cloud_api"
Cohesion: 0.16
Nodes (17): register_cloud_api(), atomic(), begin(), blob(), commit(), current(), digest(), finish() (+9 more)

### Community 25 - "Scroll a pantalla completa, explorador grande y atenuación · 0.12.0"
Cohesion: 0.67
Nodes (3): Límites del sistema y uso, Scroll a pantalla completa, explorador grande y atenuación · 0.12.0, Validación e instalación

### Community 26 - "WaveArtwork"
Cohesion: 0.15
Nodes (8): .body, ArtworkCache, WaveArtwork, .body, .image, .key, .mediaKey, .requestKey

### Community 27 - "LocalSong"
Cohesion: 0.08
Nodes (23): .folders, LocalPlaylistRow, .body, .summary, LocalFolderBrowser, .body, .children, .count (+15 more)

### Community 29 - "Handoff — 25800469-deteccion-de-errores-y-buzon-de-sugerenc"
Cohesion: 0.14
Nodes (13): Análisis — Analista (2026-12-10), Análisis — Analista (2026-12-10), Análisis — Analista (2026-12-10), Análisis — Analista (2026-12-10), Búsqueda — Buscador (2026-12-10), Crítica — Crítico de eficiencia (2026-12-10), Crítica — Crítico de eficiencia (2026-12-10), Crítica — Crítico de eficiencia (2026-12-10) (+5 more)

### Community 32 - "WaveformCache"
Cohesion: 0.19
Nodes (4): WaveformAnalyzer, WaveformCache, Work, WaveformTests

### Community 33 - "ios-build.yml"
Cohesion: 0.09
Nodes (22): runs-on, steps, timeout-minutes, jobs, ios, name, on, pull_request (+14 more)

### Community 34 - "WaveHome"
Cohesion: 0.05
Nodes (27): EnvironmentValues, .waveLayout, SidebarLabelStyle, WaveAdaptiveLayout, .compactHeader, .compactSidebar, .isLandscape, .sidebarWidth (+19 more)

### Community 36 - "Wave para iPhone e iPad · 0.12.0 (build 27)"
Cohesion: 0.09
Nodes (22): Ajuste de navegación en 0.6.4, Bibliotecas y reproductor, Cambios en 0.4, Cambios en 0.5, Cambios en 0.6, Cambios en 0.6.3, Cambios en 0.7.2, Carátula y favoritos en los controles de iOS (0.7.6) (+14 more)

### Community 37 - "Foundation"
Cohesion: 0.31
Nodes (3): Foundation, Wave, XCTest

### Community 39 - "WaveWidgetSnapshot"
Cohesion: 0.11
Nodes (15): .root, WaveWidgetDestination, dock, local, player, playlists, server, .url (+7 more)

### Community 40 - "player.js"
Cohesion: 0.39
Nodes (6): drawWaveform(), loadWaveform(), renderSong(), seekTo(), timeLabel(), updateProgress()

### Community 41 - "WavePlaybackSeekBar"
Cohesion: 0.16
Nodes (9): .body, WavePlaybackSeekBar, .body, .duration, .position, WaveSeekPosition, .body, WavePlaybackProgress (+1 more)

### Community 43 - "String"
Cohesion: 0.15
Nodes (16): WaveWidgetBrowserItem, Kind, folder, song, WaveWidgetBrowserPage, .canGoBack, .title, ServerFolder (+8 more)

### Community 44 - "SwiftUI"
Cohesion: 0.24
Nodes (5): WaveMusicConsoleView, .body, .playerPane, SwiftUI, WidgetKit

### Community 45 - ".snapshot"
Cohesion: 0.27
Nodes (3): WaveWidgetBrowserStorage, Failure, .errorDescription

### Community 48 - "WaveWidgetBrowseCommand"
Cohesion: 0.18
Nodes (12): WaveWidgetBrowseCommand, folder, home, local, nextPage, previousPage, refresh, server (+4 more)

### Community 50 - "SwiftUI"
Cohesion: 0.17
Nodes (10): AudioToolbox, AVFoundation, Combine, CoreMedia, CryptoKit, ImageIO, WaveGestureNavigation, MediaPlayer (+2 more)

### Community 52 - "PlaybackSong"
Cohesion: 0.13
Nodes (11): DiscoverFeed, .body, .close, .song, .swipe, .body, WaveformSeekBar, .duration (+3 more)

### Community 54 - "WaveWidgetBrowserView"
Cohesion: 0.26
Nodes (6): WaveWidgetBrowserView, .accessoryBrowser, .body, .header, .pagination, .rows

### Community 56 - "WaveDockLibraryView"
Cohesion: 0.29
Nodes (7): WaveDockLibraryView, .backButton, .body, .closeButton, .folderTitle, .refreshButton, .sourcePicker

### Community 57 - "properties"
Cohesion: 0.14
Nodes (15): CFBundleURLName, CFBundleURLSchemes, path, properties, NSExtensionPointIdentifier, CFBundleDisplayName, CFBundleURLTypes, NSAppleMusicUsageDescription (+7 more)

### Community 61 - "XCTestCase"
Cohesion: 0.22
Nodes (5): AstralReporterTests, FolderSummaryTests, PlaybackResponsivenessTests, PlaybackSeekBarTests, WaveformCacheTests

### Community 62 - "app.py"
Cohesion: 0.05
Nodes (43): delete_source(), _dir_entries(), download_folder_zip(), _existing_playlist_folder(), _extract_metadata(), folder_tracks(), get_artwork(), get_likes() (+35 more)

### Community 65 - "cloud_api.py"
Cohesion: 0.08
Nodes (5): _resolve_scdl_bin(), GateTests, runtime_version(), require_verified_build(), source_digest()

### Community 67 - "Wave para macOS · 1.5"
Cohesion: 0.17
Nodes (12): Bandeja de copias y edición real de archivos, Bibliotecas, Cambios en 1.2, Cambios en 1.3, Cambios en 1.4, Cambios en 1.5, Configuración, Desarrollo y empaquetado (+4 more)

### Community 69 - "main.cjs"
Cohesion: 0.11
Nodes (23): addToTray(), {app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell, net, clipboard, safeStorage}, astral, astralOn(), cloudClient(), config, configPath(), createWindow() (+15 more)

### Community 71 - "script.js"
Cohesion: 0.32
Nodes (11): currentFiles, delay(), downloadAll(), PLATFORMS, pollStatus(), resetUI(), selectPlatform(), showDone() (+3 more)

### Community 74 - "WaveAppearance"
Cohesion: 0.11
Nodes (14): WaveApp, .body, WaveAccent, .color, green, orange, pink, purple (+6 more)

### Community 77 - "Coordinator"
Cohesion: 0.06
Nodes (11): WaveDockActivityObserver, ActivityGesture, Coordinator, ProbeView, WaveDockIdlePolicy, WaveScrollChromeObserver, Coordinator, ProbeView (+3 more)

### Community 78 - "🎵 Wave"
Cohesion: 0.18
Nodes (8): App de iOS, App de macOS, Descarga desde SoundCloud, Estructura del repo, Instalación — Backend / Web, Producción (opcional), Versionado de iOS, 🎵 Wave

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

### Community 156 - "View"
Cohesion: 0.05
Nodes (51): DeviceCollection, DeviceMusicLibrary, .albums, .artists, DeviceMusicLibraryView, .body, DeviceSong, .album (+43 more)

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
- **119 isolated node(s):** `AppIntents`, `toggle`, `previous`, `next`, `local` (+114 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 651 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **20 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Work` connect `WaveformCache` to `cloud_api.py`?**
  _High betweenness centrality (0.180) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `WavePlayer` (e.g. with `.body()` and `.testProgressTicksDoNotInvalidateLibrariesObservingPlayer()`) actually correct?**
  _`WavePlayer` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `AppIntents`, `toggle`, `previous` to the rest of the system?**
  _119 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.08732394366197183 - nodes in this community are weakly interconnected._
- **Why does `WaveformSeekBar` connect `PlaybackSong` to `WaveformCache`, `WavePlayer`, `WavePlaybackSeekBar`, `SwiftUI`, `View`?**
  _High betweenness centrality (0.128) - this node is a cross-community bridge._
- **Are the 11 inferred relationships involving `WaveAPI` (e.g. with `.body` and `.destination()`) actually correct?**
  _`WaveAPI` has 11 INFERRED edges - model-reasoned connections that need verification._
- **Should `WavePlayer` be split into smaller, more focused modules?**
  _Cohesion score 0.09620721554116558 - nodes in this community are weakly interconnected._