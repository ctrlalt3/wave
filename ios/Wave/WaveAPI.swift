import Foundation

// The connection switch blocks catalog, library, upload and download requests.
// Explicit like mutations remain available so hearts can sync in offline mode.
// Backed by UserDefaults so @AppStorage("wave.connected") in views stays in
// sync with what actors and background tasks read. WaveApp.init() resets this
// to false on every launch: Wave never depends on the server unless the user
// explicitly reconnects this session.
enum WaveConnectivity {
    static let key = "wave.connected"
    static var connected: Bool {
        get { UserDefaults.standard.bool(forKey: key) }
        set { UserDefaults.standard.set(newValue, forKey: key) }
    }
    static let offlineMessage = "Wave está desconectado. Activa la conexión en Ajustes para sincronizar con el servidor."
}

struct WaveFolder: Decodable, Identifiable {
    let name: String
    let count: Int
    var coverUrl: String? = nil
    var id: String { name }
}

struct WaveTrack: Decodable, Identifiable {
    let name: String
    let artist: String
    let duration: Double
    let relPath: String
    let filename: String
    var coverUrl: String? = nil
    var id: String { relPath }

    /// Si el artista es de relleno (vacío, la carpeta o «Música local») y el nombre es «Artista - Título», los separa.
    static func splitFilledArtist(name: String, artist: String, folder: String) -> (name: String, artist: String) {
        let last = folder.split(separator: "/").last.map(String.init) ?? ""
        let filler = artist.isEmpty || artist == folder || artist == last || artist == "Música local"
        guard filler, let range = name.range(of: " - ") else { return (name, artist) }
        let head = name[..<range.lowerBound].trimmingCharacters(in: .whitespaces)
        let tail = name[range.upperBound...].trimmingCharacters(in: .whitespaces)
        return head.isEmpty || tail.isEmpty ? (name, artist) : (tail, head)
    }
}

struct LibraryState: Decodable {
    let hidden: [String]
    let orders: [String: [String]]
}

struct ServerContents {
    let tracks: [WaveTrack]
    let state: LibraryState
}

struct WaveAPI {
    let base: URL
    let session: URLSession
    let token: String?

    init(server: String, session: URLSession = .shared, token: String? = nil) throws {
        var text = server.trimmingCharacters(in: .whitespacesAndNewlines)
        // «https://https://host» al pegar sobre el prefijo: se queda el último esquema.
        while let first = text.range(of: "://"), let next = text[first.upperBound...].range(of: "://"),
              ["http", "https"].contains(text[first.upperBound..<next.lowerBound].lowercased()) {
            text = String(text[first.upperBound...])
        }
        guard var parts = URLComponents(string: text),
              let host = parts.host, !host.isEmpty,
              parts.scheme == "https" || (parts.scheme == "http" && WaveServer.allowsInsecure(host: host)),
              parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil else {
            throw Failure(message: "Introduce una dirección HTTPS válida (http solo en red local), sin credenciales ni parámetros.")
        }
        if !parts.path.hasSuffix("/") { parts.path += "/" }
        guard let url = parts.url else { throw Failure(message: "Dirección no válida.") }
        base = url
        self.session = session
        self.token = token ?? WaveKeychain.migratedToken(host: host)
    }

    static func safePath(_ path: String) -> Bool {
        !path.isEmpty && !path.hasPrefix("/") && !path.contains("\\") &&
        !path.split(separator: "/", omittingEmptySubsequences: false).contains(where: { $0 == ".." || $0 == "." || $0.isEmpty })
    }

    func url(_ components: [String]) -> URL {
        components.reduce(base) { $0.appendingPathComponent($1) }
    }

    func audioURL(_ track: WaveTrack) throws -> URL {
        guard Self.safePath(track.relPath) else { throw Failure(message: "Ruta de audio no válida.") }
        return url(["music"] + track.relPath.split(separator: "/").map(String.init))
    }

    func artworkURL(_ path: String?) -> URL? {
        let prefix = "/api/artwork/"
        guard let path, path.hasPrefix(prefix), !path.contains("?"), !path.contains("#"), let decoded = path.removingPercentEncoding else { return nil }
        let relative = String(decoded.dropFirst(prefix.count))
        guard Self.safePath(relative) else { return nil }
        return url(["api", "artwork"] + relative.split(separator: "/").map(String.init))
    }

    func artworkURL(for track: WaveTrack) -> URL? {
        if let path = track.coverUrl { return artworkURL(path) }
        guard Self.safePath(track.relPath) else { return nil }
        return url(["api", "artwork"] + track.relPath.split(separator: "/").map(String.init))
    }

    func get<T: Decodable>(_ components: [String]) async throws -> T {
        try await request(components)
    }

    func post<T: Decodable>(_ components: [String]) async throws -> T {
        try await request(components, method: "POST")
    }

