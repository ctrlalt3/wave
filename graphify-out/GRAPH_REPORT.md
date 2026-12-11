# Graph Report - 858ca1b5  (2026-12-11)

## Corpus Check
- 101 files · ~127,979 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 12 file(s) not represented in the graph (top: (none) 4, .plist 2, .entitlements 2)

## Summary
- 1825 nodes · 4194 edges · 95 communities (77 shown, 18 thin omitted)
- Extraction: 88% EXTRACTED · 12% INFERRED · 0% AMBIGUOUS · INFERRED: 514 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `cc11ead5`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- app.js
- WavePlayer
- hashlib
- ExpandedPlayer
- app-staging.py
- WidgetPlayback.swift
- ServerLibrary
- WaveDockActivityObserver
- SwiftUI
- package.json
- String
- re
- DiscoverTests.swift
- WaveHome
- WaveSection
- .testConcurrentViewsShareOneAnalysisAndLaterReuseMemory
- cloud-client.cjs
- WaveWidgetBrowserPage
- Tareas — 858ca1b5-mcp-completo-de-wave-con-sesion-de-agent
- build
- WaveWidgetBrowseCommand
- WavePlayer.swift
- SwiftUI
- register_cloud_api
- String
- Scroll a pantalla completa, explorador grande y atenuación · 0.12.0
- WaveArtwork
- LocalSong
- MCP completo de wave con sesión de agente independiente de la interfaz
- Handoff — 858ca1b5-mcp-completo-de-wave-con-sesion-de-agent
- WaveWidgetBrowserStorage
- WavePlaybackSeekBar
- WaveformCache
- ios-build.yml
- WaveAdaptiveLayout
- WaveDockLibraryView
- Wave para iPhone e iPad · 0.12.0 (build 27)
- Foundation
- WaveWidgetExplorerLayout
- cloud_api.py
- audio-response.test.cjs
- DesktopAPITest
- ServerFolderView
- .body
- ServerLibraryView
- WaveBrowseLibraryIntent
- WaveformView.swift
- 3. UI — pestaña SoundDrop (`index.html:2291`)
- PlaybackSong
- properties
- AuthModal
- json
- app.py
- cloud_api.py
- Wave para macOS · 1.5
- main.cjs
- script.js
- ProjectTests
- WaveWidgetSnapshot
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
- token-manager.js
- library.cjs
- View
- DeviceSong
- WaveWidgetBrowserService
- WaveAPI
- register_desktop_api
- ref_node_fs
- Wave — Playlists de Spotify + links de compartir
- library.test.cjs
- LikeEndpointTests
- smoke.cjs
- WidgetBrowserFixture
- XCTestCase
- run_scdl_playlist
- WaveTheme.swift
- LikeSavingProtocol

## God Nodes (most connected - your core abstractions)
1. `WavePlayer` - 64 edges
2. `WaveAPI` - 59 edges
3. `PlaybackSong` - 46 edges
4. `LibraryPreferences` - 46 edges
5. `WaveTrack` - 37 edges
6. `LocalSong` - 37 edges
7. `LocalLibrary` - 34 edges
8. `Wave para iPhone e iPad · 0.12.0 (build 27)` - 27 edges
9. `DiscoverFeed` - 26 edges
10. `WaveWidgetBrowserService` - 25 edges

## Surprising Connections (you probably didn't know these)
- `1. Normalizador de URLs (`providers.py`)` --references--> `_is_soundcloud_url()`  [INFERRED]
  specs/feature/spotify-and-share-links.md → app.py
- `6. Links de compartir` --references--> `_is_soundcloud_url()`  [INFERRED]
  specs/research/spotify-viability-findings.md → app.py
- `Contexto verificado en el codigo actual` --references--> `run_scdl_playlist()`  [INFERRED]
  specs/feature/sounddrop-playlist-sync.md → app.py
- `Análisis — Analista (2026-12-11)` --references--> `handle()`  [INFERRED]
  openspec/changes/858ca1b5-mcp-completo-de-wave-con-sesion-de-agent/handoff.md → desktop/main.cjs
