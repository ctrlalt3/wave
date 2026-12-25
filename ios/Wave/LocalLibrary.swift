import AVFoundation
import Combine
import CryptoKit
import Foundation

struct LocalSong: Codable, Identifiable {
    let id: String
    var file: String
    var folder: String
    var name: String
    var artist: String
    let duration: Double
    var originalFilename: String? = nil
    var cloudPath: String? = nil
    var cloudServer: String? = nil
    var cloudHash: String? = nil
    var hidden = false
    // Huella del archivo en disco; solo se recalcula si cambian size/mtime.
    var contentHash: String? = nil
    var size: Int64? = nil
    var mtime: Double? = nil
    // Hash con el que la pista se sincronizó; base para saber si la copia local se modificó después.
    var syncedHash: String? = nil

    /// Importada bajo `sesion/` en este iPhone y nunca sincronizada: que el servidor borre el mismo
    /// contenido no dice nada de esta copia, que puede ser la única.
    var isUnsyncedSessionCopy: Bool {
        cloudPath == nil && cloudHash == nil && syncedHash == nil &&
        folder.split(separator: "/").first?.lowercased() == SessionIndex.root
    }

    // Include intermediate folders that only contain nested albums.
    static func playlistFolders(for songs: [LocalSong]) -> [String] {
        let paths = songs.flatMap { song -> [String] in
            let parts = song.folder.split(separator: "/").map(String.init)
            return parts.indices.map { parts.prefix($0 + 1).joined(separator: "/") }
        }
        return Array(Set(paths)).sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }

    static func childFolders(in folder: String?, songs: [LocalSong]) -> [String] {
        let prefix = folder.map { $0 + "/" } ?? ""
        return playlistFolders(for: songs).filter { path in
            guard path.hasPrefix(prefix) else { return false }
            let relative = path.dropFirst(prefix.count)
            return !relative.isEmpty && !relative.contains("/")
        }
    }

    static func automaticPlaylists(for songs: [LocalSong]) -> [String] {
        childFolders(in: nil, songs: songs).flatMap { root -> [String] in
            let children = childFolders(in: root, songs: songs)
            return children.isEmpty ? [root] : children
        }
    }

    var track: WaveTrack {
        let (title, by) = WaveTrack.splitFilledArtist(name: name, artist: artist, folder: folder)
        return WaveTrack(name: title, artist: by, duration: duration, relPath: id, filename: originalFilename ?? file)
    }
}

struct LocalFolderSummary {
    var count: Int
    var first: LocalSong
    static func build(_ songs: [LocalSong]) -> [String: LocalFolderSummary] {
        var result: [String: LocalFolderSummary] = [:]
        for song in songs where !song.hidden {
            let parts = song.folder.split(separator: "/").map(String.init)
            for index in parts.indices {
                let folder = parts.prefix(index + 1).joined(separator: "/")
                if var summary = result[folder] {
                    summary.count += 1
                    if song.folder.localizedStandardCompare(summary.first.folder) == .orderedAscending { summary.first = song }
                    result[folder] = summary
                } else { result[folder] = LocalFolderSummary(count: 1, first: song) }
            }
        }
        return result
    }
}

struct ImportReport {
    let songs: [LocalSong]
    let failures: [String]
    var skipped = 0
    var playlistFolders: [String] = []
}

