import Combine
import Foundation
import SwiftUI
import UIKit

enum FolderPlaylistSource: String, Codable { case local, server }
struct FolderPlaylist: Codable, Identifiable {
    let id: String
    let title: String
    let folder: String
    let source: FolderPlaylistSource
    let server: String?
}
struct LibraryPreferencesState: Codable {
    var favorites: Set<String> = []
    var playlists: [FolderPlaylist] = []
    var localHierarchyVersion: Int? = nil
    var reconciledServers: Set<String>? = nil
    var hiddenLocalFolders: Set<String>? = nil
    var pendingRemoteLikes: [String: Bool]? = nil
    var hiddenLocalFolderPaths: Set<String> { hiddenLocalFolders ?? [] }
    var pendingRemoteLikesMap: [String: Bool] { pendingRemoteLikes ?? [:] }
    func isLocalFolderHidden(_ folder: String) -> Bool {
        hiddenLocalFolderPaths.contains { folder == $0 || folder.hasPrefix($0 + "/") }
    }
    var visiblePlaylists: [FolderPlaylist] {
        playlists.filter { playlist in
            guard playlist.source == .local else { return true }
            return !isLocalFolderHidden(playlist.folder) && !playlists.contains {
                $0.source == .local && playlist.folder.hasPrefix($0.folder + "/")
            }
        }
    }
}
actor LibraryPreferencesStorage {
    let file: URL
    init(file: URL) { self.file = file }
    func read() throws -> LibraryPreferencesState {
        guard FileManager.default.fileExists(atPath: file.path) else { return LibraryPreferencesState() }
        return try JSONDecoder().decode(LibraryPreferencesState.self, from: Data(contentsOf: file))
    }
    private func save(_ state: LibraryPreferencesState) throws -> LibraryPreferencesState {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(state).write(to: file, options: .atomic)
        return state
    }
    func prepareLocalPlaylists(_ folders: [String], replacements: [String: String]) throws -> LibraryPreferencesState {
        var state = try read()
        let original = state
        if state.localHierarchyVersion == nil {
            state.playlists.removeAll { $0.source == .local }
            for folder in folders {
                state.playlists.append(FolderPlaylist(id: UUID().uuidString, title: folder.split(separator: "/").last.map(String.init) ?? folder, folder: folder, source: .local, server: nil))
            }
            state.localHierarchyVersion = 1
        }
        var seen = Set<[String]>()
        state.playlists = state.playlists.filter { seen.insert([$0.source.rawValue, $0.server ?? "", $0.folder]).inserted }
        for (duplicate, kept) in replacements where state.favorites.contains("local:" + duplicate) {
            state.favorites.remove("local:" + duplicate)
            state.favorites.insert("local:" + kept)
        }
        // Retain the previous preferences for recovery as well as the audio manifest.
        if state.localHierarchyVersion != original.localHierarchyVersion || state.playlists.count != original.playlists.count || state.favorites != original.favorites {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            let backup = file.deletingLastPathComponent().appendingPathComponent("preferences-before-playlists-" + UUID().uuidString + ".json")
            try JSONEncoder().encode(original).write(to: backup, options: .atomic)
        }
        return try save(state)
    }

    func linkLocalFavorites(_ links: [String: String]) throws -> LibraryPreferencesState {
        var state = try read()
        for (local, cloud) in links where state.favorites.contains(local) {
            state.favorites.remove(local)
            state.favorites.insert(cloud)
        }
        return try save(state)
    }
    func favorite(_ id: String, liked: Bool) throws -> LibraryPreferencesState {
        var state = try read()
        if liked { state.favorites.insert(id) } else { state.favorites.remove(id) }
        return try save(state)
    }
    // Keeps a heart toggled while offline queued so it reaches the server once Wave reconnects.
    func setPendingRemoteLike(_ id: String, liked: Bool?) throws -> LibraryPreferencesState {
        var state = try read()
        var pending = state.pendingRemoteLikesMap
        if let liked { pending[id] = liked } else { pending.removeValue(forKey: id) }
        state.pendingRemoteLikes = pending.isEmpty ? nil : pending
        return try save(state)
    }
    func synchronizeServer(_ base: String, paths: Set<String>, markReconciled: Bool = false) throws -> LibraryPreferencesState {
        var state = try read()
        state.favorites = state.favorites.filter { !$0.hasPrefix(base) }
        state.favorites.formUnion(paths.map { base + $0 })
        if markReconciled {
            var reconciled = state.reconciledServers ?? []
            reconciled.insert(base)
            state.reconciledServers = reconciled
        }
        return try save(state)
    }
    func add(_ playlist: FolderPlaylist) throws -> LibraryPreferencesState {
        var state = try read()
        if !state.playlists.contains(where: { $0.source == playlist.source && $0.folder == playlist.folder && $0.server == playlist.server }) { state.playlists.append(playlist) }
        if playlist.source == .local {
            var hidden = state.hiddenLocalFolderPaths
            hidden = hidden.filter { !(playlist.folder == $0 || playlist.folder.hasPrefix($0 + "/")) }
            state.hiddenLocalFolders = hidden
        }
        return try save(state)
    }
    func remove(_ id: String) throws -> LibraryPreferencesState {
        var state = try read()
        if let playlist = state.playlists.first(where: { $0.id == id }), playlist.source == .local {
            var hidden = state.hiddenLocalFolderPaths
            hidden.insert(playlist.folder)
            state.hiddenLocalFolders = hidden
        }
        state.playlists.removeAll { $0.id == id }
        return try save(state)
    }
}
@MainActor
final class LibraryPreferences: ObservableObject {
    @Published private(set) var state = LibraryPreferencesState()
    @Published private(set) var ready = false
    @Published private(set) var saving = false
    @Published private(set) var pendingLikes: Set<String> = []
    @Published var error: String?
    private let storage: LibraryPreferencesStorage
    private let serverSession: URLSession
    /// Si está, los likes de canciones con id sha256 van por la cola de sync (optimista, offline).
    var sync: SyncCoordinator?
    private var syncSubscription: AnyCancellable?
    private var waiters: [CheckedContinuation<Void, Never>] = []
    init() {
        let root = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("WaveMusic", isDirectory: true)
        storage = LibraryPreferencesStorage(file: root.appendingPathComponent("preferences.json"))
        serverSession = .shared
    }
    init(storage: LibraryPreferencesStorage, serverSession: URLSession = .shared) {
        self.storage = storage
        self.serverSession = serverSession
    }
    func load() async {
        guard !ready else { return }
        do { state = try await storage.read(); ready = true }
        catch { self.error = "No se pudieron leer tus likes y playlists: \(error.localizedDescription)" }
    }
    func prepareLocalPlaylists(_ songs: [LocalSong], replacements: [String: String]) async {
        guard ready else { return }
        await beginSaving()
        defer { finishSaving() }
        do { state = try await storage.prepareLocalPlaylists(LocalSong.automaticPlaylists(for: songs), replacements: replacements) }
        catch { self.error = "No se pudieron organizar tus playlists: \(error.localizedDescription)" }
    }
    func liked(_ id: String) -> Bool { state.favorites.contains(id) }
    /// Con sha conocido manda el estado de sync (incluye likes de otros dispositivos); si no, el espejo local.
    func liked(_ song: PlaybackSong) -> Bool {
        if let sync, let sha = sync.sha(for: song) { return sync.isLiked(sha) }
        return state.favorites.contains(song.id)
    }
    func attach(_ coordinator: SyncCoordinator) {
        sync = coordinator
        syncSubscription = coordinator.$likedShas.sink { [weak self] _ in self?.objectWillChange.send() }
    }
    private func beginSaving() async {
        while saving { await withCheckedContinuation { waiters.append($0) } }
        saving = true
    }
    private func finishSaving() {
        saving = false
        let waiting = waiters
        waiters.removeAll()
        for continuation in waiting { continuation.resume() }
    }
    func toggle(_ song: PlaybackSong) async {
        _ = await writeLike(song, desired: nil)
    }
    // Both the list and Discover use the same serialized persistence operation.
    // Discover sets a heart; saving an existing heart never removes it.
    func saveLike(_ song: PlaybackSong) async -> Bool {
        await writeLike(song, desired: true)
    }
    func setLike(_ song: PlaybackSong, liked: Bool) async -> Bool {
        await writeLike(song, desired: liked)
    }
    private func writeLike(_ song: PlaybackSong, desired: Bool?) async -> Bool {
        guard ready, !pendingLikes.contains(song.id) else { return false }
        pendingLikes.insert(song.id)
        await beginSaving()
        defer { pendingLikes.remove(song.id); finishSaving() }
        error = nil
        let liked = desired ?? !self.liked(song)
        do {
            if let sync, let sha = sync.sha(for: song) {
                try await sync.setLike(sha, liked: liked)
                state = try await storage.favorite(song.id, liked: liked)
                return true
            }
            state = try await storage.favorite(song.id, liked: liked)
        } catch {
            self.error = "No se pudo guardar Me gusta: \(error.localizedDescription)"
            return false
        }
        guard let base = song.serverBase else { return true }
        do {
            let api = try WaveAPI(server: base.absoluteString, session: serverSession)
            try await api.setLike(song.track.relPath, liked: liked)
            if state.pendingRemoteLikesMap[song.id] != nil, let updated = try? await storage.setPendingRemoteLike(song.id, liked: nil) { state = updated }
        } catch {
            // No real connectivity: the heart stays local and retries on the next synchronizeServer().
            if let updated = try? await storage.setPendingRemoteLike(song.id, liked: liked) { state = updated }
        }
        return true
    }

