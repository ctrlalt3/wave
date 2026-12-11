import SwiftUI
import WidgetKit
import UniformTypeIdentifiers
import UIKit

final class WaveAppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
        BlobDownloader.launchCompletions[identifier] = completionHandler
    }
}

@main
@MainActor
struct WaveApp: App {
    @UIApplicationDelegateAdaptor(WaveAppDelegate.self) private var appDelegate
    @AppStorage("wave.appearance") private var appearance = WaveAppearance.system.rawValue
    @AppStorage(WaveAccent.key) private var accent = WaveAccent.wave.rawValue
    @StateObject private var player = WavePlayer.shared
    @StateObject private var local = LocalLibrary()
    @StateObject private var device = DeviceMusicLibrary()
    @StateObject private var preferences = LibraryPreferences()
    @StateObject private var sync = SyncCoordinator.standard()
    @StateObject private var history = PlaybackHistory()
    init() {
        // Wave never depends on the server unless the user explicitly
        // reconnects this session — the switch always starts disconnected.
        WaveConnectivity.connected = false
        AstralReporter.installCrashCapture()
        WaveTheme.applyNavigationTypography()
        Task { await WaveWidgetBootstrap.refresh() }
    }
    var body: some Scene {
        WindowGroup {
            WaveHome().environmentObject(sync).environmentObject(player).environmentObject(player.progress).environmentObject(local).environmentObject(device).environmentObject(preferences).environmentObject(history)
                .tint((WaveAccent(rawValue: accent) ?? .wave).color)
                .accentColor((WaveAccent(rawValue: accent) ?? .wave).color)
                .preferredColorScheme((WaveAppearance(rawValue: appearance) ?? .system).scheme)
                .foregroundStyle(WaveTheme.ink)
                .overlay { WaveSplash() }
        }
    }
}

enum WaveSection: String, CaseIterable, Identifiable {
    case local, server, playlists, session, downloads
    var id: String { rawValue }
    var title: String {
        switch self { case .server: return "Servidor"; case .local: return UIDevice.current.userInterfaceIdiom == .pad ? "Mi iPad" : "Mi iPhone"; case .playlists: return "Playlists"; case .session: return "Sesión"; case .downloads: return "Descargas" }
    }
    var icon: String {
        switch self { case .server: return "icloud"; case .local: return "music.note"; case .playlists: return "music.note.list"; case .session: return "folder"; case .downloads: return "arrow.down.circle" }
    }
}