// File coordination and copying happen off the main actor. The app owns the
// imported copies, so playback does not depend on a provider or a bookmark.
actor LocalLibraryStorage {
    let root: URL
    private let manager = FileManager.default
    private static let extensions: Set<String> = ["mp3", "m4a", "aac", "wav", "aiff", "aif", "flac", "ogg", "opus", "webm"]

    // Contadores para verificar en tests que no se relee ni se reescribe de más.
    private(set) var fingerprintCount = 0
    private(set) var saveCount = 0
    static let importBatchSize = 250

    init(root: URL) { self.root = root }

    private func fileStamp(_ url: URL) -> (size: Int64, mtime: Double)? {
        guard let values = try? url.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey]),
              let size = values.fileSize, let date = values.contentModificationDate else { return nil }
        return (Int64(size), date.timeIntervalSince1970)
    }

    // Reutiliza el hash guardado si size y mtime no han cambiado; si no, lo recalcula.
    func hashed(_ song: LocalSong) -> LocalSong {
        let url = root.appendingPathComponent(song.file)
        guard let stamp = fileStamp(url) else { return song }
        if song.contentHash != nil, song.size == stamp.size, song.mtime == stamp.mtime { return song }
        guard let hash = try? fingerprint(url) else { return song }
        var updated = song
        updated.contentHash = hash
        updated.size = stamp.size
        updated.mtime = stamp.mtime
        return updated
    }

    struct TombstoneReport: Equatable { var deleted: [String] = []; var keptModified: [String] = [] }

    /// Aplica borrados del servidor (ids = sha256). Una copia cuyo contenido ya no coincide con el hash
    /// sincronizado tiene cambios locales: se conserva (los clientes nunca borran una copia modificada).
    func applyTombstones(_ shas: Set<String>, only: Set<String>? = nil) throws -> TombstoneReport {
        var report = TombstoneReport()
        guard !shas.isEmpty else { return report }
        var kept: [LocalSong] = []
        for song in try read() {
            let baseline = song.syncedHash ?? song.cloudHash ?? song.contentHash
            guard let baseline, shas.contains(baseline), !song.isUnsyncedSessionCopy, only?.contains(song.id) ?? true else { kept.append(song); continue }
            let url = root.appendingPathComponent(song.file)
            if manager.fileExists(atPath: url.path) {
                guard hashed(song).contentHash == baseline else { report.keptModified.append(song.id); kept.append(song); continue }
                try manager.removeItem(at: url)
            }
            report.deleted.append(song.id)
        }
        if !report.deleted.isEmpty { try save(kept) }
        return report
    }

    /// Lo que `applyTombstones` borraría ahora, sin tocar nada (vista previa de 3.8).
    func previewTombstones(_ shas: Set<String>) throws -> DeletionPlan {
        var plan = DeletionPlan(shas: shas)
        guard !shas.isEmpty else { return plan }
        for song in try read() {
            let baseline = song.syncedHash ?? song.cloudHash ?? song.contentHash
            guard let baseline, shas.contains(baseline), !song.isUnsyncedSessionCopy else { continue }
            let url = root.appendingPathComponent(song.file)
            var bytes: Int64 = 0
            if manager.fileExists(atPath: url.path) {
                let current = hashed(song)
                guard current.contentHash == baseline else { plan.keptModified.append(song.id); continue }
                bytes = current.size ?? 0
            }
            plan.items.append(.init(id: song.id, name: song.name, folder: song.folder, bytes: bytes))
        }
        return plan
    }

    func read() throws -> [LocalSong] {
        let manifest = root.appendingPathComponent("library.json")
        guard manager.fileExists(atPath: manifest.path) else { return [] }
        return try JSONDecoder().decode([LocalSong].self, from: Data(contentsOf: manifest))
    }

    func save(_ songs: [LocalSong]) throws {
        saveCount += 1
        try manager.createDirectory(at: root, withIntermediateDirectories: true)
        try JSONEncoder().encode(songs).write(to: root.appendingPathComponent("library.json"), options: .atomic)
    }

    private func managedFolderURL(_ folder: String) throws -> URL {
        guard WaveAPI.safePath(folder) else { throw WaveAPI.Failure(message: "El nombre de la carpeta no es válido.") }
        let base = root.appendingPathComponent("Music", isDirectory: true).standardizedFileURL
        let destination = folder.split(separator: "/").reduce(base) { $0.appendingPathComponent(String($1), isDirectory: true) }.standardizedFileURL
        guard destination.path.hasPrefix(base.path + "/") else { throw WaveAPI.Failure(message: "La carpeta no es válida.") }
        return destination
    }

    func readManagedFolders() -> [String] {
        guard let data = try? Data(contentsOf: root.appendingPathComponent("managed-folders.json")),
              let paths = try? JSONDecoder().decode([String].self, from: data) else { return [] }
        return paths.filter(WaveAPI.safePath).sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }

    func createManagedFolder(_ folder: String) throws -> [String] {
        let destination = try managedFolderURL(folder)
        try manager.createDirectory(at: destination, withIntermediateDirectories: true)
        var paths = Set(readManagedFolders())
        let parts = folder.split(separator: "/")
        for length in 1...parts.count { paths.insert(parts.prefix(length).joined(separator: "/")) }
        let ordered = paths.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        try JSONEncoder().encode(ordered).write(to: root.appendingPathComponent("managed-folders.json"), options: .atomic)
        return ordered
    }

    func removeManagedFolders(_ folders: Set<String>) throws -> [String] {
        var registered = Set(readManagedFolders())
        for folder in folders where WaveAPI.safePath(folder) {
            let directory = try managedFolderURL(folder)
            if manager.fileExists(atPath: directory.path) { try manager.removeItem(at: directory) }
            registered = registered.filter { $0 != folder && !$0.hasPrefix(folder + "/") }
        }
        let ordered = registered.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        try JSONEncoder().encode(ordered).write(to: root.appendingPathComponent("managed-folders.json"), options: .atomic)
        return ordered
    }

    func transfer(id: String, to folder: String, copy: Bool, cloudPath: String? = nil) throws -> [LocalSong] {
        guard WaveAPI.safePath(id), WaveAPI.safePath(folder) else { throw WaveAPI.Failure(message: "La canción o carpeta no es válida.") }
        var songs = try read()
        guard let index = songs.firstIndex(where: { $0.id == id }) else { throw WaveAPI.Failure(message: "La canción ya no está en la biblioteca.") }
        let original = songs[index]
        guard original.folder != folder || copy else { return songs }
        let source = root.appendingPathComponent(original.file).standardizedFileURL
        guard source.path.hasPrefix(root.standardizedFileURL.path + "/") else { throw WaveAPI.Failure(message: "El archivo no pertenece a la biblioteca local.") }
        let directory = try managedFolderURL(folder)
        _ = try createManagedFolder(folder)
        let id = UUID().uuidString
        let ext = source.pathExtension.isEmpty ? "audio" : source.pathExtension
        let filename = id + "." + ext
        let destination = directory.appendingPathComponent(filename)
        if copy { try manager.copyItem(at: source, to: destination) }
        else { try manager.moveItem(at: source, to: destination) }
        let relativeFile = "Music/" + folder + "/" + filename
        if copy {
            songs.append(LocalSong(id: id, file: relativeFile, folder: folder, name: original.name, artist: original.artist,
                                   duration: original.duration, originalFilename: original.originalFilename))
        } else {
            songs[index].file = relativeFile
            songs[index].folder = folder
            if let cloudPath { songs[index].cloudPath = cloudPath }
        }
        do { try save(songs) }
        catch {
            if copy { try? manager.removeItem(at: destination) }
            else { try? manager.moveItem(at: destination, to: source) }
            throw error
        }
        return songs
    }

    func fingerprint(_ url: URL) throws -> String {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        fingerprintCount += 1
        var hash = SHA256()
        while true {
            var reachedEnd = false
            try autoreleasepool {
                guard let data = try handle.read(upToCount: 1_048_576), !data.isEmpty else {
                    reachedEnd = true
                    return
                }
                hash.update(data: data)
            }
            if reachedEnd { break }
        }
        return hash.finalize().map { String(format: "%02x", $0) }.joined()
    }

    // Sella contentHash/size/mtime de las pistas existentes; solo relee los archivos cuyo size/mtime cambió.
    /// Título y artista de las etiquetas del archivo (nil si no hay). AVFoundation no lee las de FLAC: esas se leen aparte.
    static func tags(_ asset: AVURLAsset) async -> (title: String?, artist: String?) {
        if asset.url.pathExtension.lowercased() == "flac" { return flacTags(asset.url) }
        var title: String?, artist: String?
        for item in (try? await asset.load(.commonMetadata)) ?? [] {
            guard let value = try? await item.load(.stringValue), !value.isEmpty else { continue }
            if item.commonKey == .commonKeyTitle { title = value }
            if item.commonKey == .commonKeyArtist { artist = value }
        }
        return (title, artist)
    }

    /// Comentarios Vorbis (TITLE, ARTIST) de un FLAC; solo lee las cabeceras de metadatos.
    static func flacTags(_ url: URL) -> (title: String?, artist: String?) {
        guard let handle = try? FileHandle(forReadingFrom: url) else { return (nil, nil) }
        defer { try? handle.close() }
        guard (try? handle.read(upToCount: 4)) == Data("fLaC".utf8) else { return (nil, nil) }
        while let header = try? handle.read(upToCount: 4), header.count == 4 {
            let last = header[0] & 0x80 != 0, type = header[0] & 0x7F
            let length = Int(header[1]) << 16 | Int(header[2]) << 8 | Int(header[3])
            guard type == 4 else {
                if last { break }
                guard let offset = try? handle.offset(), (try? handle.seek(toOffset: offset + UInt64(length))) != nil else { break }
                continue
            }
            guard let block = try? handle.read(upToCount: length), block.count == length else { break }
            let bytes = [UInt8](block)
            func u32(_ i: Int) -> Int? { i + 4 <= bytes.count ? Int(bytes[i]) | Int(bytes[i+1]) << 8 | Int(bytes[i+2]) << 16 | Int(bytes[i+3]) << 24 : nil }
            guard let vendor = u32(0), var count = u32(4 + vendor) else { break }
            var i = 8 + vendor, title: String?, artist: String?
            while count > 0, let n = u32(i), i + 4 + n <= bytes.count {
                let entry = String(decoding: bytes[(i + 4)..<(i + 4 + n)], as: UTF8.self)
                let parts = entry.split(separator: "=", maxSplits: 1).map(String.init)
                if parts.count == 2, !parts[1].isEmpty {
                    switch parts[0].uppercased() {
                    case "TITLE": title = title ?? parts[1]
                    case "ARTIST": artist = artist ?? parts[1]
                    default: break
                    }
                }
                i += 4 + n; count -= 1
            }
            return (title, artist)
        }
        return (nil, nil)
    }

    /// Las descargas del servidor se guardaban con el nombre de archivo como título y la carpeta como artista:
    /// se rellenan una vez con las etiquetas del archivo.
    func refreshDownloadedTags() async throws -> [LocalSong] {
        var songs = try read(), changed = false
        // Descargas con la carpeta como artista e importaciones sin etiquetas leídas (FLAC antes del lector propio).
        for i in songs.indices where (songs[i].cloudPath != nil && songs[i].artist == songs[i].folder) || songs[i].artist == "Música local" {
            let tags = await Self.tags(AVURLAsset(url: root.appendingPathComponent(songs[i].file)))
            guard tags.title != nil || tags.artist != nil else { continue }
            songs[i].name = tags.title ?? songs[i].name
            songs[i].artist = tags.artist ?? songs[i].artist
            changed = true
        }
        if changed { try save(songs) }
        return songs
    }

    func stampHashes() throws -> [LocalSong] {
        let original = try read()
        var changed = false
        let result = original.map { song -> LocalSong in
            let checked = hashed(song)
            if checked.contentHash != song.contentHash || checked.size != song.size || checked.mtime != song.mtime { changed = true }
            return checked
        }
        if changed { try save(result) }
        return result
    }

    func audioFiles(in selected: URL) throws -> (files: [(URL, String)], failures: [String]) {
        var failures: [String] = []
        guard let enumerator = manager.enumerator(
            at: selected,
            includingPropertiesForKeys: [.isRegularFileKey, .isSymbolicLinkKey],
            options: [.skipsHiddenFiles],
            errorHandler: { url, _ in
                failures.append("No se pudo leer \(url.lastPathComponent).")
                return true
            }
        ) else {
            throw WaveAPI.Failure(message: "No se pudo abrir la carpeta.")
        }

        var files: [(URL, String)] = []
        for case let file as URL in enumerator {
            let attributes = try file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
            guard attributes.isRegularFile == true,
                  attributes.isSymbolicLink != true,
                  Self.extensions.contains(file.pathExtension.lowercased()) else { continue }
            let parent = file.deletingLastPathComponent().path
            let suffix = String(parent.dropFirst(selected.path.count))
                .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            files.append((file, selected.lastPathComponent + (suffix.isEmpty ? "" : "/" + suffix)))
        }
        return (files, failures)
    }

    func readDuplicateReplacements() -> [String: String] {
        let file = root.appendingPathComponent("duplicate-replacements.json")
        guard let data = try? Data(contentsOf: file) else { return [:] }
        return (try? JSONDecoder().decode([String: String].self, from: data)) ?? [:]
    }

    private enum ImportOutcome {
        case imported(ImportAttempt)
        case skipped
        case failed(message: String)
    }

    private struct ImportAttempt { let destination: URL; let key: [String]; let song: LocalSong }

    // Runs off the per-file known-set check (cheap: just the frozen key
    // lookup) before paying for the copy + AVAsset load, so re-importing a
    // folder that hasn't changed skips every file without touching disk
    // beyond the hash. Actor-isolated like the rest of this type, so the
    // concurrency below overlaps the `await` suspensions (AVAsset loading)
    // rather than the synchronous hashing/copying.
    private func importCandidate(source: URL, folder: String, knownSnapshot: Set<[String]>) async -> ImportOutcome {
        guard Self.extensions.contains(source.pathExtension.lowercased()) else {
            return .failed(message: "\(source.lastPathComponent): Formato de archivo no admitido.")
        }
        do {
            let hash = try fingerprint(source)
            let key = [folder, source.lastPathComponent, hash]
            guard !knownSnapshot.contains(key) else { return .skipped }
            let id = UUID().uuidString
            let filename = id + "." + source.pathExtension.lowercased()
            let directory = try managedFolderURL(folder)
            try manager.createDirectory(at: directory, withIntermediateDirectories: true)
            let destination = directory.appendingPathComponent(filename)
            do {
                try coordinatedCopy(source, destination: destination)
                let asset = AVURLAsset(url: destination)
                guard try await asset.load(.isPlayable) else {
                    throw WaveAPI.Failure(message: "Este audio no se puede reproducir en iOS.")
                }
                let duration = try await asset.load(.duration).seconds
                let tags = await Self.tags(asset)
                let name = tags.title ?? source.deletingPathExtension().lastPathComponent
                let artist = tags.artist ?? "Música local"
                let stamp = fileStamp(destination)
                let song = LocalSong(id: id, file: "Music/\(folder)/\(filename)", folder: folder, name: name, artist: artist, duration: duration.isFinite ? max(0, duration) : 0, originalFilename: source.lastPathComponent, contentHash: hash, size: stamp?.size, mtime: stamp?.mtime)
                return .imported(ImportAttempt(destination: destination, key: key, song: song))
            } catch {
                try? manager.removeItem(at: destination)
                return .failed(message: "\(source.lastPathComponent): \(error.localizedDescription)")
            }
        } catch {
            return .failed(message: "\(source.lastPathComponent): \(error.localizedDescription)")
        }
    }

    func importFiles(_ urls: [URL], into targetFolder: String? = nil) async throws -> ImportReport {
        if let targetFolder, !WaveAPI.safePath(targetFolder) { throw WaveAPI.Failure(message: "La carpeta de destino no es válida.") }
        var songs = try read()
        var failures: [String] = []
        var skipped = 0
        var playlistFolders = Set<String>()
        var known = Set<[String]>()
        var stamped = false
        for index in songs.indices {
            let checked = hashed(songs[index])
            if checked.contentHash != songs[index].contentHash { stamped = true }
            songs[index] = checked
            if let hash = checked.contentHash {
                known.insert([checked.folder, checked.originalFilename ?? checked.name + " " + checked.artist, hash])
            }
        }
        var unsaved = stamped ? 1 : 0
        try manager.createDirectory(at: root, withIntermediateDirectories: true)
        for selected in urls {
            let scoped = selected.startAccessingSecurityScopedResource()
            defer { if scoped { selected.stopAccessingSecurityScopedResource() } }
            do {
                let directory = try selected.resourceValues(forKeys: [.isDirectoryKey]).isDirectory == true
                var files: [(URL, String)] = []
                if directory {
                    let result = try audioFiles(in: selected)
                    files = result.files.map { source, discovered in
                        guard let targetFolder else { return (source, discovered) }
                        let rootName = selected.lastPathComponent
                        let remainder = discovered == rootName ? "" : String(discovered.dropFirst(rootName.count + 1))
                        return (source, remainder.isEmpty ? targetFolder : targetFolder + "/" + remainder)
                    }
                    failures.append(contentsOf: result.failures)
                } else { files = [(selected, targetFolder ?? "Importadas")] }

                if directory {
                    let rootFolder = targetFolder ?? selected.lastPathComponent
                    let existing = songs.filter { $0.folder == rootFolder || $0.folder.hasPrefix(rootFolder + "/") }
                    let discovered = files.map { LocalSong(id: "", file: "", folder: $0.1, name: "", artist: "", duration: 0) }
                    playlistFolders.formUnion(LocalSong.automaticPlaylists(for: existing + discovered))
                }
                let ordered = files.sorted(by: { $0.0.path < $1.0.path })
                let knownSnapshot = known
                var outcomes = [ImportOutcome?](repeating: nil, count: ordered.count)
                await withTaskGroup(of: (Int, ImportOutcome).self) { group in
                    let concurrencyCap = 4
                    var next = 0
                    func addNext() {
                        guard next < ordered.count else { return }
                        let index = next; next += 1
                        let (source, itemFolder) = ordered[index]
                        group.addTask { (index, await self.importCandidate(source: source, folder: itemFolder, knownSnapshot: knownSnapshot)) }
                    }
                    for _ in 0..<min(concurrencyCap, ordered.count) { addNext() }
                    while let (index, outcome) = await group.next() {
                        outcomes[index] = outcome
                        addNext()
                    }
                }
                // Resolved here (not inside each task) so two identical files picked
                // in the same batch still collapse to one import, same as a single
                // serial pass would — only one of them should survive in `songs`.
                for outcome in outcomes {
                    switch outcome {
                    case .imported(let attempt):
                        if known.contains(attempt.key) { try? manager.removeItem(at: attempt.destination); skipped += 1 }
                        else {
                            songs.append(attempt.song); known.insert(attempt.key); unsaved += 1
                            // Escritura por lotes: una por Self.importBatchSize canciones, no una por canción.
                            if unsaved >= Self.importBatchSize { try saveBatch(songs, &unsaved) }
                        }
                    case .skipped: skipped += 1
                    case .failed(let message): failures.append(message)
                    case nil: break
                    }
                }
                if unsaved > 0 { try saveBatch(songs, &unsaved) }
                if files.isEmpty { failures.append("\(selected.lastPathComponent): no contiene archivos de audio.") }
            } catch { failures.append("\(selected.lastPathComponent): \(error.localizedDescription)") }
        }
        if unsaved > 0 { try saveBatch(songs, &unsaved) }
        let validFolders = Set(LocalSong.playlistFolders(for: songs))
        return ImportReport(songs: songs, failures: failures, skipped: skipped, playlistFolders: playlistFolders.filter { validFolders.contains($0) }.sorted())
    }

    private func saveBatch(_ songs: [LocalSong], _ unsaved: inout Int) throws {
        try save(songs)
        unsaved = 0
    }

    private func coordinatedCopy(_ source: URL, destination: URL) throws {
        var coordinationError: NSError?
        var copyError: Error?
        NSFileCoordinator().coordinate(readingItemAt: source, options: [], error: &coordinationError) { readable in
            do { try manager.copyItem(at: readable, to: destination) }
            catch { copyError = error }
        }
        if let coordinationError { throw coordinationError }
        if let copyError { throw copyError }
    }
}

