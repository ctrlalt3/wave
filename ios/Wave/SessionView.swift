import SwiftUI
import UniformTypeIdentifiers

/// Una carpeta de la sesión. La raíz (`sesion`) lista las carpetas elegidas en el Mac.
struct SessionFolderView: View {
    var folder = SessionIndex.root
    @EnvironmentObject private var sync: SyncCoordinator
    @EnvironmentObject private var player: WavePlayer
    @EnvironmentObject private var local: LocalLibrary
    @AppStorage("wave.connected") private var connected = false
    @State private var importing = false
    @State private var importerShown = false
    @State private var importingFolder = false
    @State private var naming = false
    @State private var newName = ""
    @State private var askingOffline = false
    /// Se calcula al pedirlo: recorre el disco, y dentro de `body` se repetía en cada redibujado.
    @State private var offlineSpace = SpacePreview(needed: 0, free: 0, reserve: 0, missing: [])
    @State private var deleting: String?
    @State private var search = ""
    @State private var sort: TrackSort = .manual
    @State private var filter: TrackFilter = .all

    private var isRoot: Bool { folder == SessionIndex.root }
    /// Carpeta de nivel superior que ya la guarda; entonces no se puede quitar desde aquí.
    private var inherited: Bool { sync.isOffline((folder as NSString).deletingLastPathComponent) }

    private func space() -> SpacePreview {
        let items = sync.session.tree(under: folder).compactMap { path in
            sync.session.files[path].map { (sha256: $0.sha, size: $0.size) }
        }
        let present = Set(sync.session.tree(under: folder).filter { sync.sessionCopy($0) != nil }.compactMap { sync.session.files[$0]?.sha })
        return StoragePlanner.preview(items: items, present: present, free: StoragePlanner.freeSpace(at: sync.libraryRoot))
    }

    private func folderRow(_ child: String) -> some View {
        PlaylistRow(name: SessionIndex.name(child), count: sync.session.files.keys.filter { $0.hasPrefix(child + "/") }.count,
                    subtitle: sync.isOffline(child) ? "Sin conexión" : nil)
    }