struct WaveHome: View {
    @AppStorage(WaveServer.key) private var synchronizationServer = ""
    @AppStorage("wave.connected") private var connected = false
    @Environment(\.scenePhase) private var phase
    @EnvironmentObject private var sync: SyncCoordinator
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var section: WaveSection = .local
    @State private var expanded = false
    @State private var showsSettings = false
    @StateObject private var charging = WaveChargingMonitor()
    @AppStorage("wave.dock.automatic") private var automaticDock = true
    @State private var dockDismissed = false
    @State private var manualDock = false
    @State private var widgetCatalogTask: Task<Void, Never>?
    @AppStorage("wave.cloud.syncMode") private var cloudSyncMode = "manual"
    @AppStorage("wave.cloud.uploadSelection") private var cloudUploadSelection = "[]"
    @State private var cloudSyncTask: Task<Void, Never>?
    @State private var layout = WaveAdaptiveLayout.portrait
    @EnvironmentObject private var local: LocalLibrary
    @EnvironmentObject private var preferences: LibraryPreferences
    @EnvironmentObject private var player: WavePlayer
    @EnvironmentObject private var history: PlaybackHistory
    private var automaticDockActive: Bool { automaticDock && charging.isCharging && charging.isDeviceLandscape && layout.isLandscape }
    private var showsDock: Bool { manualDock || (automaticDockActive && !dockDismissed) }
    var body: some View {
        GeometryReader { geometry in
            let measured = WaveAdaptiveLayout(size: geometry.size, safeLeading: geometry.safeAreaInsets.leading, safeTrailing: geometry.safeAreaInsets.trailing)
            HStack(spacing: 0) {
                if measured.sidebarOnTrailingEdge {
                    compactTabs.frame(maxWidth: .infinity, maxHeight: .infinity).background(WaveTheme.background)
                    sidebar(measured)
                } else {
                    sidebar(measured)
                    compactTabs.frame(maxWidth: .infinity, maxHeight: .infinity).background(WaveTheme.background)
                }
            }
            .frame(width: geometry.size.width, height: geometry.size.height, alignment: .topLeading)
            .background(WaveTheme.background)
            .accessibilityHidden(showsDock)
            .environment(\.waveLayout, measured)
            .fullScreenCover(isPresented: Binding(get: { showsDock }, set: { presented in
                if !presented { manualDock = false; dockDismissed = true }
            })) {
                WaveDockView(protectedInsets: geometry.safeAreaInsets) { manualDock = false; dockDismissed = true }
                    .ignoresSafeArea(.container)
                    .statusBarHidden(true)
                    .environment(\.waveLayout, measured)
            }
            .onChange(of: measured, initial: true) { _, value in layout = value }
        }
        .background(WaveTheme.background.ignoresSafeArea())
        .sheet(isPresented: $showsSettings) {
            NavigationStack {
                WaveSettingsView()
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Listo") { showsSettings = false } } }
            }.environment(\.waveLayout, layout)
        }
        .onChange(of: showsDock) { _, shown in if shown { showsSettings = false } }
        .onChange(of: player.current?.id) { _, _ in
            if let song = player.current { Task { await history.record(song) } }
        }
        .task {
            player.connectFavorites(preferences)
            preferences.attach(sync)
            sync.start()
            await preferences.load()
            await local.load()
            await history.load()
            if local.ready { await preferences.prepareLocalPlaylists(local.songs, replacements: local.duplicateReplacements) }
            if WavePlaybackStorage.read() != nil { await player.restoreWidgetQueue() }
            player.publishWidgetLibrary(localCount: local.songs.count, favoritesCount: preferences.state.favorites.count, playlistsCount: preferences.state.visiblePlaylists.count)
            publishWidgetCatalog()
        }
        .task(id: synchronizationServer) {
            while !Task.isCancelled {
                await synchronizeFavorites()
                do { try await Task.sleep(for: .seconds(15)) } catch { return }
            }
        }
        .task(id: cloudSyncMode) {
            guard cloudSyncMode == "automatic" else { return }
            while !Task.isCancelled {
                scheduleAutomaticCloudSync()
                do { try await Task.sleep(for: .seconds(60)) } catch { return }
            }
        }
        .onChange(of: phase) { _, value in
            if value == .active { Task { await AstralReporter.shared.flush(); await AstralRelaySender.configured?.flush(AstralReporter.shared) }; sync.foreground(); Task { await synchronizeFavorites() }; player.publishWidgetSnapshot(force: true); scheduleAutomaticCloudSync() }
        }
        .onChange(of: automaticDockActive) { _, active in if !active { dockDismissed = false } }
        .onChange(of: layout.isLandscape) { _, landscape in if !landscape { manualDock = false } }
        .onReceive(local.$songs) { songs in
            player.publishWidgetLibrary(localCount: songs.count, favoritesCount: preferences.state.favorites.count, playlistsCount: preferences.state.visiblePlaylists.count)
            publishWidgetCatalog()
            scheduleAutomaticCloudSync()
        }
        .onReceive(local.$customFolders) { _ in publishWidgetCatalog() }
        .onReceive(preferences.$state) { state in player.publishWidgetLibrary(localCount: local.songs.count, favoritesCount: state.favorites.count, playlistsCount: state.visiblePlaylists.count) }
        .onChange(of: synchronizationServer) { _, _ in publishWidgetCatalog(); sync.foreground() }
        .onChange(of: cloudSyncMode) { _, _ in scheduleAutomaticCloudSync() }
        .onChange(of: cloudUploadSelection) { _, _ in scheduleAutomaticCloudSync() }
        .onChange(of: connected) { _, value in if value { sync.foreground(); Task { await synchronizeFavorites() }; scheduleAutomaticCloudSync() } }
        .onChange(of: local.ready) { _, _ in publishWidgetCatalog() }
        .onOpenURL { url in handleWidgetURL(url) }
        #if WAVE_AGENT
        .onChange(of: phase, initial: true) { _, value in if value == .active { AgentServer.shared.start() } }
        .onChange(of: section, initial: true) { _, value in AgentNavigation.shared.section = value }
        .onChange(of: expanded, initial: true) { _, value in AgentNavigation.shared.expanded = value }
        .onChange(of: showsDock, initial: true) { _, value in AgentNavigation.shared.showsDock = value }
        .onReceive(AgentNavigation.shared.select) { select($0) }
        #endif
        .alert("No se pudo guardar el cambio", isPresented: Binding(get: { preferences.error != nil }, set: { if !$0 { preferences.error = nil } })) {
            Button("Aceptar") { preferences.error = nil }
        } message: { Text(preferences.error ?? "") }
    }
    private func publishWidgetCatalog() {
        #if WAVE_AGENT
        return
        #endif
        guard local.ready else { return }
        let songs = local.songs.filter { !$0.hidden }.map { song in
            WaveWidgetBrowserItem(id: song.id, title: song.name, subtitle: song.artist, kind: .song, playbackID: local.playable(song).id, folderPath: song.folder)
        }
        let folders = Array(Set(LocalSong.playlistFolders(for: local.songs)).union(local.customFolders)).sorted()
        let server = synchronizationServer
        widgetCatalogTask?.cancel()
        widgetCatalogTask = Task {
            do {
                try await WaveWidgetBrowserService.shared.configureServer(server)
                try await WaveWidgetBrowserService.shared.publishLocal(songs, folders: folders)
                WidgetCenter.shared.reloadAllTimelines()
            } catch is CancellationError { }
            catch { local.notice = "No se pudo actualizar la biblioteca del widget: " + error.localizedDescription }
        }
    }
    private func scheduleAutomaticCloudSync() {
        guard connected, cloudSyncMode == "automatic", phase == .active, local.ready, preferences.ready, cloudSyncTask == nil else { return }
        cloudSyncTask = Task { @MainActor in
            defer { cloudSyncTask = nil }
            do { try await synchronizeSelectedCloud() }
            catch { local.notice = "No se pudo sincronizar la selección: " + error.localizedDescription }
        }
    }
    @MainActor private func synchronizeSelectedCloud() async throws {
        let uploadIDs = Set((try? JSONDecoder().decode([String].self, from: Data(cloudUploadSelection.utf8))) ?? [])
        // Las descargas nunca son automáticas: solo con los botones de Ajustes > Nube.
        guard !uploadIDs.isEmpty else { return }
        let api = try WaveAPI(server: synchronizationServer)
        try await local.publishCloud(api, preferences: preferences, selectedIDs: uploadIDs)
    }
    private func sidebar(_ layout: WaveAdaptiveLayout) -> some View {
        WaveSidebar(section: $section, expanded: $expanded, layout: layout, openSettings: { showsSettings = true }) { manualDock = true }
            .frame(width: layout.sidebarWidth).clipped()
            .accessibilityHidden(!layout.usesSidebar)
    }
    private func handleWidgetURL(_ url: URL) {
        guard let destination = WaveWidgetDestination(url: url) else { return }
        showsSettings = false
        switch destination {
        case .player: Task { await player.restoreWidgetQueue(); expanded = true }
        case .playlists: select(.playlists)
        case .local: select(.local)
        case .server: select(.server)
        case .dock: manualDock = true
        }
    }
    @ViewBuilder private var compactTabs: some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            tabs(nativeAccessory: true)
                .tabBarMinimizeBehavior(.onScrollDown)
                .modifier(LiquidAccessoryModifier(expanded: $expanded, enabled: !layout.usesSidebar))
        } else { tabs(nativeAccessory: false) }
        #else
        tabs(nativeAccessory: false)
        #endif
    }
    private func tabs(nativeAccessory: Bool) -> some View {
        TabView(selection: Binding(get: { section }, set: { select($0) })) {
            ForEach(WaveSection.allCases) { item in
                playerPage(item, nativeAccessory: nativeAccessory)
                    .tabItem { Label(item.title, systemImage: item.icon) }
                    .tag(item)
            }
        }.frame(maxWidth: .infinity, maxHeight: .infinity).background(WaveTheme.background)
            .background(WaveTabReselectionObserver { expanded = false })
    }

    private func synchronizeFavorites() async {
        guard connected, let api = try? WaveAPI(server: synchronizationServer), preferences.ready else { return }
        await preferences.synchronizeServer(api)
    }

    private func select(_ item: WaveSection) {
        expanded = false
        section = item
    }

    // The player belongs to the tab's content area, so the native tab bar
    // keeps its own safe area and remains outside both player presentations.
    private func playerPage(_ item: WaveSection, nativeAccessory: Bool = false) -> some View {
        ZStack {
            content(item)
                .allowsHitTesting(!(expanded && section == item))
                .accessibilityHidden(expanded && section == item)
            if expanded && section == item {
                ExpandedPlayer(onClose: { expanded = false })
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if !expanded && (!nativeAccessory || layout.usesSidebar) { PlayerBar(expanded: $expanded) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity).background(WaveTheme.background)
        .toolbar(layout.usesSidebar ? .hidden : .visible, for: .tabBar)
    }

    @ViewBuilder private func content(_ item: WaveSection) -> some View {
        NavigationStack {
            Group {
                switch item {
                case .server: ServerLibraryView()
                case .local: LocalLibraryView()
                case .playlists: PlaylistLibraryView()
                case .session: SessionFolderView()
                case .downloads: DownloadsView()
                }
            }.toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showsSettings = true } label: { Image(systemName: "gearshape") }.accessibilityLabel("Ajustes")
                }
            }
        }
        // El título es de sistema y no admite padding: se baja la pila entera.
        .padding(.top, 24).background(WaveTheme.background)
    }
}

