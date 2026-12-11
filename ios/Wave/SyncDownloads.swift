import CryptoKit
import Foundation

/// Descargas de blobs en segundo plano, política de carpetas y caché acotada (D12, D16).

// MARK: Descargas

struct DownloadJob: Codable, Equatable {
    let sha256: String
    let size: Int64?
    let destination: String   // relativa a la raíz del descargador
    var attempts = 0
}

enum DownloadEvent: Equatable { case completed(String), failed(String) }

/// `GET /api/blob/<sha>` con `URLSessionConfiguration.background`. Cada descarga se verifica (tamaño + SHA-256)
/// en un `.part` dentro de `.downloads/` antes de moverse a su destino; ante cualquier fallo el `.part` se borra
/// y se reintenta (con `resumeData`, que URLSession traduce a `Range`/`If-Range`, si el corte lo dejó).
/// `.downloads/jobs.json` es el manifiesto: lo que no está ahí al arrancar se considera huérfano y se borra.
final class BlobDownloader: NSObject, URLSessionDownloadDelegate, @unchecked Sendable {
    static let backgroundIdentifier = "app.wave.music.ios.downloads"
    /// `application(_:handleEventsForBackgroundURLSession:)` deja aquí el aviso para el sistema.
    nonisolated(unsafe) static var launchCompletions: [String: () -> Void] = [:]

    static func backgroundConfiguration(identifier: String = backgroundIdentifier) -> URLSessionConfiguration {
        let configuration = URLSessionConfiguration.background(withIdentifier: identifier)
        configuration.sessionSendsLaunchEvents = true
        configuration.isDiscretionary = false
        configuration.waitsForConnectivity = true
        return configuration
    }

    let root: URL
    private let api: WaveAPI
    private let maxAttempts: Int
    private let retryDelay: (Int) -> TimeInterval
    private let identifier: String
    private let lock = NSLock()
    private var jobs: [String: DownloadJob] = [:]
    private var resume: [String: Data] = [:]
    private var retrying: Set<String> = []
    private var session: URLSession!
    var onEvent: (@Sendable (DownloadEvent) -> Void)?

    var staging: URL { root.appendingPathComponent(".downloads", isDirectory: true) }
    private var manifest: URL { staging.appendingPathComponent("jobs.json") }
    private func part(_ sha: String) -> URL { staging.appendingPathComponent(sha + ".part") }

    init(root: URL, api: WaveAPI, configuration: URLSessionConfiguration, identifier: String = BlobDownloader.backgroundIdentifier,
         maxAttempts: Int = 5, retryDelay: @escaping (Int) -> TimeInterval = { min(300, pow(2, Double($0)) * 2) }) {
        self.root = root
        self.api = api
        self.identifier = identifier
        self.maxAttempts = maxAttempts
        self.retryDelay = retryDelay
        super.init()
        let saved = (try? JSONDecoder().decode([DownloadJob].self, from: Data(contentsOf: manifest))) ?? []
        jobs = Dictionary(saved.map { ($0.sha256, $0) }, uniquingKeysWith: { a, _ in a })
        cleanStaging()
        let queue = OperationQueue()
        queue.maxConcurrentOperationCount = 1
        session = URLSession(configuration: configuration, delegate: self, delegateQueue: queue)
    }

    var pending: [DownloadJob] { lock.lock(); defer { lock.unlock() }; return jobs.values.sorted { $0.sha256 < $1.sha256 } }

    func enqueue(sha256: String, size: Int64?, destination: String) {
        let sha = sha256.lowercased()
        guard Self.isSHA(sha), WaveAPI.safePath(destination) else { return }
        if FileManager.default.fileExists(atPath: root.appendingPathComponent(destination).path) { return }
        lock.lock()
        if jobs[sha] != nil { lock.unlock(); return }
        jobs[sha] = DownloadJob(sha256: sha, size: size, destination: destination)
        persistLocked()
        lock.unlock()
        start(sha)
    }

    /// Quita trabajos y archivos sin tarea viva: se llama al arrancar y al volver a primer plano.
    func reconcile() async {
        let live = Set(await session.allTasks.compactMap(\.taskDescription))
        lock.lock()
        let stale = jobs.values.filter { !live.contains($0.sha256) && !retrying.contains($0.sha256) }
        lock.unlock()
        for job in stale {
            if FileManager.default.fileExists(atPath: root.appendingPathComponent(job.destination).path) { settle(job.sha256, ok: true) }
            else { start(job.sha256) }
        }
    }

