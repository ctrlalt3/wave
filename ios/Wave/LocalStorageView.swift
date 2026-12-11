import SwiftUI
import UIKit

private func formatBytes(_ bytes: Int64) -> String {
    ByteCountFormatter.string(fromByteCount: bytes, countStyle: .file)
}

struct WaveStorageFolder: Identifiable {
    let id: String
    let songs: [LocalSong]
    let bytes: Int64

    static func build(songs: [LocalSong], sizes: [String: Int64], customFolders: Set<String> = []) -> [WaveStorageFolder] {
        var grouped: [String: [LocalSong]] = [:]
        var totals: [String: Int64] = [:]
        for folder in customFolders where WaveAPI.safePath(folder) {
            let first = folder.split(separator: "/").first.map(String.init) ?? folder
            let isSession = first.caseInsensitiveCompare("sesion") == .orderedSame
            if (isSession && folder.contains("/")) || (!isSession && !folder.contains("/")) {
                grouped[folder, default: []] = []
                totals[folder, default: 0] = 0
            }
        }
        for song in songs {
            let parts = song.folder.split(separator: "/")
            let first = parts.first.map(String.init) ?? song.folder
            let key = first.caseInsensitiveCompare("sesion") == .orderedSame && parts.count > 1
                ? parts.prefix(2).joined(separator: "/") : first
            grouped[key, default: []].append(song)
            totals[key, default: 0] += sizes[song.id, default: 0]
        }
        return grouped.keys.sorted { $0.localizedStandardCompare($1) == .orderedAscending }.compactMap { key in
            grouped[key].map { WaveStorageFolder(id: key, songs: $0, bytes: totals[key, default: 0]) }
        }
    }
}

struct LocalStorageView: View {
    @EnvironmentObject private var local: LocalLibrary
    @EnvironmentObject private var player: WavePlayer
    @EnvironmentObject private var preferences: LibraryPreferences
    @AppStorage(WaveServer.key) private var server = ""
    @AppStorage("wave.connected") private var connected = false
    @State private var sizes: [String: Int64] = [:]
    @State private var folders: [WaveStorageFolder] = []
    @State private var bytesByFolder: [String: Int64] = [:]
    @State private var colorIndexes: [String: Int] = [:]
    @State private var totalBytes: Int64 = 0
    @State private var backedUpIDs: Set<String> = []
    @State private var loading = false
    @State private var capacityBytes: Int64 = 0
    @State private var selectedFolders: Set<String> = []
    @State private var selecting = false
    @State private var confirmingDelete = false
    @State private var notice: String?
    @State private var creatingFolder = false
    @State private var folderDraft = ""
    @State private var backupCheckTask: Task<Void, Never>?
    @State private var backupCheckID = UUID()

    private let folderColors: [Color] = [.blue, .purple, .pink, .orange, .green, .cyan, .indigo]
    private var storedSongs: [LocalSong] { local.songs }
    private func isSessionPath(_ path: String) -> Bool {
        path.split(separator: "/").first.map { $0.caseInsensitiveCompare("sesion") == .orderedSame } ?? false
    }
    private var sessionFolders: [WaveStorageFolder] { folders.filter { isSessionPath($0.id) } }
    private var otherFolders: [WaveStorageFolder] { folders.filter { !isSessionPath($0.id) } }
    private var selectedSongIDs: Set<String> {
        Set(folders.filter { selectedFolders.contains($0.id) }.flatMap { $0.songs.map(\.id) })
    }
    private var selectedAreBackedUp: Bool { !selectedSongIDs.isEmpty && selectedSongIDs.isSubset(of: backedUpIDs) }
    private var capacityFraction: Double { capacityBytes > 0 ? min(1, Double(totalBytes) / Double(capacityBytes)) : 0 }
    private var deviceStorageLabel: String { UIDevice.current.userInterfaceIdiom == .pad ? "del iPad" : "del iPhone" }