struct ServerLibraryView: View {
    @EnvironmentObject private var preferences: LibraryPreferences
    @AppStorage(WaveServer.key) private var server = ""
    @AppStorage("wave.connected") private var connected = false
    @State private var folders: [WaveFolder] = []
    @State private var api: WaveAPI?
    @State private var loading = false
    @State private var error: String?
    @State private var search = ""
    @State private var discoverSession: DiscoverSession?
    var body: some View {
        List {
            if !connected {
                WaveMessage(title: "Estás sin conexión.", detail: "Conéctate para ver la biblioteca del servidor.").listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
                Button("Conectar") { connected = true }
            }
            if loading { ProgressView("Conectando con Wave…").listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets) }
            if let error {
                Text(error).foregroundStyle(WaveTheme.danger).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
                Button("Volver a conectar") { Task { await load() } }
            }
            if connected && !loading && error == nil && folders.isEmpty {
                WaveMessage(title: "Tu colección, en su sitio.", detail: "Las carpetas del servidor aparecerán aquí.").listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
            }
            if let api {
                DiscoverSection(presentedSession: $discoverSession, api: api, serverFolders: folders).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
                NavigationLink {
                    ServerFolderView(folder: WaveFolder(name: "Todas las canciones", count: total), api: api, allTracks: true)
                } label: { FolderRow(name: "Todas las canciones", count: total) }.listRowBackground(WaveTheme.selected).listRowInsets(WaveTheme.cardInsets)
                Section {
                    ForEach(folders.filter { search.isEmpty || $0.name.localizedCaseInsensitiveContains(search) }) { folder in
                        HStack(spacing: 8) {
                            NavigationLink { ServerFolderView(folder: folder, api: api) } label: {
                                PlaylistRow(name: folder.name, count: folder.count, remoteCover: api.artworkURL(folder.coverUrl))
                            }.buttonStyle(.plain).frame(maxWidth: .infinity, alignment: .leading)
                            DiscoverFolderButton(folder: folder.name, presentedSession: $discoverSession, api: api)
                        }.modifier(SessionAddMenu(addition: .serverFolder(folder.name, api)))
                            .listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
                            .swipeActions {
                                if let playlist = preferences.state.playlists.first(where: { $0.source == .server && $0.folder == folder.name && $0.server == api.base.absoluteString }) {
                                    Button("Quitar de Playlists", role: .destructive) { Task { await preferences.remove(playlist) } }.disabled(preferences.saving)
                                }
                            }
                    }
                }
            }
        }.waveLibraryStyle()
            .wavePage(title: "Servidor Wave", search: $search, prompt: "Buscar carpetas", root: true)
            .refreshable { if connected { await load() } }.task(id: server) { if connected { await load() } }
            .onChange(of: connected) { _, value in if value { Task { await load() } } else { folders = []; api = nil; error = nil } }
            .fullScreenCover(item: $discoverSession) { DiscoverFeed(session: $0) }
    }
    private var total: Int { folders.reduce(0) { $0 + $1.count } }
    @MainActor private func load() async {
        guard connected else { return }
        let requestedServer = server
        loading = true; error = nil; folders = []; api = nil
        defer { if requestedServer == server { loading = false } }
        do {
            let connection = try WaveAPI(server: requestedServer)
            let result = try await connection.folders()
            try Task.checkCancellation()
            guard requestedServer == server else { return }
            api = connection; folders = result
        } catch is CancellationError { }
        catch { if requestedServer == server { self.error = error.localizedDescription } }
    }
}