    func cancel(_ sha: String) {
        lock.lock(); jobs[sha] = nil; resume[sha] = nil; persistLocked(); lock.unlock()
        try? FileManager.default.removeItem(at: part(sha))
        Task { for task in await session.allTasks where task.taskDescription == sha { task.cancel() } }
    }

    // MARK: Internos

    static func isSHA(_ value: String) -> Bool { value.count == 64 && value.allSatisfy(\.isHexDigit) }

    private func start(_ sha: String) {
        lock.lock(); retrying.remove(sha); let data = resume.removeValue(forKey: sha); let known = jobs[sha] != nil; lock.unlock()
        guard known else { return }
        let task: URLSessionDownloadTask
        if let data { task = session.downloadTask(withResumeData: data) }
        else { task = session.downloadTask(with: api.authorizedRequest(api.url(["api", "blob", sha]))) }
        task.taskDescription = sha
        task.resume()
    }

    private func persistLocked() {
        try? FileManager.default.createDirectory(at: staging, withIntermediateDirectories: true)
        try? JSONEncoder().encode(jobs.values.sorted { $0.sha256 < $1.sha256 }).write(to: manifest, options: .atomic)
    }

    private func cleanStaging() {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: staging.path)) ?? []
        for name in names where name != "jobs.json" { try? FileManager.default.removeItem(at: staging.appendingPathComponent(name)) }
    }

    private func settle(_ sha: String, ok: Bool) {
        lock.lock(); jobs[sha] = nil; resume[sha] = nil; retrying.remove(sha); persistLocked(); lock.unlock()
        try? FileManager.default.removeItem(at: part(sha))
        onEvent?(ok ? .completed(sha) : .failed(sha))
    }

    private func retry(_ sha: String, permanent: Bool = false) {
        lock.lock()
        guard var job = jobs[sha] else { lock.unlock(); return }
        job.attempts += 1
        if permanent || job.attempts >= maxAttempts { lock.unlock(); settle(sha, ok: false); return }
        jobs[sha] = job
        retrying.insert(sha)
        persistLocked()
        lock.unlock()
        DispatchQueue.global().asyncAfter(deadline: .now() + retryDelay(job.attempts)) { [weak self] in self?.start(sha) }
    }

    private func verify(_ file: URL, _ job: DownloadJob) throws {
        let size = (try FileManager.default.attributesOfItem(atPath: file.path)[.size] as? NSNumber)?.int64Value ?? -1
        if let expected = job.size, expected != size { throw URLError(.cannotParseResponse) }
        let handle = try FileHandle(forReadingFrom: file)
        defer { try? handle.close() }
        var hash = SHA256()
        while let data = try handle.read(upToCount: 1_048_576), !data.isEmpty { hash.update(data: data) }
        guard hash.finalize().map({ String(format: "%02x", $0) }).joined() == job.sha256 else { throw URLError(.cannotParseResponse) }
    }

    // MARK: URLSessionDownloadDelegate

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        let manager = FileManager.default
        guard let sha = downloadTask.taskDescription else { try? manager.removeItem(at: location); return }
        lock.lock(); let job = jobs[sha]; lock.unlock()
        guard let job else { try? manager.removeItem(at: location); return }   // cancelada o ya resuelta
        let status = (downloadTask.response as? HTTPURLResponse)?.statusCode ?? 0
        let staged = part(sha)
        do {
            guard status == 200 || status == 206 else { throw URLError(.badServerResponse) }
            try manager.createDirectory(at: staging, withIntermediateDirectories: true)
            try? manager.removeItem(at: staged)
            try manager.moveItem(at: location, to: staged)
            try verify(staged, job)
            let destination = root.appendingPathComponent(job.destination)
            try manager.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
            // Si mientras bajaba apareció un archivo ahí (importado o restaurado), se queda el que está.
            if manager.fileExists(atPath: destination.path) { try manager.removeItem(at: staged) }
            else { try manager.moveItem(at: staged, to: destination) }
            settle(sha, ok: true)
        } catch {
            try? manager.removeItem(at: staged)
            try? manager.removeItem(at: location)
            retry(sha, permanent: [401, 403, 404].contains(status))
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let error, let sha = task.taskDescription else { return }
        let ns = error as NSError
        lock.lock(); let known = jobs[sha] != nil; lock.unlock()
        guard known else { return }
        if let data = ns.userInfo[NSURLSessionDownloadTaskResumeData] as? Data { lock.lock(); resume[sha] = data; lock.unlock() }
        retry(sha)
    }

    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        let handler = DispatchQueue.main.sync { Self.launchCompletions.removeValue(forKey: identifier) }
        if let handler { DispatchQueue.main.async { handler() } }
    }
}

