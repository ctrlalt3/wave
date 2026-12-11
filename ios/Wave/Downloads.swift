import Foundation

/// Descargas por enlace: el servidor baja la música (SoundCloud o Beatport; Spotify vía Beatport) a la carpeta elegida.

enum DownloadLink {
    static let rejection = "Solo se admiten enlaces de SoundCloud, o de una canción o playlist de Beatport o Spotify."

    private static let language = "^(/(intl-)?[a-z]{2})?"
    private static let beatport = language + "/(track/[a-z0-9-]+|playlists/share|library/playlists)/[0-9]+/?$"
    private static let spotify = language + "/(track|playlist)/[A-Za-z0-9]+/?$"

    /// El enlace listo para enviar, o nil si no se admite. Mismas reglas que el servidor (https, host y ruta).
    static func normalize(_ text: String) -> String? {
        var value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty, value.rangeOfCharacter(from: .whitespacesAndNewlines) == nil else { return nil }
        if !value.contains("://") { value = "https://" + value }
        guard let parts = URLComponents(string: value), parts.scheme?.lowercased() == "https",
              parts.user == nil, parts.password == nil, parts.port == nil || parts.port == 443,
              let host = parts.host?.lowercased() else { return nil }
        let path = parts.percentEncodedPath
        let accepted = switch host {
        case "beatport.com", "www.beatport.com": path.range(of: beatport, options: .regularExpression) != nil
        case "open.spotify.com": path.range(of: spotify, options: .regularExpression) != nil
        default: isSoundCloud(host) && path.count > 1
        }
        return accepted ? value : nil
    }

    /// Cuánto esperar al servidor: SoundCloud corta a los 10 minutos; Beatport y Spotify pueden tardar una hora.
    static func timeout(_ link: String) -> TimeInterval {
        isSoundCloud(URLComponents(string: link)?.host?.lowercased() ?? "") ? 12 * 60 : 65 * 60
    }

    private static func isSoundCloud(_ host: String) -> Bool {
        host == "soundcloud.com" || host.hasSuffix(".soundcloud.com")
    }
}

enum DownloadDestination {
    static let fallback = "Descargas"

    /// «Descargas», las carpetas del servidor y todas las carpetas de sesión con sus subcarpetas.
    /// La raíz `sesion` no vale como destino: el Mac solo mira dentro de cada sesión.
    static func options(folders: [String], sessionPaths: [String]) -> (library: [String], session: [String]) {
        var session = Set<String>()
        for path in sessionPaths {
            var parent = (path as NSString).deletingLastPathComponent
            while SessionIndex.contains(parent) {
                session.insert(parent)
                parent = (parent as NSString).deletingLastPathComponent
            }
        }
        let library = [fallback] + folders.filter { $0 != SessionIndex.root && $0 != fallback }
        return (library, session.sorted { $0.localizedStandardCompare($1) == .orderedAscending })
    }

    static func label(_ folder: String) -> String {
        SessionIndex.contains(folder) ? folder.dropFirst(SessionIndex.root.count + 1).replacingOccurrences(of: "/", with: " › ") : folder
    }
}

struct DownloadStatus: Decodable, Equatable {
    let status: String
    var error: String? = nil
    var newCount: Int? = nil
    var skipped: Int? = nil
    var total: Int? = nil
    var doneCount: Int? = nil
    var unmatched: [Missing]? = nil
    var partial: Bool? = nil
    enum CodingKeys: String, CodingKey {
        case status, error, skipped, total, unmatched, partial, newCount = "new_count", doneCount = "done_count"
    }

    /// Una canción que el servidor no pudo descargar.
    struct Missing: Decodable, Equatable {
        let title: String
        var reason: String? = nil
    }

    var progress: String {
        guard let total, total > 1, let doneCount else { return "Descargando en el servidor…" }
        return "Descargando en el servidor: \(doneCount) de \(total)…"
    }

    var summary: String {
        let added = newCount ?? 0, repeated = skipped ?? 0
        if added == 0 { return repeated > 0 ? "Ya estaba en esa carpeta." : "No se añadió ninguna canción." }
        let text = added == 1 ? "1 canción nueva" : "\(added) canciones nuevas"
        return repeated > 0 ? text + (repeated == 1 ? ", 1 ya estaba." : ", \(repeated) ya estaban.") : text + "."
    }
}