/// Borrados del servidor que esta copia aplicaría: lo que se muestra es exactamente lo que se ejecuta.
struct DeletionPlan: Equatable {
    struct Item: Equatable, Identifiable { let id: String; let name: String; let folder: String; let bytes: Int64 }
    var shas: Set<String> = []
    var items: [Item] = []
    /// Copias con cambios hechos aquí: nunca se borran.
    var keptModified: [String] = []
    var bytes: Int64 { items.reduce(0) { $0 + $1.bytes } }
    var itemIds: Set<String> { Set(items.map(\.id)) }
    var isEmpty: Bool { items.isEmpty }
}

@MainActor
final class LocalLibrary: ObservableObject {
    @Published private(set) var songs: [LocalSong] = [] {
        didSet { folderSummaries = LocalFolderSummary.build(songs) }
    }
    private(set) var folderSummaries: [String: LocalFolderSummary] = [:]
    @Published private(set) var customFolders: Set<String> = []
    @Published private(set) var importing = false
    @Published private(set) var ready = false
    @Published var notice: String?
    @Published private(set) var duplicateReplacements: [String: String] = [:]
    let root: URL
    private let storage: LocalLibraryStorage
    private var saving = false

    init(root: URL? = nil) {
        self.root = root ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("WaveMusic", isDirectory: true)
        storage = LocalLibraryStorage(root: self.root)
    }