struct ServerFolderView: View {
    let folder: WaveFolder
    let api: WaveAPI
    var allTracks = false
    var favoritesOnly = false
    @EnvironmentObject private var preferences: LibraryPreferences
    @EnvironmentObject private var local: LocalLibrary
    @State private var tracks: [WaveTrack] = []
    @State private var loading = false
    @State private var error: String?
    @State private var search = ""
    @State private var sort: TrackSort = .manual
    @State private var advanced = false
    @State private var hidden = Set<String>()
    @State private var saving = false
    @State private var downloading = false
    @State private var downloadNotice: String?
    @EnvironmentObject private var player: WavePlayer
    private var visible: [WaveTrack] { sort.sorted(tracks.filter { (advanced || !hidden.contains($0.id)) && (!favoritesOnly || preferences.liked(api.base.absoluteString + $0.id)) && (search.isEmpty || ($0.name + " " + $0.artist).localizedCaseInsensitiveContains(search)) }) }
    var body: some View {
        let visible = self.visible
        return List {
            TrackTools(sort: $sort, advanced: $advanced).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
            if let first = visible.first(where: { !hidden.contains($0.id) }) {
                Button { player.play(first, queue: visible.filter { !hidden.contains($0.id) }, api: api) } label: {
                    Label("Reproducir playlist", systemImage: "play.fill")
                }.listRowBackground(WaveTheme.selected).listRowInsets(WaveTheme.cardInsets)
            }
            if !allTracks {
                Button { Task { await downloadPlaylist() } } label: {
                    Label(downloading ? "Descargando…" : "Descargar playlist completa", systemImage: "arrow.down.circle")
                }.disabled(downloading || !WaveConnectivity.connected).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
                if let downloadNotice { Text(downloadNotice).font(.caption).foregroundStyle(WaveTheme.secondary).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets) }
            }
            if loading { ProgressView("Cargando canciones…").listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets) }
            if let error { Text(error).foregroundStyle(WaveTheme.danger).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets) }
            if !loading && error == nil && visible.isEmpty { WaveMessage(title: "No hay canciones visibles.", detail: "Prueba otra búsqueda o carpeta.").listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets) }
            Section(header: Text("\(visible.count) canciones").listRowInsets(WaveTheme.flushInsets)) {
                ForEach(visible) { track in
                    HStack(spacing: 0) {
                        Button { player.play(track, queue: visible.filter { !hidden.contains($0.id) || $0.id == track.id }, api: api) } label: {
                            TrackRow(track: track, active: player.current?.id == api.base.absoluteString + track.id, advanced: advanced, remoteCover: api.artworkURL(for: track))
                                .opacity(hidden.contains(track.id) ? 0.5 : 1)
                        }.buttonStyle(.plain)
                        if let song = try? PlaybackSong.server(track, api: api) { LikeButton(song: song) }
                    }.modifier(WaveServerSongMenu(track: track, tracks: visible, api: api))
                        .listRowInsets(WaveTheme.flushInsets).listRowBackground(player.current?.id == api.base.absoluteString + track.id ? WaveTheme.selected : WaveTheme.surface)
                        .swipeActions {
                            Button(hidden.contains(track.id) ? "Mostrar" : "Ocultar") { Task { await setHidden(track) } }.tint(WaveTheme.accent).disabled(saving)
                        }.moveDisabled(sort != .manual || !search.isEmpty || saving || favoritesOnly)
                }
                .onMove { offsets, destination in
                    var reordered = visible
                    reordered.move(fromOffsets: offsets, toOffset: destination)
                    let visibleIDs = Set(reordered.map(\.id))
                    let paths = reordered.map(\.id) + tracks.filter { !visibleIDs.contains($0.id) }.map(\.id)
                    Task { await saveOrder(paths) }
                }
            }
        }.waveLibraryStyle()
            .wavePage(title: folder.name, search: $search, prompt: "Canción o artista")
            .task { await load(); await preferences.load(); await preferences.synchronizeServer(api) }
            .refreshable { await load(); await preferences.synchronizeServer(api) }
            .toolbar {
                if !allTracks {
                    Button { Task { await preferences.addFolder(folder.name, source: .server, server: api.base.absoluteString) } } label: { Image(systemName: "text.badge.plus") }
                        .accessibilityLabel("Añadir carpeta como playlist").disabled(!preferences.ready || preferences.saving)
                }
                EditButton().disabled(sort != .manual || !search.isEmpty || saving || favoritesOnly)
            }
    }
    @MainActor private func load() async {
        loading = true; error = nil
        defer { loading = false }
        do {
            let contents: ServerContents
            if allTracks { contents = try await api.allContents() }
            else { contents = try await api.contents(folder: folder.name) }
            tracks = contents.tracks
            hidden = Set(contents.state.hidden)
        }
        catch is CancellationError { }
        catch { self.error = error.localizedDescription }
    }
    @MainActor private func downloadPlaylist() async {
        guard !downloading else { return }
        downloading = true; downloadNotice = nil
        defer { downloading = false }
        do {
            try await local.downloadCloud(api, folder: folder.name)
            downloadNotice = "Playlist descargada para uso sin conexión."
        }
        catch { downloadNotice = error.localizedDescription }
    }
    @MainActor private func setHidden(_ track: WaveTrack) async {
        guard !saving else { return }
        saving = true
        defer { saving = false }
        do { hidden = Set(try await api.setHidden(track.id, hidden: !hidden.contains(track.id)).hidden) }
        catch { self.error = error.localizedDescription }
    }
    @MainActor private func saveOrder(_ paths: [String]) async {
        guard !saving else { return }
        saving = true
        defer { saving = false }
        do {
            _ = try await api.saveOrder(scope: allTracks ? "*" : folder.name, paths: paths)
            let byID = Dictionary(tracks.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            tracks = paths.compactMap { byID[$0] }
        } catch { self.error = error.localizedDescription }
    }
}

