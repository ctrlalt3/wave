import Combine
import Foundation
import Network
import UIKit

/// Disparadores del ciclo de sync iOS (D15): arranque, primer plano, cambio de red, cambio local y temporizador,
/// con backoff exponencial y jitter tras fallos.

enum SyncTrigger: Equatable { case launch, foreground, network, change, timer }

struct SyncBackoff: Equatable {
    var failures = 0
    let base: TimeInterval
    let cap: TimeInterval
    let interval: TimeInterval
    init(base: TimeInterval = 5, cap: TimeInterval = 600, interval: TimeInterval = 60) { self.base = base; self.cap = cap; self.interval = interval }

    mutating func failure() { failures += 1 }
    mutating func success() { failures = 0 }
    /// Espera hasta el próximo intento; `jitter` en -1...1 desplaza ±20 %.
    func delay(jitter: Double = 0) -> TimeInterval {
        let raw = failures == 0 ? interval : min(cap, base * pow(2, Double(failures - 1)))
        return raw * (1 + 0.2 * max(-1, min(1, jitter)))
    }
}

enum SyncStatus: Equatable { case idle, syncing, offline, authRequired, failed(String) }

@MainActor
final class SyncCoordinator: ObservableObject {
    @Published private(set) var status: SyncStatus = .idle
    @Published private(set) var likedShas: Set<String> = []
    @Published private(set) var lastSync: Date?
    private(set) var backoff: SyncBackoff
    let engine: SyncEngine
    private let directory: URL
    private let clientProvider: () -> SyncClient?
    private var shaByPath: [String: String]
    private var running = false
    private var again = false
    private var loop: Task<Void, Never>?
    private var monitor: NWPathMonitor?
    private var wasOnline = true
    /// Operaciones sin enviar y descargas en curso, para la pantalla de estado (3.8).
    @Published private(set) var pendingOps = 0
    @Published private(set) var deadOps = 0
    @Published private(set) var downloading = 0
    /// Borrados del servidor (ids sha256) que esperan vista previa y confirmación (3.7/3.8); persisten entre arranques.
    @Published private(set) var pendingDeletes: Set<String>
    @Published private(set) var policies: [String: FolderMode]
    private var sizeBySha: [String: Int64]
    let policy: FolderPolicyStore
    /// Árbol de las carpetas de sesión y su cola de subida.
    @Published var session: SessionIndex
    @Published var sessionNotice: String?
    /// Un índice guardado antes de existir la sesión obliga a leerlo entero una vez.
    private var needsSessionResync: Bool

    init(directory: URL, backoff: SyncBackoff = SyncBackoff(), clientProvider: @escaping () -> SyncClient?) {
        self.directory = directory
        self.backoff = backoff
        self.clientProvider = clientProvider
        engine = SyncEngine(directory: directory)
        shaByPath = (try? JSONDecoder().decode([String: String].self, from: Data(contentsOf: directory.appendingPathComponent("sync-tracks.json")))) ?? [:]
        sizeBySha = (try? JSONDecoder().decode([String: Int64].self, from: Data(contentsOf: directory.appendingPathComponent("sync-sizes.json")))) ?? [:]
        pendingDeletes = (try? JSONDecoder().decode(Set<String>.self, from: Data(contentsOf: directory.appendingPathComponent("sync-pending-deletes.json")))) ?? []
        policy = FolderPolicyStore(file: directory.appendingPathComponent("folder-policy.json"))
        policies = policy.modes()
        let saved = try? Data(contentsOf: directory.appendingPathComponent("sync-session.json"))
        session = saved.flatMap { try? JSONDecoder().decode(SessionIndex.self, from: $0) } ?? SessionIndex()
        needsSessionResync = saved == nil
    }

    /// Carpeta de la biblioteca en el iPhone; las descargas se guardan debajo.
    var libraryRoot: URL { directory.deletingLastPathComponent() }
    /// Cliente del servidor, solo si hay conexión.
    var api: WaveAPI? { clientProvider()?.api }