    func load() async {
        do {
            songs = try await storage.stampHashes()
            if let tagged = try? await storage.refreshDownloadedTags() { songs = tagged }
            customFolders = Set(await storage.readManagedFolders())
            duplicateReplacements = await storage.readDuplicateReplacements()
            ready = true
        }
        catch { notice = "No se pudo leer la biblioteca local: \(error.localizedDescription)" }
    }

    @discardableResult
    func importFiles(_ urls: [URL], into folder: String? = nil) async -> [String] {
        guard !importing && !saving else { return [] }
        importing = true
        notice = nil
        let originalCount = songs.count
        defer { importing = false }
        do {
            let report = try await storage.importFiles(urls, into: folder)
            songs = report.songs
            let count = songs.count - originalCount
            notice = "\(count) canciones importadas." + (report.failures.isEmpty ? "" : "\n" + report.failures.joined(separator: "\n"))
            if report.skipped > 0 { notice = (notice ?? "") + "\n\(report.skipped) canciones ya importadas; se han evitado los duplicados." }
            return report.playlistFolders
        } catch { notice = error.localizedDescription; return [] }
    }

    func previewDeletions(_ shas: Set<String>) async -> DeletionPlan {
        (try? await storage.previewTombstones(shas)) ?? DeletionPlan(shas: shas)
    }