- `Análisis — Analista (2026-12-11)` --references--> `send()`  [INFERRED]
  openspec/changes/858ca1b5-mcp-completo-de-wave-con-sesion-de-agent/handoff.md → desktop/main.cjs

## Import Cycles
- None detected.

## Communities (95 total, 18 thin omitted)

### Community 0 - "app.js"
Cohesion: 0.08
Nodes (71): action(), adoptLocal(), artworkCache, audio, changeHidden(), copyCommand(), copySelection(), countText() (+63 more)

### Community 1 - "WavePlayer"
Cohesion: 0.11
Nodes (8): WavePlayer, .current, .duration, .elapsed, .error, .playing, .repeatQueue, .shuffle

### Community 2 - "hashlib"
Cohesion: 0.14
Nodes (7): code_directories(), verify(), add(), configurations(), ident(), reference(), serialize()

### Community 3 - "ExpandedPlayer"
Cohesion: 0.13
Nodes (12): ExpandedPlayer, .artworkGesture, .backGesture, .body, .headerDismissGesture, .nextButton, .portraitPlayer, .previousButton (+4 more)

### Community 4 - "app-staging.py"
Cohesion: 0.06
Nodes (43): add_to_playlist(), create_playlist(), delete_playlist(), _dir_entries(), _extract_metadata(), folder_tracks(), get_artwork(), get_likes() (+35 more)

### Community 5 - "WidgetPlayback.swift"
Cohesion: 0.20
Nodes (5): WavePlaybackStorage, .file, .root, WaveSavedPlayback, WaveSavedPlaybackSong

### Community 6 - "ServerLibrary"
Cohesion: 0.29
Nodes (4): serverURL(), encodePath(), safePath(), ServerLibrary

### Community 7 - "WaveDockActivityObserver"
Cohesion: 0.14
Nodes (4): WaveDockActivityObserver, ActivityGesture, Coordinator, ProbeView

### Community 8 - "SwiftUI"
Cohesion: 0.16
Nodes (8): Combine, WaveLayoutKey, WaveGestureNavigation, SwiftUI, UIKit, UIKit.UIGestureRecognizerSubclass, UniformTypeIdentifiers, WidgetKit

### Community 9 - "package.json"
Cohesion: 0.08
Nodes (24): author, dependencies, music-metadata@^12.0.0, description, devDependencies, electron@43.7.7, electron-builder@26.15.3, main (+16 more)

### Community 10 - "String"
Cohesion: 0.16
Nodes (15): WaveWidgetBrowserItem, Kind, folder, song, WaveWidgetBrowserPage, .canGoBack, .title, WaveWidgetBrowserState (+7 more)

### Community 11 - "re"
Cohesion: 0.21
Nodes (9): _normalize_track_name(), 3. Busqueda y matching en SoundCloud (`providers.py`), check_connectivity(), check_match(), check_spotify(), main(), parse_spotify_url(), sc_client_id() (+1 more)

### Community 12 - "DiscoverTests.swift"
Cohesion: 0.24
Nodes (4): GestureNavigationTests, FolderSummaryTests, PlaybackResponsivenessTests, WaveformCacheTests

### Community 13 - "WaveHome"
Cohesion: 0.22
Nodes (4): WaveHome, .automaticDockActive, .body, .showsDock

### Community 14 - "WaveSection"
Cohesion: 0.12
Nodes (13): SidebarLabelStyle, WaveSidebar, .body, WaveHeartLabelStyle, WaveSection, .icon, .id, local (+5 more)

### Community 16 - "cloud-client.cjs"
Cohesion: 0.10
Nodes (16): CloudClient, crypto, fs, {openAsBlob}, path, {pipeline}, {Readable}, resolveTrack() (+8 more)

### Community 17 - "WaveWidgetBrowserPage"
Cohesion: 0.26
Nodes (6): WaveWidgetBrowserView, .accessoryBrowser, .body, .header, .pagination, .rows