    var body: some View {
        List {
            Section { overviewCard }
                .listRowInsets(EdgeInsets(top: 10, leading: 16, bottom: 14, trailing: 16))
                .listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets).listRowSeparator(.hidden)
            if folders.isEmpty {
                WaveMessage(title: "Nada que gestionar todavía.", detail: "Importa canciones en Mi iPhone para ver aquí el espacio que ocupan.").listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
            }
            if !otherFolders.isEmpty {
                Section { folderRows(otherFolders) } header: { WaveSectionHeader(title: "Carpetas") }
            }
            if !sessionFolders.isEmpty {
                Section { folderRows(sessionFolders) } header: { WaveSectionHeader(title: "sesion · subcarpetas") }
            }
            if let notice { Text(notice).font(.caption).foregroundStyle(WaveTheme.secondary).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets) }
        }
        .waveLibraryStyle()
        .wavePage(title: "Gestionar almacenamiento")
        .task { await refresh() }
        .refreshable { await refresh() }
        .onChange(of: local.customFolders) { _, _ in Task { await refresh() } }
        .onChange(of: connected) { _, _ in Task { await refresh() } }
        .onChange(of: server) { _, _ in Task { await refresh() } }
        .onDisappear { backupCheckTask?.cancel() }
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button { creatingFolder = true } label: { Image(systemName: "folder.badge.plus") }
                    .accessibilityLabel("Crear carpeta")
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button(selecting ? "Cancelar" : "Seleccionar") {
                    selecting.toggle(); selectedFolders.removeAll()
                }.disabled(folders.isEmpty)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if selecting && !selectedFolders.isEmpty {
                Button { confirmingDelete = true } label: {
                    Label("Eliminar \(selectedFolders.count) carpetas", systemImage: "trash")
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .buttonStyle(.borderedProminent).tint(.red).padding(.horizontal, 16).padding(.vertical, 10)
                .background(.ultraThinMaterial)
            }
        }
        .confirmationDialog("Eliminar \(selectedFolders.count) carpetas", isPresented: $confirmingDelete, titleVisibility: .visible) {
            Button("Eliminar definitivamente", role: .destructive) { Task { await deleteSelectedFolders() } }
            Button("Cancelar", role: .cancel) { }
        } message: {
            Text(selectedSongIDs.isEmpty
                 ? "Se eliminarán las carpetas vacías seleccionadas."
                 : selectedAreBackedUp
                    ? "Se eliminarán \(selectedSongIDs.count) canciones del dispositivo. Sus copias están en la nube y podrás volver a descargarlas."
                    : "Se eliminarán \(selectedSongIDs.count) canciones del dispositivo. Las que no estén en la nube no se podrán recuperar.")
        }
        .alert("Crear carpeta", isPresented: $creatingFolder) {
            TextField("Nombre o ruta (p. ej. sesion/House)", text: $folderDraft)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
            Button("Crear") { Task { await createFolder() } }
            Button("Cancelar", role: .cancel) { folderDraft = "" }
        } message: { Text("La carpeta se creará en la biblioteca local de Wave.") }
    }

    @ViewBuilder private func folderRows(_ rows: [WaveStorageFolder]) -> some View {
        ForEach(rows) { folder in
            HStack(spacing: 10) {
                RoundedRectangle(cornerRadius: 2).fill(color(for: folder.id)).frame(width: 4, height: 42)
                NavigationLink {
                    LocalStorageFolderView(folder: folder.id, songs: folder.songs, sizes: sizes, backedUpIDs: backedUpIDs)
                } label: {
                    PlaylistRow(name: folder.id.split(separator: "/").last.map(String.init) ?? folder.id,
                                count: folder.songs.count,
                                subtitle: "\(formatBytes(folder.bytes)) · \(shareOfWave(folder.id))% de Wave")
                }.buttonStyle(.plain).frame(maxWidth: .infinity, alignment: .leading)
                if selecting {
                    Button { toggleFolder(folder.id) } label: {
                        Image(systemName: selectedFolders.contains(folder.id) ? "checkmark.circle.fill" : "circle")
                            .font(.title3).foregroundStyle(selectedFolders.contains(folder.id) ? color(for: folder.id) : WaveTheme.secondary)
                            .frame(width: 44, height: 44).contentShape(Rectangle())
                    }.buttonStyle(.plain)
                        .accessibilityLabel(selectedFolders.contains(folder.id) ? "Deseleccionar carpeta" : "Seleccionar carpeta")
                }
            }
            .listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            .swipeActions(edge: .trailing) {
                Button("Eliminar carpeta", systemImage: "trash", role: .destructive) {
                    selectedFolders = [folder.id]; confirmingDelete = true
                }
            }
        }
    }

    private var overviewCard: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 16) {
                ZStack {
                    Circle().stroke(WaveTheme.secondary.opacity(0.18), lineWidth: 8)
                    Circle().trim(from: 0, to: capacityFraction)
                        .stroke(Color.accentColor.gradient, style: StrokeStyle(lineWidth: 8, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                    VStack(spacing: 0) {
                        Text(capacityBytes > 0 ? String(format: "%.1f%%", capacityFraction * 100) : "—")
                            .font(.system(size: 21, weight: .bold, design: .rounded)).monospacedDigit()
                        Text(deviceStorageLabel).font(.system(size: 8, weight: .medium)).foregroundStyle(WaveTheme.secondary)
                    }
                }.frame(width: 78, height: 78)
                VStack(alignment: .leading, spacing: 5) {
                    Text("Almacenamiento de Wave").font(.headline)
                    Text(formatBytes(totalBytes)).font(.title2.weight(.bold)).monospacedDigit()
                    Text("\(storedSongs.count) canciones · \(capacityBytes > 0 ? "de \(formatBytes(capacityBytes)) totales" : "en este dispositivo")")
                        .font(.caption).foregroundStyle(WaveTheme.secondary)
                }
                Spacer(minLength: 0)
            }
            if !folders.isEmpty && totalBytes > 0 {
                GeometryReader { geometry in
                    HStack(spacing: 2) {
                        ForEach(Array(folders.prefix(6))) { folder in
                            let available = max(0, geometry.size.width - CGFloat(min(folders.count, 7) - 1) * 2)
                            let fraction = CGFloat(folder.bytes) / CGFloat(max(1, totalBytes))
                            Capsule().fill(color(for: folder.id)).frame(width: max(2, available * fraction))
                        }
                        if folders.count > 6 {
                            let shownBytes = folders.prefix(6).reduce(Int64(0)) { $0 + $1.bytes }
                            let available = max(0, geometry.size.width - CGFloat(min(folders.count, 7) - 1) * 2)
                            Capsule().fill(WaveTheme.secondary.opacity(0.55))
                                .frame(width: max(2, available * CGFloat(max(0, totalBytes - shownBytes)) / CGFloat(max(1, totalBytes))))
                        }
                    }
                }.frame(height: 8).accessibilityLabel("Uso de almacenamiento por carpeta")
                LazyVGrid(columns: [GridItem(.flexible(), alignment: .leading), GridItem(.flexible(), alignment: .leading)], alignment: .leading, spacing: 8) {
                    ForEach(Array(folders.prefix(4))) { folder in
                        HStack(spacing: 6) {
                            Circle().fill(color(for: folder.id)).frame(width: 8, height: 8)
                            Text(folder.id.split(separator: "/").last.map(String.init) ?? folder.id).font(.caption).lineLimit(1)
                            Spacer(minLength: 2)
                            Text("\(shareOfWave(folder.id))%").font(.caption2.monospacedDigit()).foregroundStyle(WaveTheme.secondary)
                        }
                    }
                    if folders.count > 4 {
                        Text("+\(folders.count - 4) carpetas")
                            .font(.caption2).foregroundStyle(WaveTheme.secondary)
                    }
                }
            }
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading)
        .background(WaveTheme.surface, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(WaveTheme.border.opacity(0.24), lineWidth: 1))
    }

    private func color(for folder: String) -> Color {
        let index = colorIndexes[folder] ?? 0
        return folderColors[index % folderColors.count]
    }
    private func shareOfWave(_ folder: String) -> Int {
        guard totalBytes > 0 else { return 0 }
        return Int((Double(bytesByFolder[folder, default: 0]) / Double(totalBytes) * 100).rounded())
    }
    private func toggleFolder(_ folder: String) {
        if !selectedFolders.insert(folder).inserted { selectedFolders.remove(folder) }
    }
    @MainActor private func createFolder() async {
        let folder = folderDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        folderDraft = ""
        do {
            try await local.createFolder(folder)
            notice = "Carpeta creada: \(folder)"
        } catch { notice = error.localizedDescription }
    }
    @MainActor private func deleteSelectedFolders() async {
        let ids = selectedSongIDs
        let folders = selectedFolders
        local.notice = nil
        let playableIDs = Set(storedSongs.filter { ids.contains($0.id) }.map { local.playable($0).id })
        player.removeFromQueue(ids: playableIDs)
        let playlists = preferences.state.playlists.filter { playlist in
            playlist.source == .local && folders.contains { playlist.folder == $0 || playlist.folder.hasPrefix($0 + "/") }
        }
        for playlist in playlists { await preferences.remove(playlist) }
        if !ids.isEmpty { await local.delete(ids) }
        do { try await local.removeFolders(folders) }
        catch { notice = error.localizedDescription }
        if let localError = local.notice { notice = localError }
        else if notice == nil { notice = "Carpetas eliminadas del dispositivo." }
        selectedFolders.removeAll(); selecting = false
        await refresh()
    }

    @MainActor private func refresh() async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        let currentSongs = local.songs
        let measuredSizes = await local.storageSizes(for: currentSongs)
        sizes = measuredSizes
        let folderSnapshot = WaveStorageFolder.build(songs: currentSongs, sizes: measuredSizes, customFolders: local.customFolders)
        folders = folderSnapshot
        bytesByFolder = Dictionary(uniqueKeysWithValues: folderSnapshot.map { ($0.id, $0.bytes) })
        totalBytes = folderSnapshot.reduce(0) { $0 + $1.bytes }
        colorIndexes = Dictionary(uniqueKeysWithValues: folderSnapshot.enumerated().map { ($0.element.id, $0.offset) })
        let attributes = try? FileManager.default.attributesOfFileSystem(forPath: NSHomeDirectory())
        capacityBytes = (attributes?[.systemSize] as? NSNumber)?.int64Value ?? (attributes?[.systemSize] as? Int64) ?? 0
        backupCheckTask?.cancel()
        guard connected, !server.isEmpty else { backedUpIDs = []; return }
        let checkID = UUID()
        backupCheckID = checkID
        backupCheckTask = Task { await checkBackups(songs: currentSongs, server: server, id: checkID) }
    }

    @MainActor private func checkBackups(songs: [LocalSong], server: String, id: UUID) async {
        defer { if backupCheckID == id { backupCheckTask = nil } }
        do {
            let api = try WaveAPI(server: server)
            let manifest: CloudManifest = try await api.get(["api", "cloud", "manifest"])
            let remotePaths = manifest.tracks.map { $0.path + "\u{0}" + $0.hash }
            let candidates = songs.compactMap { song -> (String, String, String)? in
                guard let path = song.cloudPath, let cloudServer = song.cloudServer, cloudServer == api.base.absoluteString,
                      let hash = song.cloudHash else { return nil }
                return (song.id, path, hash)
            }
            let ids = await Task.detached(priority: .utility) {
                let remote = Set(remotePaths)
                return Set(candidates.filter { remote.contains($0.1 + "\u{0}" + $0.2) }.map(\.0))
            }.value
            guard !Task.isCancelled, backupCheckID == id else { return }
            backedUpIDs = ids
        } catch {
            guard !Task.isCancelled, backupCheckID == id else { return }
            backedUpIDs = []
        }
    }
}