// MARK: Política de carpetas y espacio

enum FolderMode: String, Codable { case onDemand, offline }

/// Modo por carpeta (`onDemand` por defecto, D16).
struct FolderPolicyStore {
    let file: URL
    func modes() -> [String: FolderMode] { (try? JSONDecoder().decode([String: FolderMode].self, from: Data(contentsOf: file))) ?? [:] }
    func mode(_ folder: String) -> FolderMode { modes()[folder] ?? .onDemand }
    func set(_ folder: String, _ mode: FolderMode) throws {
        var all = modes()
        if mode == .onDemand { all[folder] = nil } else { all[folder] = mode }
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(all).write(to: file, options: .atomic)
    }
}

struct SpacePreview: Equatable {
    let needed: Int64
    let free: Int64
    let reserve: Int64
    let missing: [String]
    /// Cabe si tras descargar queda al menos `reserve` libre.
    var fits: Bool { needed + reserve <= free }
    var shortfall: Int64 { max(0, needed + reserve - free) }
}

enum StoragePlanner {
    static let defaultReserve: Int64 = 200 * 1_048_576

    /// Espacio necesario para dejar offline `items` (sha → bytes) dado lo que ya está en disco.
    static func preview(items: [(sha256: String, size: Int64)], present: Set<String>, free: Int64, reserve: Int64 = defaultReserve) -> SpacePreview {
        var seen = Set<String>()
        let missing = items.filter { !present.contains($0.sha256) && seen.insert($0.sha256).inserted }
        return SpacePreview(needed: missing.reduce(0) { $0 + max(0, $1.size) }, free: free, reserve: reserve, missing: missing.map(\.sha256))
    }

    static func freeSpace(at url: URL) -> Int64 {
        let values = try? url.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
        return values?.volumeAvailableCapacityForImportantUsage ?? 0
    }
}

struct CacheEntry: Equatable {
    let sha256: String
    let size: Int64
    let lastAccess: Date
    var pinned = false
}

struct EvictionPlan: Equatable {
    let victims: [String]
    /// `false` si ni vaciando todo lo expulsable cabe lo entrante.
    let fits: Bool
}

enum CachePlanner {
    /// Expulsa lo menos usado primero (nunca lo fijado por carpetas offline) hasta que `incoming` quepa en `limit`.
    static func evictions(entries: [CacheEntry], limit: Int64, incoming: Int64) -> EvictionPlan {
        var total = entries.reduce(0) { $0 + $1.size }
        var victims: [String] = []
        for entry in entries.filter({ !$0.pinned }).sorted(by: { $0.lastAccess < $1.lastAccess }) {
            if total + incoming <= limit { break }
            victims.append(entry.sha256)
            total -= entry.size
        }
        return EvictionPlan(victims: victims, fits: total + incoming <= limit)
    }
}

/// Caché en disco de la carpeta bajo demanda: un archivo por sha, recencia = fecha de modificación.
struct OnDemandCache {
    let directory: URL
    let limit: Int64

    func url(_ sha: String) -> URL { directory.appendingPathComponent(sha) }

    func entries(pinned: Set<String> = []) -> [CacheEntry] {
        let keys: [URLResourceKey] = [.fileSizeKey, .contentModificationDateKey]
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: keys)) ?? []
        return files.compactMap { file in
            guard let values = try? file.resourceValues(forKeys: Set(keys)), let size = values.fileSize else { return nil }
            return CacheEntry(sha256: file.lastPathComponent, size: Int64(size), lastAccess: values.contentModificationDate ?? .distantPast, pinned: pinned.contains(file.lastPathComponent))
        }
    }

    func touch(_ sha: String, now: Date = Date()) {
        try? FileManager.default.setAttributes([.modificationDate: now], ofItemAtPath: url(sha).path)
    }

    /// Libera espacio para `incoming` bytes; devuelve si cabe.
    @discardableResult
    func makeRoom(for incoming: Int64, pinned: Set<String> = []) -> Bool {
        let plan = CachePlanner.evictions(entries: entries(pinned: pinned), limit: limit, incoming: incoming)
        for sha in plan.victims { try? FileManager.default.removeItem(at: url(sha)) }
        return plan.fits
    }
}