### Community 18 - "Tareas — 858ca1b5-mcp-completo-de-wave-con-sesion-de-agent"
Cohesion: 0.29
Nodes (6): 1. Análisis, 2. Búsqueda, 3. Crítica del plan, 4. Código, 5. Revisión, Tareas — 858ca1b5-mcp-completo-de-wave-con-sesion-de-agent

### Community 19 - "build"
Cohesion: 0.11
Nodes (19): build, appId, artifactName, asar, directories, dmg, files, mac (+11 more)

### Community 20 - "WaveWidgetBrowseCommand"
Cohesion: 0.18
Nodes (12): WaveWidgetBrowseCommand, folder, home, local, nextPage, previousPage, refresh, server (+4 more)

### Community 21 - "WavePlayer.swift"
Cohesion: 0.29
Nodes (3): AVFoundation, WaveChargingMonitor, WavePlaybackProgress

### Community 22 - "SwiftUI"
Cohesion: 0.07
Nodes (23): AppIntents, WavePlaybackIntent, WaveWidgetPlaybackCommand, next, previous, toggle, WaveMusicConsoleView, .body (+15 more)

### Community 23 - "register_cloud_api"
Cohesion: 0.16
Nodes (17): register_cloud_api(), atomic(), begin(), blob(), commit(), current(), digest(), finish() (+9 more)

### Community 24 - "String"
Cohesion: 0.09
Nodes (14): DiscoverSection, DiscoverSession, FolderPlaylist, FolderPlaylistSource, local, server, LibraryPreferences, LibraryPreferencesState (+6 more)

### Community 25 - "Scroll a pantalla completa, explorador grande y atenuación · 0.12.0"
Cohesion: 0.67
Nodes (3): Límites del sistema y uso, Scroll a pantalla completa, explorador grande y atenuación · 0.12.0, Validación e instalación

### Community 26 - "WaveArtwork"
Cohesion: 0.15
Nodes (8): .body, ArtworkCache, WaveArtwork, .body, .image, .key, .mediaKey, .requestKey

### Community 27 - "LocalSong"
Cohesion: 0.08
Nodes (24): .song, .folders, LocalPlaylistRow, .body, .summary, LocalFolderBrowser, .body, .children (+16 more)

### Community 29 - "Handoff — 858ca1b5-mcp-completo-de-wave-con-sesion-de-agent"
Cohesion: 0.40
Nodes (4): Análisis — Analista (2026-12-11), Decisión — Analista (2026-12-11), Decisión — Analista (2026-12-11), Handoff — 858ca1b5-mcp-completo-de-wave-con-sesion-de-agent

### Community 30 - "WaveWidgetBrowserStorage"
Cohesion: 0.28
Nodes (3): WaveWidgetBrowserStorage, Failure, .errorDescription

### Community 31 - "WavePlaybackSeekBar"
Cohesion: 0.17
Nodes (9): .body, WavePlaybackSeekBar, .body, .duration, .position, WaveSeekPosition, .body, WaveTheme (+1 more)

### Community 32 - "WaveformCache"
Cohesion: 0.21
Nodes (3): WaveformCache, Work, WaveformTests

### Community 33 - "ios-build.yml"
Cohesion: 0.09
Nodes (22): runs-on, steps, timeout-minutes, jobs, ios, name, on, pull_request (+14 more)

### Community 34 - "WaveAdaptiveLayout"
Cohesion: 0.16
Nodes (9): EnvironmentValues, .waveLayout, WaveAdaptiveLayout, .compactHeader, .compactSidebar, .isLandscape, .sidebarWidth, .usesSidebar (+1 more)

### Community 35 - "WaveDockLibraryView"
Cohesion: 0.29
Nodes (7): WaveDockLibraryView, .backButton, .body, .closeButton, .folderTitle, .refreshButton, .sourcePicker

### Community 36 - "Wave para iPhone e iPad · 0.12.0 (build 27)"
Cohesion: 0.09
Nodes (22): Ajuste de navegación en 0.6.4, Bibliotecas y reproductor, Cambios en 0.4, Cambios en 0.5, Cambios en 0.6, Cambios en 0.6.3, Cambios en 0.7.2, Carátula y favoritos en los controles de iOS (0.7.6) (+14 more)