struct LocalStorageFolderView: View {
    let folder: String
    let songs: [LocalSong]
    let sizes: [String: Int64]
    let backedUpIDs: Set<String>
    @EnvironmentObject private var local: LocalLibrary
    @EnvironmentObject private var player: WavePlayer
    @EnvironmentObject private var preferences: LibraryPreferences
    @State private var selection: Set<String> = []
    @State private var confirming = false
    @State private var busy = false
    @State private var notice: String?
    @State private var transferring = false
    @State private var importing = false
    @State private var currentSizes: [String: Int64] = [:]

    private var currentSongs: [LocalSong] { local.songs.filter { $0.folder == folder || $0.folder.hasPrefix(folder + "/") } }
    private var selectedSongs: [LocalSong] { currentSongs.filter { selection.contains($0.id) } }
    private var allSelectedBackedUp: Bool { !selectedSongs.isEmpty && selectedSongs.allSatisfy { backedUpIDs.contains($0.id) } }

    var body: some View {
        List {
            ForEach(currentSongs) { song in
                waveSelectionRow(
                    title: song.name,
                    detail: formatBytes(currentSizes[song.id] ?? sizes[song.id] ?? 0),
                    selected: selection.contains(song.id),
                    trailing: backedUpIDs.contains(song.id) ? "En la nube" : "Sin copia"
                ) { toggle(song.id) }
            }
            if currentSongs.isEmpty { WaveMessage(title: "Esta carpeta está vacía.", detail: "Añade canciones desde Archivos o crea una copia desde otra carpeta.") }
            if let notice { Text(notice).font(.caption).foregroundStyle(WaveTheme.secondary) }
        }.waveLibraryStyle()
            .wavePage(title: folder)
            .task(id: currentSongs.map(\.id)) { currentSizes = await local.storageSizes(for: currentSongs) }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { importing = true } label: { Image(systemName: "plus") }
                        .accessibilityLabel("Añadir canciones a \(folder)")
                }
            }
            .safeAreaInset(edge: .bottom) {
                if !selection.isEmpty {
                    HStack(spacing: 10) {
                        Button { transferring = true } label: { Label("Mover o copiar", systemImage: "folder.badge.plus").frame(maxWidth: .infinity, minHeight: 48) }
                            .buttonStyle(.bordered).disabled(busy || selectedSongs.isEmpty)
                        Button(busy ? "Eliminando…" : "Eliminar (\(selection.count))") { confirming = true }
                            .buttonStyle(.borderedProminent).tint(.red).disabled(busy || selectedSongs.isEmpty)
                    }.padding(.horizontal, 16).padding(.vertical, 10).background(.ultraThinMaterial)
                }
            }
            .sheet(isPresented: $transferring, onDismiss: { selection.removeAll() }) {
                LocalSongTransferSheet(songIDs: selection)
                    .environmentObject(local)
            }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.audio, .folder], allowsMultipleSelection: true) { result in
                switch result {
                case .success(let urls): Task { _ = await local.importFiles(urls, into: folder); selection.removeAll() }
                case .failure(let error): notice = error.localizedDescription
                }
            }
            .confirmationDialog(
                allSelectedBackedUp ? "Eliminar \(selection.count) canciones" : "Eliminar \(selection.count) canciones sin copia en la nube",
                isPresented: $confirming,
                titleVisibility: .visible
            ) {
                Button("Eliminar", role: .destructive) { Task { await delete() } }
                Button("Cancelar", role: .cancel) {}
            } message: {
                Text(allSelectedBackedUp
                     ? "Ya están respaldadas en la nube; podrás volver a descargarlas."
                     : "Algunas no tienen copia en la nube. Si las eliminas, se perderán permanentemente.")
            }
    }

    private func toggle(_ id: String) {
        if !selection.insert(id).inserted { selection.remove(id) }
    }

    @MainActor private func delete() async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        let ids = selection
        local.notice = nil
        let playableIDs = Set(currentSongs.filter { ids.contains($0.id) }.map { local.playable($0).id })
        player.removeFromQueue(ids: playableIDs)
        let remainingIDs = Set(local.songs.filter { !ids.contains($0.id) }.map(\.id))
        let emptyPlaylists = preferences.state.playlists.filter { playlist in
            guard playlist.source == .local, playlist.folder == folder || playlist.folder.hasPrefix(folder + "/") else { return false }
            return !local.songs.contains { song in
                (song.folder == playlist.folder || song.folder.hasPrefix(playlist.folder + "/")) && remainingIDs.contains(song.id)
            }
        }
        for playlist in emptyPlaylists { await preferences.remove(playlist) }
        await local.delete(ids)
        selection = []
        notice = local.notice ?? "Canciones eliminadas."
    }
}

