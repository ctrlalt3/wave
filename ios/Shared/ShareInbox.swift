import Foundation

/// Carpetas de destino que la app publica para la extensión de compartir.
struct ShareDestinations: Codable, Equatable {
    struct Folder: Codable, Equatable { let path: String; let label: String }
    var library: [String]
    var session: [Folder]
    var last: String

    static let sessionRoot = "sesion"

    /// Etiqueta de una carpeta de sesión: sin `sesion/` y con « › » entre niveles.
    static func label(_ folder: String) -> String {
        folder.hasPrefix(sessionRoot + "/") ? folder.dropFirst(sessionRoot.count + 1).replacingOccurrences(of: "/", with: " › ") : folder
    }

    /// Lo publicado por la app más las carpetas que da el servidor. La raíz `sesion` nunca es destino.
    func merged(folders: [String], sessionFolders: [String]) -> ShareDestinations {
        let prefix = Self.sessionRoot + "/"
        let byName = { (a: String, b: String) in a.localizedStandardCompare(b) == .orderedAscending }
        let library = Set(library + folders).filter { $0 != Self.sessionRoot && !$0.hasPrefix(prefix) && $0 != "Descargas" }
        var session = Set(self.session.map(\.path))
        for folder in sessionFolders + folders where WaveWidgetBrowserStorage.safePath(folder) {
            var path = folder
            while path.hasPrefix(prefix) { session.insert(path); path = (path as NSString).deletingLastPathComponent }
        }
        return ShareDestinations(library: ["Descargas"] + library.sorted(by: byName),
                                 session: session.sorted(by: byName).map { Folder(path: $0, label: Self.label($0)) }, last: last)
    }
}

/// Descarga pedida desde la extensión; la app la recoge y sigue su progreso.
struct SharedJob: Codable, Equatable {
    let job: String
    let url: String
    let folder: String
    let date: Date
}

/// Buzón en el contenedor del grupo entre la extensión de compartir y la app.
enum ShareInbox {
    static var root: URL? { WaveWidgetStore.container?.appendingPathComponent("share", isDirectory: true) }
    /// Pasado este tiempo el servidor ya no sigue con el trabajo.
    static let maxAge: TimeInterval = 2 * 60 * 60

    static func destinations(root: URL? = root) -> ShareDestinations? {
        guard let root, let data = try? Data(contentsOf: root.appendingPathComponent("destinations.json")) else { return nil }
        return try? JSONDecoder().decode(ShareDestinations.self, from: data)
    }

    static func publish(_ value: ShareDestinations, root: URL? = root) {
        guard let root, destinations(root: root) != value else { return }
        try? write(value, to: root.appendingPathComponent("destinations.json"))
    }

    static func add(_ job: SharedJob, root: URL? = root) throws {
        guard let root else { throw DownloadLink.Failure(message: "No se pudo guardar el trabajo para Wave.") }
        try coordinate(root.appendingPathComponent("jobs.json")) { file in
            try write(read(file) + [job], to: file)
        }
    }

    /// La extensión ya enseñó el resultado: la app no tiene que seguirlo ni avisar.
    static func remove(job: String, root: URL? = root) {
        guard let root else { return }
        try? coordinate(root.appendingPathComponent("jobs.json")) { file in
            let jobs = read(file)
            if jobs.contains(where: { $0.job == job }) { try write(jobs.filter { $0.job != job }, to: file) }
        }
    }

    /// Aviso entre procesos de que hay un trabajo nuevo en el buzón (la app puede estar viva con música).
    static let notification = "app.wave.music.share.job"

    static func announce() {
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(notification as CFString), nil, nil, true)
    }

    /// Devuelve los trabajos pendientes y vacía el buzón. Descarta los de más de 2 h.
    static func take(now: Date = Date(), root: URL? = root) -> [SharedJob] {
        guard let root else { return [] }
        var jobs: [SharedJob] = []
        try? coordinate(root.appendingPathComponent("jobs.json")) { file in
            jobs = read(file)
            if !jobs.isEmpty { try FileManager.default.removeItem(at: file) }
        }
        return jobs.filter { now.timeIntervalSince($0.date) < maxAge }
    }

    private static func read(_ file: URL) -> [SharedJob] {
        guard let data = try? Data(contentsOf: file) else { return [] }
        return (try? JSONDecoder().decode([SharedJob].self, from: data)) ?? []
    }

    private static func write<T: Encodable>(_ value: T, to file: URL) throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(value).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    /// La extensión y la app pueden tocar el buzón a la vez.
    private static func coordinate(_ file: URL, _ action: (URL) throws -> Void) throws {
        var coordination: NSError?
        var failure: Error?
        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: file, options: [], error: &coordination) { url in
            do { try action(url) } catch { failure = error }
        }
        if let error = coordination ?? failure { throw error }
    }
}

/// Servidor y token que la app comparte con sus extensiones, como el widget.
enum ShareServer {
    static let unauthorized = "El servidor no reconoce este iPhone. Vuelve a conectarlo en Ajustes de Wave."

    /// Petición a `api/...`, con el token si lo hay (como la app: sin alta, decide el servidor y responde 401). nil sin servidor.
    static func request(_ path: [String], timeout: TimeInterval = 25) -> URLRequest? {
        guard let base = WaveWidgetBrowserStorage.serverURL() else { return nil }
        let url = path.reduce(base.appendingPathComponent("api")) { $0.appendingPathComponent($1) }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
        if let host = base.host, let token = WaveKeychain.token(host: host) { request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        return request
    }
}

extension DownloadStatus {
    /// Estado con el servidor compartido; nil si ya no conoce el trabajo. Sin servidor cuenta como corte de red.
    static func fetch(_ job: String) async throws -> DownloadStatus? {
        guard let request = ShareServer.request(["status", job]) else { throw URLError(.cannotConnectToHost) }
        let (data, response) = try await URLSession.shared.data(for: request)
        switch (response as? HTTPURLResponse)?.statusCode {
        case 200: return try JSONDecoder().decode(DownloadStatus.self, from: data)
        case 404: return nil
        case 401: throw DownloadLink.Failure(message: ShareServer.unauthorized)
        default: throw URLError(.badServerResponse)
        }
    }
}