### Community 37 - "Foundation"
Cohesion: 0.33
Nodes (3): Foundation, Wave, XCTest

### Community 39 - "cloud_api.py"
Cohesion: 0.11
Nodes (4): _resolve_scdl_bin(), resolve_soundcloud_url(), run_scdl(), start_download()

### Community 40 - "audio-response.test.cjs"
Cohesion: 0.14
Nodes (11): audioResponse(), fs, path, {Readable}, {stat}, TYPES, assert, fs (+3 more)

### Community 42 - "ServerFolderView"
Cohesion: 0.13
Nodes (20): FolderRow, .body, PlaylistRow, TrackRow, TrackSort, artist, duration, manual (+12 more)

### Community 43 - ".body"
Cohesion: 0.23
Nodes (8): LiquidAccessoryModifier, LiquidPlayerAccessory, .body, PlayerBar, .body, PlayerProgressBar, .body, .compactTabs

### Community 44 - "ServerLibraryView"
Cohesion: 0.17
Nodes (8): PlaylistLibraryView, .visiblePlaylists, LocalLibraryView, .folders, ServerLibraryView, .total, WaveSettingsView, .body

### Community 46 - "WaveformView.swift"
Cohesion: 0.40
Nodes (4): AudioToolbox, CoreMedia, CryptoKit, WaveformAnalyzer

### Community 47 - "3. UI — pestaña SoundDrop (`index.html:2291`)"
Cohesion: 0.50
Nodes (4): 3. UI — pestaña SoundDrop (`index.html:2291`), A. "Nueva playlist", B. "En tu biblioteca", Migracion one-shot

### Community 52 - "PlaybackSong"
Cohesion: 0.14
Nodes (10): DiscoverFeed, .body, .close, .swipe, .body, WaveformSeekBar, .duration, .position (+2 more)

### Community 57 - "properties"
Cohesion: 0.14
Nodes (15): CFBundleURLName, CFBundleURLSchemes, path, properties, NSExtensionPointIdentifier, CFBundleDisplayName, CFBundleURLTypes, NSAppleMusicUsageDescription (+7 more)

### Community 61 - "json"
Cohesion: 0.20
Nodes (9): add_to_playlist(), create_playlist(), delete_playlist(), get_playlist(), list_playlists(), remove_from_playlist(), _safe_name(), update_playlist() (+1 more)

### Community 62 - "app.py"
Cohesion: 0.05
Nodes (42): delete_source(), _dir_entries(), download_folder_zip(), _extract_metadata(), folder_tracks(), get_artwork(), get_likes(), get_metadata() (+34 more)

### Community 65 - "cloud_api.py"
Cohesion: 0.14
Nodes (5): _sc_playlist_info(), GateTests, runtime_version(), require_verified_build(), source_digest()

### Community 67 - "Wave para macOS · 1.5"
Cohesion: 0.17
Nodes (12): Bandeja de copias y edición real de archivos, Bibliotecas, Cambios en 1.2, Cambios en 1.3, Cambios en 1.4, Cambios en 1.5, Configuración, Desarrollo y empaquetado (+4 more)

### Community 69 - "main.cjs"
Cohesion: 0.12
Nodes (22): addToTray(), {app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell, net, clipboard}, cloudClient(), config, configPath(), createWindow(), editing, fs (+14 more)

### Community 71 - "script.js"
Cohesion: 0.32
Nodes (11): currentFiles, delay(), downloadAll(), PLATFORMS, pollStatus(), resetUI(), selectPlatform(), showDone() (+3 more)

### Community 74 - "WaveWidgetSnapshot"
Cohesion: 0.11
Nodes (15): .root, WaveWidgetDestination, dock, local, player, playlists, server, .url (+7 more)

### Community 77 - "Coordinator"
Cohesion: 0.14
Nodes (5): WaveScrollChromeObserver, Coordinator, ProbeView, WaveScrollChromePolicy, ScrollAndIdleTests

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

