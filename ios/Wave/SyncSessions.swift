import AVFoundation
import CryptoKit
import Foundation

/// Operaciones de las carpetas de sesión sobre el motor de sync. Los archivos viven en
/// `Music/sesion/…`, con las mismas carpetas y nombres que en el Mac.
extension SyncCoordinator {
    var sessionTrash: SessionTrash { SessionTrash(directory: libraryRoot.appendingPathComponent(".session-trash", isDirectory: true)) }

    func sessionURL(_ path: String) -> URL { libraryRoot.appendingPathComponent("Music/" + path) }

    /// Copia en el iPhone: la de esa ruta o la de otra con el mismo contenido.
    func sessionCopy(_ path: String) -> URL? {
        guard let file = session.file(at: path) else { return nil }
        let own = sessionURL(path)
        if FileManager.default.fileExists(atPath: own.path) { return own }
        let aliases = [session.files, session.deleted].joined().lazy.filter { $0.value.sha == file.sha }
        return aliases.map { self.sessionURL($0.key) }.first { FileManager.default.fileExists(atPath: $0.path) }
    }

    /// Título y artista de las etiquetas del archivo (vía la biblioteca local, por hash); si no se conocen, el nombre de archivo.
    func sessionTitleArtist(_ path: String) -> (name: String, artist: String) {
        let stem = (SessionIndex.name(path) as NSString).deletingPathExtension
        let folder = SessionIndex.name((path as NSString).deletingLastPathComponent)
        if let sha = session.file(at: path)?.sha ?? session.deleted[path]?.sha, let tags = SessionTags.lookup(sha, root: libraryRoot) {
            return (tags.name.isEmpty ? stem : tags.name, tags.artist)
        }
        return WaveTrack.splitFilledArtist(name: stem, artist: folder, folder: folder)
    }

    /// Del iPhone si está descargada (en Music/ o en la biblioteca local, por sha); si no, desde el servidor cuando hay conexión.
    func sessionSong(_ path: String, library: LocalLibrary? = nil) -> PlaybackSong? {
        guard let file = session.file(at: path) else { return nil }
        let name = SessionIndex.name(path)
        let (title, by) = sessionTitleArtist(path)
        let track = WaveTrack(name: title, artist: by, duration: file.duration, relPath: path, filename: name)
        if let url = sessionCopy(path) {
            return PlaybackSong(track: track, url: url, source: "local", identity: "session:" + path, sha256: file.sha)
        }
        if let library, let copy = library.localCopy(of: track, base: api?.base ?? URL(fileURLWithPath: "/"), serverHash: file.sha),
           let url = copy.url, FileManager.default.fileExists(atPath: url.path) {
            return PlaybackSong(track: track, url: url, source: "local", identity: "session:" + path, sha256: file.sha)
        }
        guard session.files[path] != nil, let api, let url = try? api.audioURL(track) else { return nil }
        return PlaybackSong(track: track, url: url, source: "server", identity: "session:" + path, coverURL: api.artworkURL(for: track), serverBase: api.base, sha256: file.sha)
    }

    // MARK: Sin conexión por subcarpeta

    /// Una carpeta está sin conexión si lo está ella o alguna de las que la contienen.
    func isOffline(_ folder: String) -> Bool {
        let parts = folder.split(separator: "/")
        return parts.indices.contains { mode(parts[...$0].joined(separator: "/")) == .offline }
    }

    /// Rutas que faltan por descargar según las carpetas marcadas. Bajo demanda por defecto: nada.
    func sessionDownloadsNeeded() -> [String] {
        var seen = Set<String>()
        return session.files.keys.sorted().filter { path in
            let folder = (path as NSString).deletingLastPathComponent
            return !session.uploads.contains(path) && isOffline(folder) && sessionCopy(path) == nil && seen.insert(session.files[path]!.sha).inserted
        }
    }

    /// Solo se llama cuando el usuario lo pide: sincronizar nunca descarga por su cuenta.
    func downloadSessionFiles() { download(sessionDownloadsNeeded()) }

    func download(_ paths: [String]) {
        guard !paths.isEmpty else { return }
        startDownloader()
        for path in paths {
            guard let file = session.files[path] else { continue }
            downloader?.enqueue(sha256: file.sha, size: file.size > 0 ? file.size : nil, destination: "Music/" + path)
        }
    }

    // MARK: Cambios del servidor

    func applySession(_ changes: [SyncChange], resync: Bool) async {
        let hidden = Set(await engine.pending.compactMap { op -> String? in
            guard op.type == "track.path.delete", case .string(let path)? = op.payload["path"] else { return nil }
            return path
        })
        if resync { session.reset() }
        for change in changes {
            for replaced in session.apply(change, hidden: hidden) { setAside(replaced) }
        }
        saveSession()
    }