extension WaveAPI {
    /// Pide la descarga y devuelve el identificador del trabajo.
    func startDownload(url link: String, folder: String) async throws -> String {
        var request = authorizedRequest(url(["api", "download"]))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["url": link, "folder": folder])
        let (data, code) = try await downloadCall(request)
        return try Self.downloadJob(data, code: code)
    }

    static func downloadJob(_ data: Data, code: Int) throws -> String {
        struct Response: Decodable { var job_id: String?; var folder: String?; var error: String? }
        let response = try? JSONDecoder().decode(Response.self, from: data)
        if code == 200, let id = response?.job_id {
            // Un servidor sin actualizar ignora la carpeta y no devuelve `folder`: la música no llegaría ahí.
            guard response?.folder != nil else { throw Failure(message: "El servidor es antiguo y no puede guardar en una carpeta. Actualízalo.") }
            return id
        }
        throw Failure(message: response?.error ?? "El servidor no pudo iniciar la descarga (HTTP \(code)).")
    }

    /// nil si el servidor no conoce el trabajo.
    func downloadStatus(_ job: String) async throws -> DownloadStatus? {
        var request = authorizedRequest(url(["api", "status", job]))
        request.cachePolicy = .reloadIgnoringLocalCacheData
        let (data, code) = try await downloadCall(request)
        if code == 404 { return nil }
        guard code == 200 else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode(DownloadStatus.self, from: data)
    }

    private func downloadCall(_ request: URLRequest) async throws -> (Data, Int) {
        guard WaveConnectivity.connected else { throw Failure(message: WaveConnectivity.offlineMessage) }
        var request = request
        request.timeoutInterval = 25
        let (data, response) = try await session.data(for: request)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        if code == 401 { throw Self.unauthorized }
        return (data, code)
    }
}

/// Las descargas pedidas desde este iPhone mientras la app está abierta.
@MainActor
final class DownloadQueue: ObservableObject {
    enum State: Equatable {
        case sending, queued, downloading, unreachable
        case done(String)
        case failed(String)
    }

    struct Item: Identifiable, Equatable {
        let id = UUID()
        let url: String
        let folder: String
        var state = State.sending
        /// Lo último que dijo el servidor: progreso y canciones que faltan.
        var status: DownloadStatus? = nil
    }

    @Published private(set) var items: [Item] = []

    func add(url: String, folder: String, sync: SyncCoordinator) {
        let item = Item(url: url, folder: folder)
        items.insert(item, at: 0)
        run(item, sync: sync)
    }

    func retry(_ item: Item, sync: SyncCoordinator) {
        set(item.id, .sending)
        if let index = items.firstIndex(where: { $0.id == item.id }) { items[index].status = nil }
        run(item, sync: sync)
    }

    private func set(_ id: UUID, _ state: State) {
        if let index = items.firstIndex(where: { $0.id == id }) { items[index].state = state }
    }

    private func run(_ item: Item, sync: SyncCoordinator) {
        Task {
            do {
                guard let api = sync.api else { throw WaveAPI.Failure(message: "No hay conexión con el servidor. Revísala en Ajustes.") }
                let job = try await api.startDownload(url: item.url, folder: item.folder)
                set(item.id, .queued)
                try await follow(job, item: item, sync: sync)
            } catch is URLError {
                set(item.id, .failed("No se pudo conectar con el servidor."))
            } catch {
                set(item.id, .failed(error.localizedDescription))
            }
        }
    }

    /// Consulta el estado cada 2 segundos. Un corte de red no da la descarga por perdida: el servidor sigue.
    private func follow(_ job: String, item: Item, sync: SyncCoordinator) async throws {
        // Pasado este plazo el servidor ya no va a terminar.
        let deadline = Date().addingTimeInterval(DownloadLink.timeout(item.url))
        let item = item.id
        while true {
            try await Task.sleep(for: .seconds(2))
            guard let api = sync.api else { set(item, .unreachable); continue }
            let status: DownloadStatus?
            do { status = try await api.downloadStatus(job) }
            catch is URLError { set(item, .unreachable); continue }
            guard let status else { return set(item, .failed("El servidor ya no tiene esta descarga.")) }
            if let index = items.firstIndex(where: { $0.id == item }) { items[index].status = status }
            switch status.status {
            case "done":
                set(item, .done(status.summary))
                await sync.run(.change)
                return
            case "error":
                return set(item, .failed(status.error ?? "El servidor no pudo completar la descarga."))
            default:
                if Date() > deadline { return set(item, .failed("La descarga no ha terminado a tiempo.")) }
                set(item, status.status == "queued" ? .queued : .downloading)
            }
        }
    }
}

