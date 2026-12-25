import Foundation
import MediaPlayer
import SwiftUI

struct PlaybackHistoryEntry: Codable, Identifiable {
    let id: String
    let title: String
    let artist: String
    let source: String
    let playedAt: Date
    let duration: Double
    let serverBase: String?
    let relPath: String?
    let filename: String?
}

actor PlaybackHistoryStorage {
    let file: URL
    private let limit = 200
    init(file: URL) { self.file = file }
    func read() throws -> [PlaybackHistoryEntry] {
        guard FileManager.default.fileExists(atPath: file.path) else { return [] }
        return try JSONDecoder().decode([PlaybackHistoryEntry].self, from: Data(contentsOf: file))
    }
    private func save(_ entries: [PlaybackHistoryEntry]) throws -> [PlaybackHistoryEntry] {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(entries).write(to: file, options: .atomic)
        return entries
    }
    func record(_ entry: PlaybackHistoryEntry) throws -> [PlaybackHistoryEntry] {
        var entries = try read()
        entries.removeAll { $0.id == entry.id }
        entries.insert(entry, at: 0)
        if entries.count > limit { entries.removeLast(entries.count - limit) }
        return try save(entries)
    }
    func clear() throws -> [PlaybackHistoryEntry] { try save([]) }
}

@MainActor
final class PlaybackHistory: ObservableObject {
    @Published private(set) var entries: [PlaybackHistoryEntry] = []
    @Published private(set) var ready = false
    private let storage: PlaybackHistoryStorage
    private var lastRecordedID: String?

    init() {
        let root = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("WaveMusic", isDirectory: true)
        storage = PlaybackHistoryStorage(file: root.appendingPathComponent("playback-history.json"))
    }

    func load() async {
        guard !ready else { return }
        entries = (try? await storage.read()) ?? []
        ready = true
    }

    // Playback reports the same song repeatedly while it plays (seek, resume);
    // only the first report per listen should land a new history row.
    func record(_ song: PlaybackSong) async {
        guard ready, lastRecordedID != song.id else { return }
        lastRecordedID = song.id
        let entry = PlaybackHistoryEntry(
            id: song.id, title: song.track.name, artist: song.track.artist, source: song.source, playedAt: Date(),
            duration: song.track.duration,
            serverBase: song.source == "server" ? song.serverBase?.absoluteString : nil,
            relPath: song.source == "server" ? song.track.relPath : nil,
            filename: song.source == "server" ? song.track.filename : nil)
        if let updated = try? await storage.record(entry) { entries = updated }
    }

    func clear() async {
        lastRecordedID = nil
        if let updated = try? await storage.clear() { entries = updated }
    }
}

extension PlaybackHistoryEntry {
    var track: WaveTrack { WaveTrack(name: title, artist: artist, duration: duration, relPath: relPath ?? id, filename: filename ?? title) }
}

struct PlaybackHistoryView: View {
    @EnvironmentObject private var history: PlaybackHistory
    @EnvironmentObject private var local: LocalLibrary
    @EnvironmentObject private var player: WavePlayer
    @EnvironmentObject private var sync: SyncCoordinator
    @State private var error: String?
    var body: some View {
        List {
            if history.entries.isEmpty {
                WaveMessage(title: "Todavía no has reproducido nada.", detail: "Las canciones que escuches aparecerán aquí.").listRowBackground(Color.clear)
            }
            if let error { Text(error).foregroundStyle(WaveTheme.danger).listRowBackground(Color.clear) }
            Section("\(history.entries.count) reproducciones recientes") {
                ForEach(history.entries) { entry in
                    Button { Task { await replay(entry) } } label: {
                        TrackRow(track: entry.track, active: player.current?.id == entry.id)
                    }.buttonStyle(.plain).listRowBackground(player.current?.id == entry.id ? WaveTheme.selected : WaveTheme.surface)
                }
            }
            if !history.entries.isEmpty {
                Button("Borrar historial", role: .destructive) { Task { await history.clear() } }.listRowBackground(Color.clear)
            }
        }.waveLibraryStyle()
            .wavePage(title: "Historial")
            .task { await history.load() }
    }
    @MainActor private func replay(_ entry: PlaybackHistoryEntry) async {
        error = nil
        switch entry.source {
        case "server":
            guard let base = entry.serverBase else { error = "No se guardó el servidor de esta canción."; return }
            do {
                let api = try WaveAPI(server: base)
                let song = try local.song(for: entry.track, api: api)
                player.play(song, queue: [song])
            } catch { self.error = error.localizedDescription }
        case "local" where entry.id.hasPrefix("session:"):
            guard let song = sync.sessionSong(String(entry.id.dropFirst("session:".count)), library: local) else {
                error = "Esta canción ya no está en la sesión."; return
            }
            player.play(song, queue: [song])
        case "local":
            guard let match = local.songs.first(where: { local.playable($0).id == entry.id }) else {
                error = "Esta canción ya no está en tu biblioteca local."; return
            }
            let song = local.playable(match)
            player.play(song, queue: [song])
        case "device":
            let persistentID = entry.id.hasPrefix("device:") ? String(entry.id.dropFirst("device:".count)) : entry.id
            guard let value = UInt64(persistentID) else { error = "No se pudo identificar esta canción."; return }
            let predicate = MPMediaPropertyPredicate(value: value, forProperty: MPMediaItemPropertyPersistentID)
            let query = MPMediaQuery.songs()
            query.addFilterPredicate(predicate)
            guard let item = query.items?.first else { error = "Esta canción ya no está en Música."; return }
            let song = PlaybackSong(track: entry.track, url: item.assetURL, source: "device", identity: entry.id, mediaItem: item)
            player.play(song, queue: [song])
        default:
            error = "No se puede reproducir esta entrada del historial."
        }
    }
}
