import Foundation
import UserNotifications

/// Descargas por enlace: el servidor baja la música (SoundCloud o Beatport; Spotify vía Beatport) a la carpeta elegida.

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

    static func label(_ folder: String) -> String { ShareDestinations.label(folder) }

    /// Lo que ve la extensión de compartir: las mismas opciones, con las etiquetas ya calculadas.
    static func shared(folders: [String], sessionPaths: [String], last: String) -> ShareDestinations {
        let options = options(folders: folders, sessionPaths: sessionPaths)
        return ShareDestinations(library: options.library, session: options.session.map { .init(path: $0, label: label($0)) }, last: last)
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

    static func downloadJob(_ data: Data, code: Int) throws -> String { try DownloadLink.job(data, code: code) }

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

/// Las descargas pedidas desde este iPhone: en la app o desde la hoja de compartir.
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
        /// Pedida desde la hoja de compartir: al acabar, aviso local.
        var fromShare = false
        /// Lo último que dijo el servidor: progreso y canciones que faltan.
        var status: DownloadStatus? = nil
    }

    /// Una sola cola para toda la app: los trabajos compartidos se siguen aunque Descargas no esté abierta.
    static let shared = DownloadQueue()

    @Published private(set) var items: [Item] = []
    private weak var sync: SyncCoordinator?

    /// Recoge al instante lo que comparte la extensión, aunque la app esté en segundo plano con música.
    func listen(sync: SyncCoordinator) {
        guard self.sync == nil else { return }
        self.sync = sync
        CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), Unmanaged.passUnretained(self).toOpaque(), { _, _, _, _, _ in
            Task { @MainActor in if let sync = DownloadQueue.shared.sync { DownloadQueue.shared.adoptShared(sync: sync) } }
        }, ShareInbox.notification as CFString, nil, .deliverImmediately)
    }

    func add(url: String, folder: String, sync: SyncCoordinator) {
        let item = Item(url: url, folder: folder)
        items.insert(item, at: 0)
        run(item, sync: sync)
    }

    /// Recoge los trabajos enviados desde la extensión de compartir y los sigue como los pedidos aquí.
    func adoptShared(sync: SyncCoordinator, root: URL? = ShareInbox.root) {
        for shared in ShareInbox.take(root: root) {
            let item = Item(url: shared.url, folder: shared.folder, state: .queued, fromShare: true)
            items.insert(item, at: 0)
            Task {
                do { try await follow(shared.job, item: item, sync: sync) }
                catch { set(item.id, .failed(error.localizedDescription)) }
            }
        }
    }

    func retry(_ item: Item, sync: SyncCoordinator) {
        set(item.id, .sending)
        if let index = items.firstIndex(where: { $0.id == item.id }) { items[index].status = nil }
        run(item, sync: sync)
    }

    private func set(_ id: UUID, _ state: State) {
        guard let index = items.firstIndex(where: { $0.id == id }) else { return }
        items[index].state = state
        if items[index].fromShare { notify(items[index]) }
    }

    /// Aviso local cuando acaba algo pedido desde la hoja de compartir.
    private func notify(_ item: Item) {
        let content = UNMutableNotificationContent()
        switch item.state {
        case .done(let summary): content.title = "Descarga terminada"; content.body = summary + " · " + DownloadDestination.label(item.folder)
        case .failed(let error): content.title = "La descarga falló"; content.body = error
        default: return
        }
        content.sound = .default
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: item.id.uuidString, content: content, trigger: nil))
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
        let fromShare = item.fromShare
        let item = item.id
        while true {
            try await Task.sleep(for: .seconds(2))
            let status: DownloadStatus?
            do {
                if let api = sync.api { status = try await api.downloadStatus(job) }
                // Compartir no depende del interruptor «Conectado»: usa el servidor y el token de las extensiones.
                else if fromShare { status = try await DownloadStatus.fetch(job) }
                else { set(item, .unreachable); continue }
            } catch is URLError { set(item, .unreachable); continue }
            guard let status else { return set(item, .failed("El servidor ya no tiene esta descarga.")) }
            if let index = items.firstIndex(where: { $0.id == item }) { items[index].status = status }
            switch status.status {
            case "done" where status.addedNothing:
                return set(item, .failed("No se pudo descargar."))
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

/// Una fila de una carpeta del servidor: una canción, o una de su playlist que no se pudo descargar.
enum FolderEntry: Identifiable {
    case track(WaveTrack)
    case missing(DownloadStatus.Missing, index: Int)

    var id: String {
        switch self {
        case .track(let track): "track:" + track.id
        case .missing(_, let index): "missing:\(index)"
        }
    }

    var track: WaveTrack? { if case .track(let track) = self { track } else { nil } }

    /// Con `inPlace`, cada una tras la canción que la precede en la playlist (sin ella, al principio;
    /// si esa canción no se ve, al final). Si no, todas al final.
    static func merge(_ tracks: [WaveTrack], missing: [DownloadStatus.Missing], inPlace: Bool) -> [FolderEntry] {
        let numbered = missing.enumerated().map { (song: $0.element, entry: FolderEntry.missing($0.element, index: $0.offset)) }
        guard inPlace else { return tracks.map(FolderEntry.track) + numbered.map(\.entry) }
        let shown = Set(tracks.map(\.id))
        let byAnchor = Dictionary(grouping: numbered.filter { $0.song.after.map(shown.contains) == true }) { $0.song.after! }
        return numbered.filter { $0.song.after == nil }.map(\.entry)
            + tracks.flatMap { [FolderEntry.track($0)] + (byAnchor[$0.id] ?? []).map(\.entry) }
            + numbered.filter { $0.song.after.map { !shown.contains($0) } == true }.map(\.entry)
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

/// Muestra los avisos de descarga también con Wave en primer plano.
final class DownloadNotifications: NSObject, UNUserNotificationCenterDelegate {
    static let shared = DownloadNotifications()

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }

    /// Al arrancar: el delegado y, si aún no se ha decidido, el permiso.
    static func prepare() async {
        let center = UNUserNotificationCenter.current()
        center.delegate = shared
        if await center.notificationSettings().authorizationStatus == .notDetermined {
            _ = try? await center.requestAuthorization(options: [.alert, .sound])
        }
    }
}