    /// Borra exactamente las canciones del plan mostrado (y solo si siguen intactas).
    @discardableResult
    func applyDeletions(_ plan: DeletionPlan) async -> LocalLibraryStorage.TombstoneReport {
        guard !importing && !saving, !plan.isEmpty else { return .init() }
        saving = true
        defer { saving = false }
        do {
            let report = try await storage.applyTombstones(plan.shas, only: plan.itemIds)
            if !report.deleted.isEmpty { songs = try await storage.read() }
            return report
        } catch { notice = error.localizedDescription; return .init() }
    }

    @discardableResult
    func applyTombstones(_ shas: Set<String>) async -> LocalLibraryStorage.TombstoneReport {
        guard !importing && !saving else { return .init() }
        saving = true
        defer { saving = false }
        do {
            let report = try await storage.applyTombstones(shas)
            if !report.deleted.isEmpty { songs = try await storage.read() }
            if !report.keptModified.isEmpty { notice = "\(report.keptModified.count) canciones borradas en el servidor se han conservado porque las modificaste aquí." }
            return report
        } catch { notice = error.localizedDescription; return .init() }
    }

    func setHidden(_ id: String, hidden: Bool) async {
        guard !importing && !saving, let index = songs.firstIndex(where: { $0.id == id }) else { return }
        saving = true
        defer { saving = false }
        var updated = songs
        updated[index].hidden = hidden
        do { try await storage.save(updated); songs = updated }
        catch { notice = error.localizedDescription }
    }