    /// El contenido de una ruta cambió: la copia anterior se renombra y espera confirmación, no se pisa.
    private func setAside(_ replaced: SessionIndex.Replaced) {
        let current = sessionURL(replaced.path)
        guard FileManager.default.fileExists(atPath: current.path) else { return }
        let path = SessionIndex.freePath(replaced.path, suffix: { " (anterior\($0 == 1 ? "" : " \($0)"))" }) {
            session.file(at: $0) != nil || FileManager.default.fileExists(atPath: sessionURL($0).path)
        }
        guard (try? FileManager.default.moveItem(at: current, to: sessionURL(path))) != nil else { return }
        session.deleted[path] = replaced.old
    }

    // MARK: Borrados y papelera

    /// Borrado pedido en este iPhone, ya confirmado. Se envía al servidor ruta a ruta.
    func deleteFromSession(_ path: String) async throws {
        guard let file = session.files[path] else { return }
        let wasUpload = session.uploads.contains(path)
        try sessionTrash.add(path: path, file: file, source: sessionURL(path), wasUpload: wasUpload)
        session.files[path] = nil
        session.uploads.remove(path)
        saveSession()
        if !wasUpload {
            try await engine.enqueue(type: "track.path.delete", entityId: file.sha, payload: ["path": .string(path)])
            await refreshCounts()
            Task { await run(.change) }
        }
    }

    /// Aplica aquí los borrados hechos en otro dispositivo; solo los que se mostraron.
    func confirmSessionDeletes(_ paths: [String]) throws {
        defer { saveSession() }
        for path in paths {
            guard let file = session.deleted[path] else { continue }
            try sessionTrash.add(path: path, file: file, source: sessionURL(path))
            session.deleted[path] = nil
        }
    }

    func restoreFromSessionTrash(_ entry: SessionTrashEntry) async throws {
        // Mismo sufijo que usa el servidor al restaurar sobre una ruta ocupada.
        let path = SessionIndex.freePath(entry.path, suffix: { " (restaurado\($0 == 1 ? "" : " \($0)"))" }) { candidate in
            if let other = session.files[candidate], other.sha != entry.file.sha { return true }
            return FileManager.default.fileExists(atPath: sessionURL(candidate).path)
        }
        try sessionTrash.restore(entry, to: sessionURL(path))
        session.files[path] = entry.file
        session.deleted[path] = nil
        if entry.wasUpload { session.uploads.insert(path) }
        saveSession()
        if !entry.wasUpload {
            try await engine.enqueue(type: "track.restore", entityId: entry.file.sha, payload: [:])
            await refreshCounts()
        }
        Task { await run(.change) }
    }

    // MARK: Importar y subir