    private func request<T: Decodable>(_ components: [String], method: String = "GET", body: [String: Any]? = nil) async throws -> T {
        let isLikeMutation = components == ["api", "like"] && method == "POST"
        guard WaveConnectivity.connected || isLikeMutation else { throw Failure(message: WaveConnectivity.offlineMessage) }
        var request = authorizedRequest(url(components))
        request.timeoutInterval = components.starts(with: ["api", "cloud"]) ? 300 : 25
        // Hearts are shared mutable state; a cached read can undo a new save
        // when a folder synchronizes after returning from Discover.
        if components.first == "api" {
            request.cachePolicy = .reloadIgnoringLocalCacheData
            request.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
        }
        request.httpMethod = method
        if let body {
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await session.data(for: request)
        if (response as? HTTPURLResponse)?.statusCode == 401 { throw Self.unauthorized }
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
              http.value(forHTTPHeaderField: "Content-Type")?.contains("application/json") == true else {
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            throw Failure(message: "No se pudo conectar con Wave en \(base.host ?? "servidor") (HTTP \(code)). Revisa la dirección HTTPS y vuelve a intentarlo.")
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    func folders() async throws -> [WaveFolder] {
        let values: [WaveFolder] = try await get(["api", "folders"])
        return values.filter { Self.safePath($0.name) }
    }

    func tracks(folder: String) async throws -> [WaveTrack] {
        let contents = try await contents(folder: folder)
        let hidden = Set(contents.state.hidden)
        return contents.tracks.filter { !hidden.contains($0.id) }
    }

    func contents(folder: String) async throws -> ServerContents {
        guard Self.safePath(folder) else { throw Failure(message: "Carpeta no válida.") }
        async let tracks: [WaveTrack] = get(["api", "folder", folder, "tracks"])
        async let state: LibraryState = get(["api", "desktop", "state"])
        let (values, organization) = try await (tracks, state)
        return ServerContents(tracks: ordered(values.filter { Self.safePath($0.relPath) && $0.relPath.hasPrefix(folder + "/") }, state: organization, scope: folder), state: organization)
    }

    func allContents() async throws -> ServerContents {
        let folders = try await folders()
        async let state: LibraryState = get(["api", "desktop", "state"])
        let values = try await withThrowingTaskGroup(of: [WaveTrack].self) { group in
            var iterator = folders.makeIterator()
            for _ in 0..<min(3, folders.count) {
                if let folder = iterator.next() { group.addTask { try await self.rawTracks(folder: folder.name) } }
            }
            var result: [WaveTrack] = []
            for try await tracks in group {
                result.append(contentsOf: tracks)
                if let folder = iterator.next() { group.addTask { try await self.rawTracks(folder: folder.name) } }
            }
            return result
        }
        let organization = try await state
        return ServerContents(tracks: ordered(values, state: organization, scope: "*"), state: organization)
    }

    private func rawTracks(folder: String) async throws -> [WaveTrack] {
        let values: [WaveTrack] = try await get(["api", "folder", folder, "tracks"])
        return values.filter { Self.safePath($0.relPath) && $0.relPath.hasPrefix(folder + "/") }
    }

    private func ordered(_ values: [WaveTrack], state: LibraryState, scope: String) -> [WaveTrack] {
        let order = state.orders[scope] ?? []
        let ranks = Dictionary(order.enumerated().map { ($0.element, $0.offset) }, uniquingKeysWith: min)
        return values.sorted {
                let left = ranks[$0.id] ?? Int.max, right = ranks[$1.id] ?? Int.max
                return left == right ? $0.name.localizedStandardCompare($1.name) == .orderedAscending : left < right
            }
    }

    func setHidden(_ path: String, hidden: Bool) async throws -> LibraryState {
        guard Self.safePath(path) else { throw Failure(message: "Ruta no válida.") }
        return try await request(["api", "desktop", "state"], method: "POST", body: ["action": "hidden", "paths": [path], "hidden": hidden])
    }

    func saveOrder(scope: String, paths: [String]) async throws -> LibraryState {
        guard (scope == "*" || Self.safePath(scope)), paths.allSatisfy(Self.safePath), Set(paths).count == paths.count else {
            throw Failure(message: "Orden no válido.")
        }
        return try await request(["api", "desktop", "state"], method: "POST", body: ["action": "order", "scope": scope, "paths": paths])
    }

    struct Failure: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }

    func toggleLike(_ path: String) async throws -> Bool {
        try await changeLike(path, desired: nil)
    }

    func setLike(_ path: String, liked: Bool) async throws {
        let result = try await changeLike(path, desired: liked)
        if result == liked { return }
        // Older Wave servers accept only toggle. Confirm the desired state
        // with one additional change rather than trusting an unconfirmed save.
        let retry = try await changeLike(path, desired: liked)
        guard retry == liked else {
            throw Failure(message: "El servidor no confirmó Me gusta. Vuelve a intentarlo.")
        }
    }
    private func changeLike(_ path: String, desired: Bool?) async throws -> Bool {
        guard Self.safePath(path) else { throw Failure(message: "Ruta no válida.") }
        struct Response: Decodable { let liked: Bool }
        var body: [String: Any] = ["track": path]
        if let desired { body["liked"] = desired }
        let response: Response = try await request(["api", "like"], method: "POST", body: body)
        return response.liked
    }
}