    func saveSession() { write(session, "sync-session.json") }

    static func standard() -> SyncCoordinator {
        let root = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("WaveMusic/Sync", isDirectory: true)
        return SyncCoordinator(directory: root) {
            // Wave arranca desconectado (0.16): sin el interruptor de Ajustes no se sincroniza; la cola local espera.
            guard WaveConnectivity.connected, case let server = WaveServer.address(), !server.isEmpty, let api = try? WaveAPI(server: server) else { return nil }
            return SyncClient(api: api)
        }
    }

    /// Id de sync de una canción: su hash conocido o el del índice del servidor por ruta.
    func sha(for song: PlaybackSong) -> String? {
        if let sha = song.sha256 { return sha }
        return song.serverBase == nil ? nil : shaByPath[song.track.relPath]
    }

    func isLiked(_ sha: String) -> Bool { likedShas.contains(sha) }

    func setLike(_ sha: String, liked: Bool) async throws {
        try await engine.setLike(sha, liked: liked)
        likedShas = await engine.likedIds()
        await refreshCounts()
        Task { await run(.change) }
    }

    // MARK: Ciclo

    /// Un ciclo; las llamadas simultáneas se funden en una (y una repetición si llegó otra durante el ciclo).
    @discardableResult
    func run(_ trigger: SyncTrigger) async -> Bool {
        if running { again = true; return false }
        guard let client = clientProvider() else { return false }
        running = true
        status = .syncing
        defer { running = false }
        var ok = false
        repeat {
            again = false
            await engine.setOnChanges { [weak self] changes, resync in await self?.apply(changes, resync: resync) }
            do {
                if needsSessionResync { try await engine.resetCursor(); needsSessionResync = false }
                try await engine.sync(client: client)
                try await uploadSessionFiles(client)
                backoff.success()
                lastSync = Date()
                status = .idle
                ok = true
            } catch SyncError.auth {
                status = .authRequired
                ok = false
                again = false
            } catch {
                backoff.failure()
                status = (error as? URLError)?.code == .notConnectedToInternet ? .offline : .failed(error.localizedDescription)
                ok = false
                again = false
            }
            likedShas = await engine.likedIds()
            await refreshCounts()
        } while again
        return ok
    }

    func apply(_ changes: [SyncChange], resync: Bool) async {
        if resync { shaByPath = [:]; sizeBySha = [:] }
        var deleted = Set<String>()
        var revived = Set<String>()
        for change in changes where change.entity == "track" {
            if change.op == "delete" { deleted.insert(change.id); revived.remove(change.id); shaByPath = shaByPath.filter { $0.value != change.id }; sizeBySha[change.id] = nil }
            else if let path = change.data?.path {
                let sha = change.data?.sha256 ?? change.id
                deleted.remove(change.id); revived.insert(change.id)
                shaByPath[path] = sha
                if let size = change.data?.size { sizeBySha[sha] = size }
            }
        }
        write(shaByPath, "sync-tracks.json")
        write(sizeBySha, "sync-sizes.json")
        await applySession(changes, resync: resync)
        // Los borrados no se aplican solos: esperan la vista previa y la confirmación de Ajustes.
        // Lo que vuelve a existir (restaurado, o una relectura completa del historial) deja de estar pendiente.
        let waiting = pendingDeletes.subtracting(revived).union(deleted)
        if waiting != pendingDeletes { pendingDeletes = waiting; write(pendingDeletes, "sync-pending-deletes.json") }
    }

    private func write<T: Encodable>(_ value: T, _ name: String) {
        guard let data = try? JSONEncoder().encode(value) else { return }
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try? data.write(to: directory.appendingPathComponent(name), options: .atomic)
    }

    // MARK: Estado, borrados y carpetas (3.8)