struct LocalLibraryView: View {
    @EnvironmentObject private var preferences: LibraryPreferences
    @EnvironmentObject private var local: LocalLibrary
    @EnvironmentObject private var device: DeviceMusicLibrary
    @State private var importer = false
    @State private var importingFolder = false
    @AppStorage("wave.local.addExpanded") private var addExpanded = true
    @State private var search = ""
    @State private var descending = false
    @State private var likedOnly = false
    @State private var discoverSession: DiscoverSession?
    private var folders: [String] {
        Array(Set(LocalSong.childFolders(in: nil, songs: local.songs)).union(local.customFolders.filter { !$0.contains("/") }))
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }
    private var hiddenFolders: [String] {
        preferences.state.hiddenLocalFolderPaths.filter { path in
            local.songs.contains { $0.folder == path || $0.folder.hasPrefix(path + "/") }
        }.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }
    private var visibleFolders: [String] {
        folders.filter { folder in
            !preferences.state.isLocalFolderHidden(folder) &&
            (search.isEmpty || folder.localizedCaseInsensitiveContains(search)) &&
            (!likedOnly || local.songs(in: folder, recursive: true).contains { local.liked($0, in: preferences) })
        }.sorted { descending ? $0.localizedStandardCompare($1) == .orderedDescending : $0.localizedStandardCompare($1) == .orderedAscending }
    }
    var body: some View {
        List {
            DisclosureGroup(isExpanded: $addExpanded) {
                Text("Tus archivos, guardados para escucharlos sin conexión.").font(.subheadline).foregroundStyle(WaveTheme.secondary)
                Button { importingFolder = false; importer = true } label: { Label("Importar canciones", systemImage: "plus") }.disabled(local.importing || !local.ready)
                Button { importingFolder = true; importer = true } label: { Label("Añadir carpeta", systemImage: "folder.badge.plus") }.disabled(local.importing || !local.ready || !preferences.ready || preferences.saving)
                Text("Las carpetas de dentro se añaden como playlists.").font(.caption).foregroundStyle(WaveTheme.secondary)
            } label: { Text("Añadir").font(WaveTheme.headingFont) }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            if local.importing { ProgressView("Importando música…").listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets) }
            if let notice = local.notice { Text(notice).font(.caption).foregroundStyle(WaveTheme.secondary).textSelection(.enabled).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets) }
            DiscoverSection(presentedSession: $discoverSession).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
            NavigationLink { LocalTracksView() } label: { FolderRow(name: "Todas las canciones", count: local.songs.filter { !$0.hidden }.count) }.listRowBackground(WaveTheme.selected).listRowInsets(WaveTheme.cardInsets)
            if !hiddenFolders.isEmpty {
                Section {
                    ForEach(hiddenFolders, id: \.self) { folder in
                        Button {
                            Task { await preferences.addFolder(folder, source: .local) }
                        } label: {
                            Label("Mostrar \(folder)", systemImage: "eye")
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }.disabled(preferences.saving)
                    }
                } header: { WaveSectionHeader(title: "Carpetas ocultas") }
            }
            Section {
                HStack {
                    Menu {
                        Picker("Ordenar por", selection: $descending) { Text("Nombre A–Z").tag(false); Text("Nombre Z–A").tag(true) }
                    } label: { Label("Ordenar por", systemImage: "arrow.up.arrow.down") }
                    Spacer()
                    Toggle("Con favoritos", isOn: $likedOnly).toggleStyle(.button)
                }.font(.subheadline).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
                if local.songs.isEmpty && !local.importing {
                    WaveMessage(title: "Tu colección, en su sitio.", detail: "Importa canciones o una carpeta desde Archivos.").listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
                }
                ForEach(visibleFolders, id: \.self) { folder in
                    HStack(spacing: 8) {
                        NavigationLink { LocalTracksView(folder: folder, playlistTitle: folder.split(separator: "/").last.map(String.init) ?? folder) } label: { LocalPlaylistRow(folder: folder) }
                            .buttonStyle(.plain).frame(maxWidth: .infinity, alignment: .leading)
                        DiscoverFolderButton(folder: folder, presentedSession: $discoverSession)
                    }.modifier(SessionAddMenu(addition: .localFolder(folder)))
                        .listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
                        .swipeActions {
                            if let playlist = preferences.state.playlists.first(where: { $0.source == .local && $0.folder == folder }) {
                                Button("Quitar playlist", role: .destructive) { Task { await preferences.remove(playlist) } }.disabled(preferences.saving)
                            }
                        }
                }
            }
            Section(header: Text("Música de tu dispositivo").listRowInsets(WaveTheme.flushInsets)) {
                NavigationLink { DeviceMusicLibraryView() } label: { PlaylistRow(name: "Biblioteca de Música", count: device.authorization == .authorized ? device.songs.count : nil, subtitle: "Canciones, álbumes y playlists") }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            }
        }.waveLibraryStyle()
            .wavePage(title: WaveSection.local.title, search: $search, prompt: "Buscar playlists", root: true)
            .task { device.reload() }
            .fullScreenCover(item: $discoverSession) { DiscoverFeed(session: $0) }
            .fileImporter(isPresented: $importer, allowedContentTypes: importingFolder ? [.folder] : [.audio], allowsMultipleSelection: true) { result in
                switch result {
                case .success(let urls):
                    let addPlaylists = importingFolder
                    Task {
                        let folders = await local.importFiles(urls)
                        if addPlaylists { for folder in folders { await preferences.addFolder(folder, source: .local) } }
                    }
                case .failure(let error): local.notice = error.localizedDescription
                }
            }
    }
}