/// Una playlist de Spotify o SoundCloud que el servidor sigue y descarga solo.
struct LinkedPlaylist: Decodable, Equatable, Identifiable {
    let folder: String
    var url: String? = nil
    var lastSync: Double? = nil
    var lastError: String? = nil
    var unmatched: [DownloadStatus.Missing]? = nil
    var partial: Bool? = nil
    var id: String { folder }
    enum CodingKeys: String, CodingKey {
        case folder, url, unmatched, partial, lastSync = "last_sync", lastError = "last_error"
    }
}

extension WaveAPI {
    /// `/api/sources` incluye también carpetas sin playlist: solo valen las que tienen enlace.
    func linkedPlaylists() async throws -> [LinkedPlaylist] {
        let all: [LinkedPlaylist] = try await get(["api", "sources"])
        return all.filter { $0.url?.isEmpty == false }
    }

    /// Pide al servidor que revise la playlist ya, sin esperar a su turno.
    func refreshPlaylist(_ folder: String) async throws {
        var request = authorizedRequest(url(["api", "playlist", "sync"]))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["folder_name": folder])
        let (data, code) = try await downloadCall(request)
        try Self.checkRefresh(data, code: code)
    }

    static func checkRefresh(_ data: Data, code: Int) throws {
        struct Response: Decodable { var error: String? }
        let error = (try? JSONDecoder().decode(Response.self, from: data))?.error
        // «Ya se está actualizando» no es un fallo: se espera a que termine.
        if code == 200 || error == "already_syncing" { return }
        throw Failure(message: error ?? "El servidor no pudo actualizar la playlist (HTTP \(code)).")
    }
}

@MainActor
final class LinkedPlaylists: ObservableObject {
    @Published private(set) var items: [LinkedPlaylist] = []
    @Published private(set) var loaded = false
    @Published private(set) var loadError: String?
    @Published private(set) var updating: Set<String> = []
    /// Lo que falló al pedir la actualización desde este iPhone, por carpeta.
    @Published private(set) var failures: [String: String] = [:]

    func load(sync: SyncCoordinator) async {
        guard let api = sync.api else { return }
        do {
            items = try await api.linkedPlaylists()
            loaded = true
            loadError = nil
        } catch is CancellationError {
        } catch let error as URLError {
            if error.code != .cancelled { loadError = "No se pudo conectar con el servidor." }
        } catch {
            loadError = error.localizedDescription
        }
    }

    func refresh(_ playlist: LinkedPlaylist, sync: SyncCoordinator) {
        let folder = playlist.folder
        guard updating.insert(folder).inserted else { return }
        failures[folder] = nil
        Task {
            defer { updating.remove(folder) }
            do {
                guard let api = sync.api else { throw WaveAPI.Failure(message: "No hay conexión con el servidor. Revísala en Ajustes.") }
                // La fecha de ahora mismo: el servidor puede haberla revisado desde que se cargó la lista.
                let before = try await api.linkedPlaylists().first { $0.folder == folder }?.lastSync
                try await api.refreshPlaylist(folder)
                let deadline = Date().addingTimeInterval(DownloadLink.timeout(playlist.url ?? ""))
                // Ha terminado cuando cambia la fecha de la última revisión. Un corte de red no la da por perdida.
                while Date() < deadline {
                    try await Task.sleep(for: .seconds(3))
                    guard let all = try? await sync.api?.linkedPlaylists() else { continue }
                    items = all
                    if all.first(where: { $0.folder == folder })?.lastSync != before {
                        await sync.run(.change)
                        return
                    }
                }
                failures[folder] = "La actualización no ha terminado a tiempo."
            } catch is URLError {
                failures[folder] = "No se pudo conectar con el servidor."
            } catch {
                failures[folder] = error.localizedDescription
            }
        }
    }
}