    /// Copia canciones o carpetas elegidas en Archivos a `folder` y las deja en cola de subida.
    /// Una carpeta conserva su nombre y subcarpetas, así que también se puede añadir en la raíz. Devuelve los fallos.
    func importIntoSession(_ urls: [URL], folder: String) async -> [String] {
        var failures: [String] = []
        for source in urls {
            let scoped = source.startAccessingSecurityScopedResource()
            defer { if scoped { source.stopAccessingSecurityScopedResource() } }
            do {
                if (try? source.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true {
                    let found = try await LocalLibraryStorage(root: libraryRoot).audioFiles(in: source)
                    failures += found.failures
                    if found.files.isEmpty { failures.append("«\(source.lastPathComponent)» no tiene música.") }
                    for (file, subfolder) in found.files {
                        do { try await importFile(file, into: folder + "/" + subfolder.precomposedStringWithCanonicalMapping) }
                        catch { failures.append("\(file.lastPathComponent): \(error.localizedDescription)") }
                    }
                } else {
                    try await importFile(source, into: folder)
                }
            } catch { failures.append("\(source.lastPathComponent): \(error.localizedDescription)") }
        }
        Task { await run(.change) }
        return failures
    }

    /// Copia canciones de la biblioteca a la carpeta de sesión elegida. Las del servidor se bajan antes.
    /// Devuelve los fallos.
    func addToSession(_ sources: [SessionSource], into destination: String) async -> [String] {
        var failures: [String] = []
        for source in sources {
            let folder = source.subfolder.map { destination + "/" + $0.precomposedStringWithCanonicalMapping } ?? destination
            do {
                let file = source.url.isFileURL ? source.url : try await Self.fetch(source.url)
                defer { if !source.url.isFileURL { try? FileManager.default.removeItem(at: file) } }
                try await importFile(file, into: folder, named: source.name)
            } catch { failures.append("\(source.name): \(error.localizedDescription)") }
        }
        Task { await run(.change) }
        return failures
    }

    private static func fetch(_ url: URL) async throws -> URL {
        guard WaveConnectivity.connected else { throw WaveAPI.Failure(message: WaveConnectivity.offlineMessage) }
        let request = WaveAPI.configured(for: url)?.authorizedRequest(url) ?? URLRequest(url: url)
        let (file, response) = try await URLSession.shared.download(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            try? FileManager.default.removeItem(at: file)
            throw WaveAPI.Failure(message: "El servidor respondió \(status).")
        }
        return file
    }

    private func importFile(_ source: URL, into folder: String, named name: String? = nil) async throws {
        guard SessionIndex.acceptsImport(folder) else { throw WaveAPI.Failure(message: "Elige una carpeta dentro de la sesión.") }
        let staged = try await Task.detached(priority: .userInitiated) { try Self.stage(source) }.value
        defer { try? FileManager.default.removeItem(at: staged.url) }
        var alreadyThere = false
        let requested = folder + "/" + (name ?? source.lastPathComponent).precomposedStringWithCanonicalMapping
        // Mismo nombre y distinto contenido: se conservan los dos.
        let path = SessionIndex.freePath(requested) { candidate in
            if session.files[candidate]?.sha == staged.sha { alreadyThere = true; return false }
            return session.file(at: candidate) != nil || FileManager.default.fileExists(atPath: sessionURL(candidate).path)
        }
        if alreadyThere { return }
        let destination = sessionURL(path)
        try FileManager.default.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
        // Mismo contenido ya en el iPhone (otra carpeta): la carpeta nueva lo enlaza, no guarda otro archivo.
        let twin = [session.files, session.deleted].joined().lazy.filter { $0.value.sha == staged.sha }
            .map { self.sessionURL($0.key) }.first { FileManager.default.fileExists(atPath: $0.path) }
        if let twin, (try? FileManager.default.linkItem(at: twin, to: destination)) != nil {} else {
            try FileManager.default.moveItem(at: staged.url, to: destination)
        }
        let seconds = (try? await AVURLAsset(url: destination).load(.duration).seconds) ?? 0
        session.files[path] = SessionFile(sha: staged.sha, size: staged.size, duration: seconds.isFinite ? max(0, seconds) : 0)
        session.uploads.insert(path)
        saveSession()
    }

    /// Copia a un temporal (coordinada, por si el archivo está en iCloud) y calcula su huella.
    nonisolated private static func stage(_ source: URL) throws -> (url: URL, sha: String, size: Int64) {
        let temporary = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        var coordinationError: NSError?
        var copyError: Error?
        NSFileCoordinator().coordinate(readingItemAt: source, options: [], error: &coordinationError) { readable in
            do { try FileManager.default.copyItem(at: readable, to: temporary) }
            catch { copyError = error }
        }
        if let error = coordinationError ?? copyError { throw error }
        let handle = try FileHandle(forReadingFrom: temporary)
        defer { try? handle.close() }
        var hash = SHA256()
        var size: Int64 = 0
        while true {
            let count = try autoreleasepool { () -> Int in
                let data = try handle.read(upToCount: 1_048_576) ?? Data()
                hash.update(data: data)
                return data.count
            }
            if count == 0 { break }
            size += Int64(count)
        }
        return (temporary, hash.finalize().map { String(format: "%02x", $0) }.joined(), size)
    }

    func uploadSessionFiles(_ client: SyncClient) async throws {
        for path in session.uploads.sorted() {
            guard let file = session.files[path], FileManager.default.fileExists(atPath: sessionURL(path).path) else {
                session.uploads.remove(path)
                session.files[path] = nil
                saveSession()
                continue
            }
            let result: SyncClient.UploadSession
            do { result = try await client.upload(file: sessionURL(path), sha256: file.sha, path: path) }
            catch SyncError.http(let code) where [400, 413, 422].contains(code) {
                sessionNotice = "El servidor no aceptó «\(SessionIndex.name(path))». Sigue guardada en este iPhone."
                continue
            }
            // El servidor puede añadir un sufijo si ya había otro archivo con ese nombre.
            let final = result.path.flatMap { SessionIndex.contains($0) ? $0 : nil } ?? path
            guard session.uploads.contains(path) else {
                // Se borró mientras subía.
                try await engine.enqueue(type: "track.path.delete", entityId: file.sha, payload: ["path": .string(final)])
                continue
            }
            if final != path {
                try? FileManager.default.moveItem(at: sessionURL(path), to: sessionURL(final))
                session.files[path] = nil
                session.files[final] = file
            }
            session.uploads.remove(path)
            saveSession()
        }
    }
}

/// Etiquetas (título, artista) de library.json por hash de contenido; se relee solo si cambia el archivo.
@MainActor
enum SessionTags {
    private static var cache: (stamp: Date, tags: [String: (name: String, artist: String)])?

    static func lookup(_ sha: String, root: URL) -> (name: String, artist: String)? {
        let url = root.appendingPathComponent("library.json")
        let stamp = ((try? FileManager.default.attributesOfItem(atPath: url.path))?[.modificationDate] as? Date) ?? .distantPast
        if cache?.stamp != stamp {
            let songs = (try? JSONDecoder().decode([LocalSong].self, from: Data(contentsOf: url))) ?? []
            var tags: [String: (name: String, artist: String)] = [:]
            for song in songs {
                guard let hash = song.contentHash, !song.artist.isEmpty, song.artist != "Música local", song.artist != song.folder else { continue }
                tags[hash] = tags[hash] ?? (song.name, song.artist)
            }
            cache = (stamp, tags)
        }
        return cache?.tags[sha]
    }
}