    func synchronizeServer(_ api: WaveAPI) async {
        guard ready else { return }
        await beginSaving()
        defer { finishSaving() }
        guard !Task.isCancelled else { return }
        let base = api.base.absoluteString
        for (id, liked) in state.pendingRemoteLikesMap where id.hasPrefix(base) {
            let path = String(id.dropFirst(base.count))
            guard WaveAPI.safePath(path) else { continue }
            do {
                try await api.setLike(path, liked: liked)
                if let updated = try? await storage.setPendingRemoteLike(id, liked: nil) { state = updated }
            } catch { } // Still unreachable: keep queued for the next reconnect.
        }
        do {
            let likes: [String: Bool] = try await api.get(["api", "likes"])
            var paths = Set(likes.filter { $0.value && WaveAPI.safePath($0.key) }.map(\.key))
            let recovering = state.reconciledServers?.contains(base) != true
            if recovering {
                let savedPaths = state.favorites.compactMap { id -> String? in
                    guard id.hasPrefix(base) else { return nil }
                    let path = String(id.dropFirst(base.count))
                    return WaveAPI.safePath(path) ? path : nil
                }
                for path in savedPaths where !paths.contains(path) {
                    try Task.checkCancellation()
                    try await api.setLike(path, liked: true)
                    paths.insert(path)
                }
            }
            state = try await storage.synchronizeServer(base, paths: paths, markReconciled: recovering)
        } catch { if !Task.isCancelled { self.error = "No se pudieron actualizar los likes del servidor: \(error.localizedDescription)" } }
    }
    func linkCloudFavorites(_ songs: [LocalSong]) async {
        await beginSaving()
        defer { finishSaving() }
        let links = Dictionary(songs.compactMap { song -> (String, String)? in
            guard let path = song.cloudPath, let server = song.cloudServer else { return nil }
            return ("local:" + song.id, server + path)
        }, uniquingKeysWith: { first, _ in first })
        do { state = try await storage.linkLocalFavorites(links) }
        catch { self.error = error.localizedDescription }
    }
    func addFolder(_ folder: String, source: FolderPlaylistSource, server: String? = nil) async {
        guard ready, WaveAPI.safePath(folder) else { return }
        await beginSaving()
        defer { finishSaving() }
        do {
            let canonical: String?
            if source == .server {
                guard let server else { throw WaveAPI.Failure(message: "Falta la dirección del servidor.") }
                canonical = try WaveAPI(server: server).base.absoluteString
            } else { canonical = nil }
            state = try await storage.add(FolderPlaylist(id: UUID().uuidString, title: folder.split(separator: "/").last.map(String.init) ?? folder, folder: folder, source: source, server: canonical))
        } catch { self.error = error.localizedDescription }
    }
    func remove(_ playlist: FolderPlaylist) async {
        guard ready else { return }
        await beginSaving()
        defer { finishSaving() }
        do { state = try await storage.remove(playlist.id) }
        catch { self.error = error.localizedDescription }
    }
}
struct LikeButton: View {
    let song: PlaybackSong
    var compact = false
    @EnvironmentObject private var preferences: LibraryPreferences
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        Button { UISelectionFeedbackGenerator().selectionChanged(); Task { await preferences.toggle(song) } } label: {
            Image(systemName: preferences.liked(song) ? "heart.fill" : "heart")
                .foregroundStyle(preferences.liked(song) ? Color.red : (scheme == .dark ? Color.white : Color.black))
                .fontWeight(.light)
                .frame(width: compact ? 44 : 48, height: compact ? 44 : 56).contentShape(Rectangle())
        }.buttonStyle(.borderless).disabled(!preferences.ready || preferences.pendingLikes.contains(song.id))
            .overlay {
                if preferences.pendingLikes.contains(song.id) { ProgressView().tint(.red).allowsHitTesting(false) }
            }
            .accessibilityLabel(preferences.liked(song) ? "Quitar Me gusta" : "Me gusta")
            .accessibilityValue(preferences.liked(song) ? "Activado" : "Desactivado")
    }
}