    func playable(_ song: LocalSong) -> PlaybackSong {
        if let path = song.cloudPath, let base = song.cloudServer.flatMap({ URL(string: $0) }) {
            let track = WaveTrack(name: song.name, artist: song.artist, duration: song.duration, relPath: path, filename: song.originalFilename ?? song.file)
            return PlaybackSong(track: track, url: root.appendingPathComponent(song.file), source: "local", identity: base.absoluteString + path, serverBase: base, sha256: song.syncedHash ?? song.cloudHash ?? song.contentHash)
        }
        return PlaybackSong(track: song.track, url: root.appendingPathComponent(song.file), source: "local", identity: "local:" + song.id, sha256: song.syncedHash ?? song.contentHash)
    }

    /// Copia local de una pista del servidor: misma ruta en ese servidor, o mismo hash. Sin red.
    /// Si el servidor indica un hash y la copia tiene otro, no se usa.
    func localCopy(of track: WaveTrack, base: URL, serverHash: String? = nil) -> PlaybackSong? {
        let server = base.absoluteString
        let match = songs.first { $0.cloudServer == server && $0.cloudPath == track.id }
            ?? serverHash.flatMap { hash in songs.first { $0.cloudHash == hash || $0.syncedHash == hash || $0.contentHash == hash } }
        guard let match else { return nil }
        if let serverHash, let have = match.syncedHash ?? match.cloudHash ?? match.contentHash, have != serverHash { return nil }
        var song = match
        song.cloudServer = server
        song.cloudPath = track.id
        return playable(song)
    }

    /// Para reproducir una pista del servidor: la copia del iPhone si existe; si no, la del servidor (necesita conexión).
    func song(for track: WaveTrack, api: WaveAPI) throws -> PlaybackSong {
        if let copy = localCopy(of: track, base: api.base), let url = copy.url, FileManager.default.fileExists(atPath: url.path) { return copy }
        let server = try PlaybackSong.server(track, api: api)
        if let file = sessionCopy(track.relPath) {
            return PlaybackSong(track: track, url: file, source: "local", identity: server.identity, coverURL: server.coverURL, serverBase: api.base)
        }
        return server
    }

    /// Canción de sesión descargada en `Music/<ruta>` (la ruta del servidor es la misma).
    func sessionCopy(_ path: String) -> URL? {
        guard SessionIndex.contains(path) else { return nil }
        let file = root.appendingPathComponent("Music/" + path)
        return FileManager.default.fileExists(atPath: file.path) ? file : nil
    }

    func liked(_ song: LocalSong, in preferences: LibraryPreferences) -> Bool { preferences.liked(playable(song).id) }

    // Single source of truth for "which songs live under this folder": Descubre, las
    // playlists y el filtro de favoritos deben coincidir siempre en este cálculo.
    func songs(in folder: String?, recursive: Bool, advanced: Bool = false) -> [LocalSong] {
        songs.filter { song in
            let matchesFolder = folder.map { song.folder == $0 || (recursive && song.folder.hasPrefix($0 + "/")) } ?? true
            return matchesFolder && (advanced || !song.hidden)
        }
    }

    func createFolder(_ folder: String) async throws {
        guard !saving && !importing else { throw WaveAPI.Failure(message: "La biblioteca está ocupada. Inténtalo de nuevo.") }
        saving = true
        defer { saving = false }
        customFolders = Set(try await storage.createManagedFolder(folder))
    }