struct LocalTracksView: View {
    var folder: String?
    var playlistTitle: String? = nil
    var favoritesOnly = false
    @EnvironmentObject private var preferences: LibraryPreferences
    @EnvironmentObject private var local: LocalLibrary
    @EnvironmentObject private var player: WavePlayer
    @State private var search = ""
    @State private var sort: TrackSort = .manual
    @State private var advanced = false
    @State private var likedOnly = false
    @State private var discoverSession: DiscoverSession?
    private var children: [String] {
        guard let folder else { return [] }
        let candidates = local.songs(in: nil, recursive: true, advanced: advanced).filter { !(favoritesOnly || likedOnly) || local.liked($0, in: preferences) }
        let sourceSongs = (favoritesOnly || likedOnly) ? candidates : local.songs
        let prefix = folder + "/"
        let customChildren = local.customFolders.compactMap { path -> String? in
            guard path.hasPrefix(prefix) else { return nil }
            let remainder = String(path.dropFirst(prefix.count))
            return remainder.isEmpty || remainder.contains("/") ? nil : path
        }
        let folders = Array(Set(LocalSong.childFolders(in: folder, songs: sourceSongs)).union(customChildren)).filter { child in
            !preferences.state.isLocalFolderHidden(child) &&
            (search.isEmpty || child.localizedCaseInsensitiveContains(search) || candidates.contains {
                ($0.folder == child || $0.folder.hasPrefix(child + "/")) && ($0.name + " " + $0.artist).localizedCaseInsensitiveContains(search)
            })
        }
        return sort == .nameDescending ? Array(folders.reversed()) : folders
    }
    private var visible: [LocalSong] {
        // Con las subcarpetas, como el número de la fila de la carpeta y como Descubre.
        let songs = local.songs(in: folder, recursive: true, advanced: advanced).filter { song in
            (!(favoritesOnly || likedOnly) || local.liked(song, in: preferences)) && (search.isEmpty || (song.name + " " + song.artist).localizedCaseInsensitiveContains(search))
        }
        switch sort {
        case .manual: return songs
        case .name: return songs.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        case .nameDescending: return songs.sorted { $0.name.localizedStandardCompare($1.name) == .orderedDescending }
        case .artist: return songs.sorted { ($0.artist + " " + $0.name).localizedStandardCompare($1.artist + " " + $1.name) == .orderedAscending }
        case .duration: return songs.sorted { $0.duration < $1.duration }
        }
    }
    var body: some View {
        let visible = self.visible
        let children = self.children
        return List {
            TrackTools(sort: $sort, advanced: $advanced).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
            if !favoritesOnly {
                Toggle("Solo favoritas", isOn: $likedOnly).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
            }
            if let first = visible.first(where: { !$0.hidden }) {
                Button { player.play(local.playable(first), queue: visible.filter { !$0.hidden }.map { local.playable($0) }) } label: {
                    Label("Reproducir playlist", systemImage: "play.fill")
                }.listRowBackground(WaveTheme.selected).listRowInsets(WaveTheme.cardInsets)
            }
            if !children.isEmpty {
                Section {
                    ForEach(children, id: \.self) { child in
                        HStack(spacing: 8) {
                            NavigationLink {
                                LocalTracksView(folder: child, playlistTitle: child.split(separator: "/").last.map(String.init) ?? child)
                            } label: { LocalPlaylistRow(folder: child) }
                                .buttonStyle(.plain).frame(maxWidth: .infinity, alignment: .leading)
                            DiscoverFolderButton(folder: child, presentedSession: $discoverSession)
                        }.modifier(SessionAddMenu(addition: .localFolder(child)))
                            .listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
                    }
                } header: { WaveSectionHeader(title: "Carpetas") }
            }
            if visible.isEmpty && children.isEmpty { WaveMessage(title: "No hay canciones visibles.", detail: "Importa música o usa la vista Avanzada para ver canciones ocultas.").listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets) }
            Section(header: Text("\(visible.count) canciones").listRowInsets(WaveTheme.flushInsets)) {
                ForEach(visible) { song in
                    HStack(spacing: 0) {
                        Button {
                            player.play(local.playable(song), queue: visible.filter { !$0.hidden || $0.id == song.id }.map { local.playable($0) })
                        } label: { TrackRow(track: song.track, active: player.current?.id == local.playable(song).id, advanced: advanced, audioURL: local.playable(song).url, folder: song.folder).opacity(song.hidden ? 0.5 : 1) }
                            .buttonStyle(.plain)
                        LikeButton(song: local.playable(song))
                    }.modifier(WaveSongMenu(song: local.playable(song), playQueue: { visible.map { local.playable($0) } }))
                        .listRowInsets(WaveTheme.flushInsets).listRowBackground(player.current?.id == local.playable(song).id ? WaveTheme.selected : WaveTheme.surface)
                        .swipeActions { Button(song.hidden ? "Mostrar" : "Ocultar") { Task { await local.setHidden(song.id, hidden: !song.hidden) } }.tint(WaveTheme.accent).disabled(local.importing) }
                        .moveDisabled(sort != .manual || !search.isEmpty || local.importing || favoritesOnly || likedOnly)
                }
                .onMove { offsets, destination in
                    var reordered = visible
                    reordered.move(fromOffsets: offsets, toOffset: destination)
                    Task { await local.reorder(reordered.map(\.id)) }
                }
            }
        }.waveLibraryStyle()
            .wavePage(title: favoritesOnly ? "Me gusta" : playlistTitle ?? folder ?? "Todas las canciones", search: $search, prompt: "Carpeta, canción o artista")
            .fullScreenCover(item: $discoverSession) { DiscoverFeed(session: $0) }
            .toolbar {
                if let folder {
                    if !preferences.state.visiblePlaylists.contains(where: { $0.source == .local && $0.folder == folder }) {
                        Button { Task { await preferences.addFolder(folder, source: .local) } } label: { Image(systemName: "text.badge.plus") }
                            .accessibilityLabel("Añadir carpeta como playlist").disabled(!preferences.ready || preferences.saving)
                    }
                }
                EditButton().disabled(sort != .manual || !search.isEmpty || local.importing || favoritesOnly || likedOnly)
            }
    }
}