private struct LocalSongTransferSheet: View {
    let songIDs: Set<String>
    @EnvironmentObject private var local: LocalLibrary
    @Environment(\.dismiss) private var dismiss
    @State private var destination = ""
    @State private var folderDraft = ""
    @State private var copy = false
    @State private var busy = false
    @State private var error: String?

    private var destinations: [String] {
        Array(Set(LocalSong.playlistFolders(for: local.songs)).union(local.customFolders))
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }
    var body: some View {
        NavigationStack {
            Form {
                Picker("Acción", selection: $copy) {
                    Text("Mover").tag(false)
                    Text("Copiar").tag(true)
                }.pickerStyle(.segmented)
                Picker("Carpeta de destino", selection: $destination) {
                    ForEach(destinations, id: \.self) { Text($0).tag($0) }
                }.pickerStyle(.menu)
                Section(header: Text("Crear carpeta").listRowInsets(WaveTheme.flushInsets)) {
                    HStack {
                        TextField("Nombre o ruta", text: $folderDraft).textInputAutocapitalization(.never).autocorrectionDisabled()
                        Button { Task { await createFolder() } } label: { Image(systemName: "folder.badge.plus") }
                            .disabled(folderDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || busy)
                    }
                }
                if let error { Text(error).foregroundStyle(WaveTheme.danger) }
                Button(busy ? "Aplicando…" : "Aplicar a \(songIDs.count) canciones") { Task { await transfer() } }
                    .disabled(busy || destination.isEmpty || songIDs.isEmpty)
            }
            .navigationTitle("Organizar canciones")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } } }
        }
        .task {
            if destination.isEmpty { destination = destinations.first ?? "" }
        }
    }

    @MainActor private func createFolder() async {
        let value = folderDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            try await local.createFolder(value)
            destination = value
            folderDraft = ""
        } catch { self.error = error.localizedDescription }
    }

    @MainActor private func transfer() async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let songs = local.songs.filter { songIDs.contains($0.id) }
            for song in songs { try await local.transfer(local.playable(song), to: destination, copy: copy) }
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}