    func refreshCounts() async {
        // Solo se asigna lo que cambia: cada asignación a @Published redibuja toda la app.
        let ops = await engine.pending.count, dead = await engine.dead.count, active = downloader?.pending.count ?? 0
        if ops != pendingOps { pendingOps = ops }
        if dead != deadOps { deadOps = dead }
        if active != downloading { downloading = active }
    }

    /// Quita de la lista de espera los borrados ya resueltos (confirmados o sin copia local).
    func resolveDeletes(_ shas: Set<String>) {
        pendingDeletes.subtract(shas)
        write(pendingDeletes, "sync-pending-deletes.json")
    }

    struct FolderInfo: Identifiable, Equatable {
        let name: String
        let items: [(sha256: String, size: Int64)]
        var id: String { name }
        var bytes: Int64 { items.reduce(0) { $0 + $1.size } }
        static func == (a: FolderInfo, b: FolderInfo) -> Bool { a.name == b.name && a.items.count == b.items.count }
    }

    /// Carpetas de primer nivel del índice del servidor con sus pistas (sha, tamaño).
    var folders: [FolderInfo] {
        var grouped: [String: [(sha256: String, size: Int64)]] = [:]
        for (path, sha) in shaByPath {
            guard let first = path.split(separator: "/", omittingEmptySubsequences: true).first, path.contains("/") else { continue }
            grouped[String(first), default: []].append((sha, sizeBySha[sha] ?? 0))
        }
        return grouped.map { FolderInfo(name: $0.key, items: $0.value) }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    func mode(_ folder: String) -> FolderMode { policies[folder] ?? .onDemand }

    /// Cambia el modo de una carpeta. Offline encola la descarga de lo que falta; volver a «bajo demanda» no borra nada.
    func setMode(_ mode: FolderMode, for folder: String, present: Set<String>) {
        try? policy.set(folder, mode)
        policies = policy.modes()
        guard mode == .offline else { return }
        startDownloader()
        // Las carpetas de sesión se resuelven con todas sus rutas, no solo la principal.
        for (path, sha) in shaByPath where path.hasPrefix(folder + "/") && !present.contains(sha) && !SessionIndex.contains(path) {
            downloader?.enqueue(sha256: sha, size: sizeBySha[sha], destination: "Music/" + path)
        }
        downloadSessionFiles()
        Task { await refreshCounts() }
    }

    // MARK: Disparadores

    /// Descargas en segundo plano; se crea al arrancar para recibir los eventos pendientes de un relanzamiento.
    private(set) var downloader: BlobDownloader?
    func startDownloader() {
        guard downloader == nil, let api = clientProvider()?.api else { return }
        let downloader = BlobDownloader(root: libraryRoot, api: api, configuration: BlobDownloader.backgroundConfiguration())
        self.downloader = downloader
        Task { await downloader.reconcile() }
    }

    func start() {
        stop()
        startDownloader()
        likedShas = []
        Task { likedShas = await engine.likedIds() }
        loop = Task { [weak self] in
            await self?.run(.launch)
            while !Task.isCancelled {
                guard let self else { return }
                let delay = self.backoff.delay(jitter: Double.random(in: -1...1))
                do { try await Task.sleep(for: .seconds(delay)) } catch { return }
                // En segundo plano no: volver a primer plano ya sincroniza (`foreground()`).
                if UIApplication.shared.applicationState == .active { await self.run(.timer) }
            }
        }
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { [weak self] path in
            let online = path.status == .satisfied
            Task { @MainActor in
                guard let self else { return }
                let regained = online && !self.wasOnline
                self.wasOnline = online
                if !online { self.status = .offline }
                if regained { self.backoff.success(); await self.run(.network) }
            }
        }
        monitor.start(queue: DispatchQueue(label: "wave.sync.path"))
        self.monitor = monitor
    }

    func stop() {
        loop?.cancel(); loop = nil
        monitor?.cancel(); monitor = nil
    }

    func foreground() { startDownloader(); Task { await downloader?.reconcile(); await run(.foreground) } }
}