struct WaveSettingsView: View {
    @AppStorage("wave.dock.dimWhenIdle") private var dimWhenIdle = true
    @AppStorage("wave.dock.automatic") private var automaticDock = true
    @AppStorage("wave.appearance") private var appearance = WaveAppearance.system.rawValue
    @AppStorage(WaveAccent.key) private var accent = WaveAccent.wave.rawValue
    @AppStorage("wave.liquidGlass") private var liquidGlass = true
    @AppStorage(WaveServer.key) private var server = ""
    @AppStorage("wave.connected") private var connected = false
    @AppStorage("wave.settings.expanded.conexion") private var connectionExpanded = true
    @AppStorage("wave.settings.expanded.apariencia") private var appearanceExpanded = true
    @AppStorage("wave.settings.expanded.servidor") private var serverExpanded = true
    @AppStorage("wave.settings.expanded.horizontal") private var dockExpanded = true
    @AppStorage("wave.settings.expanded.local") private var localExpanded = true
    @AppStorage("wave.settings.expanded.acerca") private var aboutExpanded = true
    @State private var draft = ""
    @State private var notice: String?
    @State private var code = ""
    @State private var enrolling = false
    @State private var enrolled = false
    private var version: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "—" }
    private var build: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "—" }
    var body: some View {
        // Orden: conexión primero (condiciona el resto), luego apariencia y
        // servidor, nube, reposo/widgets, biblioteca local y acerca de, al final.
        Form {
            WaveCollapsibleSection(title: "Conexión", expanded: $connectionExpanded) {
                Toggle("Conectado al servidor", isOn: $connected)
                Text(connected
                     ? "Wave sincroniza con el servidor mientras esto esté activado."
                     : "Wave arranca siempre desconectado y funciona sin conexión: música local, playlists y Me gusta locales siguen disponibles. Actívalo para explorar el servidor o sincronizar con la nube.")
                    .font(.caption).foregroundStyle(WaveTheme.secondary)
            }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            WaveCollapsibleSection(title: "Apariencia", expanded: $appearanceExpanded) {
                Toggle("Liquid Glass y animación del reproductor", isOn: $liquidGlass)
                Picker("Modo", selection: $appearance) { ForEach(WaveAppearance.allCases, id: \.self) { Text($0.rawValue).tag($0.rawValue) } }
                Picker("Color", selection: $accent) { ForEach(WaveAccent.allCases, id: \.self) { Text($0.rawValue).tag($0.rawValue) } }
                Text("Wave es el color propio de la app. En Modo, Sistema usa el claro u oscuro del iPhone.").font(.caption).foregroundStyle(WaveTheme.secondary)
            }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            SoundSettingsSection()
            WaveCollapsibleSection(title: "Servidor Wave", expanded: $serverExpanded) {
                TextField("URL HTTPS del servidor", text: $draft).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                Button("Guardar conexión") {
                    do { let api = try WaveAPI(server: draft); server = api.base.absoluteString; draft = server; enrolled = api.token != nil; notice = "Conexión guardada." }
                    catch { notice = error.localizedDescription }
                }
                if !server.isEmpty {
                    if enrolled { Label("Este dispositivo está dado de alta.", systemImage: "checkmark.circle") }
                    TextField("Código de alta", text: $code).textInputAutocapitalization(.characters).autocorrectionDisabled()
                    Button(enrolled ? "Dar de alta de nuevo" : "Dar de alta este dispositivo") { Task { await enroll() } }
                        .disabled(enrolling || code.trimmingCharacters(in: .whitespaces).isEmpty)
                    Text("El código se genera en el servidor o desde otro dispositivo ya dado de alta. Sirve una vez y caduca a los 10 minutos.").font(.caption).foregroundStyle(WaveTheme.secondary)
                }
                if let notice { Text(notice).font(.caption) }
            }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            SyncSettingsSection()
            CloudLibrarySection()
            WaveCollapsibleSection(title: "Horizontal y En reposo", expanded: $dockExpanded) {
                Toggle("En reposo al cargar en horizontal", isOn: $automaticDock)
                Toggle("Atenuar tras 20 segundos sin tocar", isOn: $dimWhenIdle)
                Text("El menú aparece a la izquierda al girar el dispositivo. La vista En reposo de Wave muestra reloj y música mientras la app está abierta.").font(.caption).foregroundStyle(WaveTheme.secondary)
                if !WaveWidgetStore.available { Text("Los widgets no están conectados. Revisa las instrucciones de instalación de esta versión.").font(.caption).foregroundStyle(WaveTheme.secondary) }
                Text("Los widgets Elegir canción y Reproduciendo permiten seleccionar música y controlarla desde Inicio o En reposo de iOS. El widget grande Biblioteca y reproductor reúne ambos.").font(.caption).foregroundStyle(WaveTheme.secondary)
            }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            WaveCollapsibleSection(title: "Música local", expanded: $localExpanded) {
                Text("En Mi iPhone o Mi iPad puedes abrir tu biblioteca de Música o importar archivos desde Archivos.")
                Text("Los originales permanecen en su ubicación. Las copias importadas ocupan espacio en este dispositivo.")
                NavigationLink("Gestionar almacenamiento") { LocalStorageView() }
            }.font(.subheadline).foregroundStyle(WaveTheme.secondary).listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            ReportingSettingsSection()
            WaveCollapsibleSection(title: "Wave para iOS", expanded: $aboutExpanded) {
                Text("Servidor, archivos locales y biblioteca de Música del dispositivo.")
                Text("Versión instalada: \(version) · build \(build)").font(.caption.monospacedDigit())
            }.font(.caption).listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
        }.waveLibraryStyle()
            .wavePage(title: "Ajustes").onAppear { draft = server; enrolled = (try? WaveAPI(server: server))?.token != nil }
    }
    @MainActor private func enroll() async {
        enrolling = true; defer { enrolling = false }
        do {
            let api = try WaveAPI(server: server)
            try await api.enroll(code: code, name: UIDevice.current.name)
            code = ""; enrolled = true; notice = "Dispositivo dado de alta."
        } catch { notice = error.localizedDescription }
    }
}