### Community 146 - "library.cjs"
Cohesion: 0.14
Nodes (19): AUDIO, copyInto(), crypto, editState(), emptyState(), fs, inside(), path (+11 more)

### Community 147 - "View"
Cohesion: 0.14
Nodes (8): WaveDockIdlePolicy, View, WaveLibraryStyle, WavePageNavigation, LikeButton, WaveDockView, .body, WaveGlassPanel

### Community 156 - "DeviceSong"
Cohesion: 0.16
Nodes (19): DeviceCollection, DeviceMusicLibrary, .albums, .artists, DeviceMusicLibraryView, .body, DeviceSong, .album (+11 more)

### Community 162 - "WaveAPI"
Cohesion: 0.05
Nodes (32): Organization, ServerFolder, ServerSong, CloudLibrarySection, .body, CloudManifest, CloudOperation, CloudTrack (+24 more)

### Community 164 - "register_desktop_api"
Cohesion: 0.48
Nodes (7): register_desktop_api(), credentials(), library_state(), read_state(), spotify_status(), spotify_token(), valid_track()

### Community 169 - "ref_node_fs"
Cohesion: 0.12
Nodes (13): fs, path, {spawnSync}, entitlements, fs, path, root, {spawnSync} (+5 more)

### Community 180 - "Wave — Playlists de Spotify + links de compartir"
Cohesion: 0.06
Nodes (29): Background & Motivation, Implementation Steps, Objective, Plan de Rediseño y Nuevas Funcionalidades para Wave, Proposed Solution, Verification & Testing, 0. Hallazgos verificados en este servidor (2026-08-05), 1. Normalizador de URLs (`providers.py`) (+21 more)

### Community 217 - "library.test.cjs"
Cohesion: 0.14
Nodes (8): SpotifySearch, assert, fs, os, path, {test}, assert, {test}

### Community 222 - "smoke.cjs"
Cohesion: 0.20
Nodes (9): {app,BrowserWindow,dialog,net,Menu}, assert, delay(), fs, http, os, path, sync (+1 more)

### Community 236 - "XCTestCase"
Cohesion: 0.20
Nodes (6): DiscoverSwipe, next, none, previous, save, DiscoverTests

### Community 249 - "run_scdl_playlist"
Cohesion: 0.16
Nodes (17): _existing_playlist_folder(), _is_soundcloud_url(), run_scdl_playlist(), save_source(), _set_source(), start_playlist_download(), sync_playlist(), 2. Endpoints nuevos (+9 more)

### Community 259 - "WaveTheme.swift"
Cohesion: 0.10
Nodes (16): ImageIO, WaveApp, .body, WaveAccent, .color, green, orange, pink (+8 more)

## Knowledge Gaps
- **109 isolated node(s):** `.duration`, `.elapsed`, `.canGoBack`, `.name`, `.parent` (+104 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 610 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **18 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Work` connect `WaveformCache` to `cloud_api.py`?**
  _High betweenness centrality (0.167) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `WavePlayer` (e.g. with `.body()` and `.testProgressTicksDoNotInvalidateLibrariesObservingPlayer()`) actually correct?**
  _`WavePlayer` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `.duration`, `.elapsed`, `.canGoBack` to the rest of the system?**
  _109 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.07826384142173616 - nodes in this community are weakly interconnected._
- **Why does `WaveformSeekBar` connect `PlaybackSong` to `WaveformCache`, `WavePlayer`, `WaveformView.swift`, `View`, `WavePlayer.swift`, `WavePlaybackSeekBar`?**
  _High betweenness centrality (0.115) - this node is a cross-community bridge._
- **Are the 11 inferred relationships involving `WaveAPI` (e.g. with `.body` and `.destination()`) actually correct?**
  _`WaveAPI` has 11 INFERRED edges - model-reasoned connections that need verification._
- **Should `WavePlayer` be split into smaller, more focused modules?**
  _Cohesion score 0.10975609756097561 - nodes in this community are weakly interconnected._