    func removeFolders(_ folders: Set<String>) async throws {
        guard !saving && !importing else { throw WaveAPI.Failure(message: "La biblioteca está ocupada. Inténtalo de nuevo.") }
        saving = true
        defer { saving = false }
        customFolders = Set(try await storage.removeManagedFolders(folders))
    }

    func transfer(_ song: PlaybackSong, to folder: String, copy: Bool = false, cloudPath: String? = nil) async throws {
        guard !saving && !importing, WaveAPI.safePath(folder),
              let localSong = songs.first(where: { playable($0).id == song.id }) else {
            throw WaveAPI.Failure(message: "La canción local no está disponible.")
        }
        saving = true
        defer { saving = false }
        let updated = try await storage.transfer(id: localSong.id, to: folder, copy: copy, cloudPath: copy ? nil : cloudPath)
        songs = updated
        customFolders = Set(await storage.readManagedFolders())
    }

    func reorder(_ paths: [String]) async {
        guard !importing && !saving, Set(paths).count == paths.count else { return }
        saving = true
        defer { saving = false }
        let wanted = Set(paths)
        let byID = Dictionary(songs.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let reordered = paths.compactMap { byID[$0] }
        guard reordered.count == paths.count else { return }
        var iterator = reordered.makeIterator()
        let updated = songs.map { song in wanted.contains(song.id) ? (iterator.next() ?? song) : song }
        do { try await storage.save(updated); songs = updated }
        catch { notice = error.localizedDescription }
    }
}

extension LocalLibraryStorage {
    struct DownloadUndo: Codable { let expires: Date; let before: [LocalSong]; let afterHash: String }
    func cloudDownload(_ api: WaveAPI, folder: String? = nil, selectedPaths: Set<String>? = nil) async throws -> [LocalSong] {
        let manifest: CloudManifest = try await api.get(["api", "cloud", "manifest"])
        let before = try read()
        func inScope(_ path: String) -> Bool { folder.map { path.hasPrefix($0 + "/") } ?? true }
        func selected(_ path: String) -> Bool { selectedPaths.map { $0.contains(path) } ?? inScope(path) }
        let selective = selectedPaths != nil
        var updated = selective ? before : before.filter { $0.cloudServer != api.base.absoluteString || !inScope($0.cloudPath ?? "") }
        let previous = Dictionary(before.filter { $0.cloudServer == api.base.absoluteString }.compactMap { song in song.cloudPath.map { ($0, song) } }, uniquingKeysWith: { first, _ in first })
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        for track in manifest.tracks where selected(track.path) {
            try Task.checkCancellation()
            if let song = previous[track.path], song.cloudHash == track.hash,
               FileManager.default.fileExists(atPath: root.appendingPathComponent(song.file).path) {
                if !selective { updated.append(song) }
                continue
            }
            if selective { updated.removeAll { $0.cloudServer == api.base.absoluteString && $0.cloudPath == track.path } }
            let downloaded = try await api.cloudDownload(track)
            guard try fingerprint(downloaded) == track.hash else { throw WaveAPI.Failure(message: "La descarga no supera la verificación.") }
            let id = UUID().uuidString
            let ext = (track.path as NSString).pathExtension
            let file = id + "." + ext
            let destination = root.appendingPathComponent(file)
            try FileManager.default.moveItem(at: downloaded, to: destination)
            let asset = AVURLAsset(url: destination)
            let seconds = (try? await asset.load(.duration).seconds) ?? 0
            let folder = (track.path as NSString).deletingLastPathComponent
            let name = (track.path as NSString).lastPathComponent
            let tags = await Self.tags(asset)
            updated.append(LocalSong(id: id, file: file, folder: folder, name: tags.title ?? (name as NSString).deletingPathExtension, artist: tags.artist ?? folder, duration: seconds.isFinite ? seconds : 0, originalFilename: name, cloudPath: track.path, cloudServer: api.base.absoluteString, cloudHash: track.hash, hidden: previous[track.path]?.hidden ?? false))
        }
        let after = try JSONEncoder().encode(updated)
        let undo = DownloadUndo(expires: Date().addingTimeInterval(1800), before: before, afterHash: SHA256.hash(data: after).map { String(format: "%02x", $0) }.joined())
        try JSONEncoder().encode(undo).write(to: root.appendingPathComponent("cloud-download-undo.json"), options: .atomic)
        try after.write(to: root.appendingPathComponent("library.json"), options: .atomic)
        return updated
    }
    func undoCloudDownload() throws -> [LocalSong] {
        let file = root.appendingPathComponent("cloud-download-undo.json")
        let undo = try JSONDecoder().decode(DownloadUndo.self, from: Data(contentsOf: file))
        guard Date() <= undo.expires else { throw WaveAPI.Failure(message: "El plazo de 30 minutos ha terminado.") }
        let data = try Data(contentsOf: root.appendingPathComponent("library.json"))
        let hash = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        guard hash == undo.afterHash else { throw WaveAPI.Failure(message: "Hay cambios locales posteriores; no se pueden sobrescribir al deshacer.") }
        try save(undo.before); try FileManager.default.removeItem(at: file)
        return undo.before
    }
}
extension LocalLibrary {
    func publishCloud(_ api: WaveAPI, preferences: LibraryPreferences, selectedIDs: Set<String>? = nil) async throws {
        guard !saving && !importing else { throw WaveAPI.Failure(message: "Ya se está actualizando la biblioteca.") }
        if let selectedIDs, !songs.contains(where: { selectedIDs.contains($0.id) }) { throw WaveAPI.Failure(message: "Selecciona al menos una canción local para subir.") }
        saving = true; defer { saving = false }
        struct Session: Decodable { let id: String }
        let session: Session = try await api.cloudRequest(["api", "cloud", "upload"])
        let manifest: CloudManifest = try await api.get(["api", "cloud", "manifest"])
        let remote = Dictionary(manifest.tracks.map { ($0.path, $0.hash) }, uniquingKeysWith: { first, _ in first })
        var changed = 0
        var updated = songs
        for index in updated.indices {
            guard selectedIDs.map({ $0.contains(updated[index].id) }) ?? true else { continue }
            let song = updated[index]
            let path = song.cloudPath ?? song.folder + "/" + (song.originalFilename ?? song.file)
            let hash = try await storage.fingerprint(root.appendingPathComponent(song.file))
            if remote[path] != hash {
                try await api.cloudUpload(path: path, file: root.appendingPathComponent(song.file), operation: session.id)
                changed += 1
            }
            updated[index].cloudPath = path
            updated[index].cloudServer = api.base.absoluteString
            updated[index].cloudHash = hash
        }
        if changed > 0 { let _: CloudOperation = try await api.cloudRequest(["api", "cloud", "upload", session.id, "commit"]) }
        for song in updated where preferences.liked("local:" + song.id) {
            if let path = song.cloudPath { try await api.setLike(path, liked: true) }
        }
        try await storage.save(updated); songs = updated
        await preferences.linkCloudFavorites(updated)
        await preferences.synchronizeServer(api)
        notice = "Carpetas guardadas en el servidor y la nube. Puedes deshacer durante 30 minutos."
    }
    func downloadCloud(_ api: WaveAPI, folder: String? = nil, selectedPaths: Set<String>? = nil) async throws {
        guard !saving && !importing else { throw WaveAPI.Failure(message: "Ya se está actualizando la biblioteca.") }
        saving = true; defer { saving = false }; songs = try await storage.cloudDownload(api, folder: folder, selectedPaths: selectedPaths)
    }
    func undoCloudDownload() async throws {
        guard !saving && !importing else { throw WaveAPI.Failure(message: "Ya se está actualizando la biblioteca.") }
        saving = true; defer { saving = false }; songs = try await storage.undoCloudDownload()
    }
}

extension LocalLibrary {
    func relocate(_ song: PlaybackSong, folder: String, cloudPath: String? = nil) async throws {
        try await transfer(song, to: folder, copy: false, cloudPath: cloudPath)
    }
}

extension LocalLibraryStorage {
    // Plain stat, no hashing — safe to recompute every time the storage
    // screen appears instead of caching, unlike fingerprint().
    func storageSizes(for songs: [LocalSong]) async -> [String: Int64] {
        let root = self.root
        return await withTaskGroup(of: (String, Int64).self, returning: [String: Int64].self) { group in
            var iterator = songs.makeIterator()
            for _ in 0..<min(8, songs.count) {
                guard let song = iterator.next() else { break }
                let id = song.id, file = root.appendingPathComponent(song.file)
                group.addTask {
                    let values = try? file.resourceValues(forKeys: [.fileSizeKey])
                    return (id, Int64(values?.fileSize ?? 0))
                }
            }
            var sizes: [String: Int64] = [:]
            while let (id, size) = await group.next() {
                sizes[id] = size
                if let song = iterator.next() {
                    let id = song.id, file = root.appendingPathComponent(song.file)
                    group.addTask {
                        let values = try? file.resourceValues(forKeys: [.fileSizeKey])
                        return (id, Int64(values?.fileSize ?? 0))
                    }
                }
            }
            return sizes
        }
    }

    func delete(ids: Set<String>) async throws -> [LocalSong] {
        var songs = try read()
        let files = songs.filter { ids.contains($0.id) }.map { root.appendingPathComponent($0.file) }
        await withTaskGroup(of: Void.self) { group in
            var iterator = files.makeIterator()
            for _ in 0..<min(8, files.count) {
                guard let file = iterator.next() else { break }
                group.addTask { _ = try? FileManager.default.removeItem(at: file) }
            }
            while await group.next() != nil {
                if let file = iterator.next() {
                    group.addTask { _ = try? FileManager.default.removeItem(at: file) }
                }
            }
        }
        songs.removeAll { ids.contains($0.id) }
        try save(songs)
        return songs
    }
}

extension LocalLibrary {
    func storageSizes(for songs: [LocalSong]) async -> [String: Int64] {
        await storage.storageSizes(for: songs)
    }

    func storageSizes() async -> [String: Int64] { await storage.storageSizes(for: songs) }

    func delete(_ ids: Set<String>) async {
        guard !importing && !saving else { return }
        saving = true
        defer { saving = false }
        do { songs = try await storage.delete(ids: ids) }
        catch { notice = error.localizedDescription }
    }
}