    var body: some View {
        let subfolders = sync.session.subfolders(of: folder)
            .filter { search.isEmpty || SessionIndex.name($0).localizedCaseInsensitiveContains(search) }
            .sorted { sort == .nameDescending ? $0.localizedStandardCompare($1) == .orderedDescending : $0.localizedStandardCompare($1) == .orderedAscending }
        // Al buscar se mira también en las subcarpetas.
        let songs = visible(search.isEmpty ? sync.session.songs(in: folder) : sync.session.tree(under: folder))
        // La cola se monta al pulsar: mira el disco canción a canción.
        let queue = { songs.compactMap { sync.sessionSong($0, library: local) } }
        List {
            if !connected {
                Section {
                    Text("Sin conexión. Puedes escuchar lo que ya está guardado en este iPhone.")
                        .font(.subheadline).foregroundStyle(WaveTheme.secondary)
                    Button("Conectar") { connected = true }
                }.listRowBackground(Color.clear)
            }
            Section {
                Button { newName = ""; naming = true } label: { Label("Nueva carpeta", systemImage: "plus.rectangle.on.folder") }
                    .disabled(!connected)
                if !isRoot {
                    Button { importingFolder = false; importerShown = true } label: { Label("Añadir canciones", systemImage: "plus") }
                        .disabled(importing)
                }
                Button { importingFolder = true; importerShown = true } label: { Label("Añadir carpeta desde Archivos", systemImage: "folder.badge.plus") }
                    .disabled(importing)
                if importing { ProgressView("Copiando música…") }
            }.listRowBackground(WaveTheme.surface)
            if isRoot {
                rootRows
            } else {
                Section {
                    if sync.session.files.keys.contains(where: { $0.hasPrefix(folder + "/") }) {
                        Toggle(isOn: Binding(get: { sync.isOffline(folder) }, set: { on in
                            if on { offlineSpace = space(); askingOffline = true } else { sync.setMode(.onDemand, for: folder, present: []) }
                        })) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Guardar sin conexión")
                                if inherited { Text("Ya la guarda una carpeta superior.").font(.caption).foregroundStyle(WaveTheme.secondary) }
                            }
                        }.disabled(inherited)
                    }
                    if sync.isOffline(folder) {
                        Button { sync.downloadSessionFiles() } label: { Label("Descargar lo que falta", systemImage: "arrow.down.circle") }
                            .disabled(!connected)
                    }
                    if !songs.isEmpty {
                        Button { let list = queue(); if let first = list.first { player.play(first, queue: list) } } label: { Label("Reproducir carpeta", systemImage: "play.fill") }
                    }
                }.listRowBackground(WaveTheme.surface)
            }
            if let notice = sync.sessionNotice {
                Text(notice).font(.caption).foregroundStyle(WaveTheme.danger).textSelection(.enabled).listRowBackground(Color.clear)
            }
            if !subfolders.isEmpty {
                Section {
                    ForEach(subfolders, id: \.self) { child in
                        NavigationLink { SessionFolderView(folder: child) } label: {
                            folderRow(child)
                        }.listRowBackground(WaveTheme.surface)
                    }
                } header: { WaveSectionHeader(title: "Carpetas") }
            }
            if !songs.isEmpty || filter != .all || !search.isEmpty {
                HStack(spacing: 8) {
                    TrackSortMenu(sort: $sort)
                    TrackFilterMenu(filter: $filter)
                    Spacer(minLength: 0)
                }.listRowBackground(Color.clear)
            }
            if songs.isEmpty && (filter != .all || !search.isEmpty) {
                WaveMessage(title: "Ninguna canción coincide.", detail: "Prueba otra búsqueda o muestra todas.").listRowBackground(Color.clear)
            }
            if !songs.isEmpty {
                Section {
                    ForEach(songs, id: \.self) { path in row(path, queue: queue) }
                } header: { WaveSectionHeader(title: "En el servidor · " + songsText(songs.count)) }
            }
            if subfolders.isEmpty && songs.isEmpty && search.isEmpty && filter == .all {
                WaveMessage(title: isRoot ? "Aún no hay sesiones." : "Esta carpeta está vacía.",
                            detail: isRoot ? "Mantén pulsada una carpeta en Mi iPhone para añadirla, o impórtala desde Archivos." : "Añade canciones desde Archivos.")
                    .listRowBackground(Color.clear)
            }
        }
        .waveLibraryStyle()
        .wavePage(title: isRoot ? "Sesión" : SessionIndex.name(folder), search: $search, prompt: "Canción o artista", root: isRoot)
        .refreshable { await sync.run(.foreground); await sync.refreshSessionFolders() }
        .task(id: connected) { await sync.refreshSessionFolders() }
        .task {
            // Las descargas en segundo plano no avisan: se refresca mientras la pantalla está a la vista.
            while !Task.isCancelled {
                await sync.refreshCounts()
                do { try await Task.sleep(for: .seconds(2)) } catch { return }
            }
        }
        .alert("Nueva carpeta", isPresented: $naming) {
            TextField("Nombre", text: $newName)
            Button("Crear") {
                Task {
                    sync.sessionNotice = nil
                    do { try await sync.createSessionFolder(newName, in: folder) }
                    catch { sync.sessionNotice = error.localizedDescription }
                }
            }
            Button("Cancelar", role: .cancel) {}
        }
        .fileImporter(isPresented: $importerShown, allowedContentTypes: importingFolder ? [.folder] : [.audio], allowsMultipleSelection: true) { result in
            switch result {
            case .success(let urls):
                importing = true
                sync.sessionNotice = nil
                Task {
                    let failures = await sync.importIntoSession(urls, folder: folder)
                    if !failures.isEmpty { sync.sessionNotice = failures.joined(separator: "\n") }
                    importing = false
                }
            case .failure(let error): sync.sessionNotice = error.localizedDescription
            }
        }
        .confirmationDialog("Guardar «\(SessionIndex.name(folder))» en este iPhone", isPresented: $askingOffline, titleVisibility: .visible) {
            if offlineSpace.fits {
                Button("Descargar") { sync.setMode(.offline, for: folder, present: []) }
            }
            Button("Cancelar", role: .cancel) {}
        } message: {
            if offlineSpace.fits { Text("Hace falta \(bytesText(offlineSpace.needed)). Hay \(bytesText(offlineSpace.free)) libres.") }
            else { Text("No cabe. Libera \(bytesText(offlineSpace.shortfall)) para guardarla.") }
        }
        .confirmationDialog(deleting.map { "¿Borrar «\(SessionIndex.name($0))»?" } ?? "",
                            isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
                            titleVisibility: .visible, presenting: deleting) { path in
            Button("Borrar", role: .destructive) {
                Task {
                    do { try await sync.deleteFromSession(path) }
                    catch { sync.sessionNotice = error.localizedDescription }
                }
            }
            Button("Cancelar", role: .cancel) {}
        } message: { _ in Text("Se borra del servidor, y el Mac te pedirá confirmarlo. Queda 30 días en la papelera.") }
    }

    @ViewBuilder private var rootRows: some View {
        let summary = SyncSummary.make(status: sync.status, connected: connected, pending: sync.pendingOps + sync.session.uploads.count, hasSynced: sync.lastSync != nil)
        Section {
            if connected {
                Label(summary.title, systemImage: summary.icon)
                    .font(.subheadline).foregroundStyle(summary.isProblem ? WaveTheme.danger : WaveTheme.secondary)
            }
            if sync.downloading > 0 {
                Label(sync.downloading == 1 ? "Descargando 1 canción" : "Descargando \(sync.downloading) canciones", systemImage: "arrow.down.circle")
                    .font(.subheadline)
            }
            if !sync.session.deleted.isEmpty {
                NavigationLink { SessionDeletionsView() } label: {
                    Label("Borrados pendientes: \(sync.session.deleted.count)", systemImage: "exclamationmark.circle")
                }
            }
            NavigationLink { SessionHistoryView() } label: { Label("Historial", systemImage: "clock.arrow.circlepath") }
            NavigationLink { SessionTrashView() } label: { Label("Papelera", systemImage: "trash") }
        }.listRowBackground(WaveTheme.surface)
    }

    /// Búsqueda, filtro y orden sobre las rutas de la carpeta. «Personalizado» deja el orden por nombre.
    private func visible(_ paths: [String]) -> [String] {
        guard !search.isEmpty || filter != .all || sort != .manual else { return paths }
        let tracks = paths.compactMap { path -> WaveTrack? in
            guard let file = sync.session.file(at: path) else { return nil }
            let tags = sync.sessionTitleArtist(path)
            if !search.isEmpty && !(tags.name + " " + tags.artist + " " + SessionIndex.name(path)).localizedCaseInsensitiveContains(search) { return nil }
            switch filter {
            case .all: break
            case .downloaded: if sync.sessionSong(path, library: local)?.source != "local" { return nil }
            case .liked: if !sync.isLiked(file.sha) { return nil }
            }
            return WaveTrack(name: tags.name, artist: tags.artist, duration: file.duration, relPath: path, filename: SessionIndex.name(path))
        }
        return sort.sorted(tracks).map(\.relPath)
    }

    private func row(_ path: String, queue: @escaping () -> [PlaybackSong]) -> some View {
        let song = sync.sessionSong(path, library: local)
        let copy = song?.source == "local" ? song?.url : nil
        let active = player.current?.id == "session:" + path
        let pending = sync.session.deleted[path] != nil
        let name = SessionIndex.name(path)
        let tags = sync.sessionTitleArtist(path)
        let track = WaveTrack(name: tags.name,
                              artist: pending ? "Borrada en otro dispositivo" : tags.artist,
                              duration: sync.session.file(at: path)?.duration ?? 0, relPath: path, filename: name)
        let state: (icon: String, label: String)? =
            pending ? ("exclamationmark.circle", "Borrada en otro dispositivo")
            : sync.session.uploads.contains(path) ? ("icloud.and.arrow.up", "Por subir")
            : copy != nil ? ("arrow.down.circle.fill", "En este iPhone")
            : nil
        return Button {
            if let song { player.play(song, queue: queue()) }
        } label: {
            HStack(spacing: 8) {
                // La carátula sale del servidor y, si no la hay o no hay conexión, de la copia del iPhone.
                TrackRow(track: track, active: active, remoteCover: sync.api?.artworkURL(for: track), audioURL: copy)
                if let state { Image(systemName: state.icon).foregroundStyle(WaveTheme.secondary).accessibilityLabel(state.label) }
            }.opacity(song == nil || pending ? 0.5 : 1)
        }
        .buttonStyle(.plain)
        .disabled(song == nil)
        .listRowBackground(active ? WaveTheme.selected : WaveTheme.surface)
        .swipeActions(allowsFullSwipe: false) {
            if !pending { Button("Borrar") { deleting = path }.tint(.red) }
            if !pending && connected && !sync.session.uploads.contains(path) && copy == nil {
                Button("Descargar") { sync.download([path]) }.tint(WaveTheme.accent)
            }
        }
    }
}
