import CryptoKit
import XCTest
@testable import Wave

private func sha(_ data: Data) -> String { SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() }

private enum DLReply { case ok(Data), status(Int), partialThenFail(Data, total: Int), fail(URLError.Code) }

private final class DLMock: URLProtocol {
    static let lock = NSLock()
    nonisolated(unsafe) static var handler: ((URLRequest, Int) -> DLReply)?
    nonisolated(unsafe) static var requests: [URLRequest] = []
    static func reset() { lock.lock(); handler = nil; requests = []; lock.unlock() }
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        Self.lock.lock()
        Self.requests.append(request)
        let count = Self.requests.count
        let reply = Self.handler?(request, count) ?? .status(500)
        Self.lock.unlock()
        func respond(_ code: Int, _ headers: [String: String] = [:]) {
            client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: code, httpVersion: nil, headerFields: headers)!, cacheStoragePolicy: .notAllowed)
        }
        switch reply {
        case .ok(let data): respond(200, ["Content-Length": String(data.count)]); client?.urlProtocol(self, didLoad: data); client?.urlProtocolDidFinishLoading(self)
        case .status(let code): respond(code); client?.urlProtocol(self, didLoad: Data("error".utf8)); client?.urlProtocolDidFinishLoading(self)
        case .partialThenFail(let data, let total): respond(200, ["Content-Length": String(total)]); client?.urlProtocol(self, didLoad: data); client?.urlProtocol(self, didFailWithError: URLError(.networkConnectionLost))
        case .fail(let code): client?.urlProtocol(self, didFailWithError: URLError(code))
        }
    }
}

final class SyncDownloadsTests: XCTestCase {
    private var root: URL!
    override func setUp() {
        DLMock.reset()
        root = FileManager.default.temporaryDirectory.appendingPathComponent("dl-\(UUID().uuidString)")
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }
    override func tearDown() { try? FileManager.default.removeItem(at: root) }

    private func downloader(maxAttempts: Int = 5, events: XCTestExpectation? = nil, log: EventLog? = nil) throws -> BlobDownloader {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [DLMock.self]
        let api = try WaveAPI(server: "https://example.com/", token: "tok")
        let d = BlobDownloader(root: root, api: api, configuration: configuration, identifier: "test.\(UUID().uuidString)", maxAttempts: maxAttempts, retryDelay: { _ in 0 })
        d.onEvent = { event in log?.add(event); events?.fulfill() }
        return d
    }
    final class EventLog: @unchecked Sendable {
        private let lock = NSLock(); private var items: [DownloadEvent] = []
        func add(_ e: DownloadEvent) { lock.lock(); items.append(e); lock.unlock() }
        var all: [DownloadEvent] { lock.lock(); defer { lock.unlock() }; return items }
    }
    private func stagingLeftovers() -> [String] {
        ((try? FileManager.default.contentsOfDirectory(atPath: root.appendingPathComponent(".downloads").path)) ?? []).filter { $0 != "jobs.json" }
    }
    private func manifestJobs() -> [DownloadJob] {
        (try? JSONDecoder().decode([DownloadJob].self, from: Data(contentsOf: root.appendingPathComponent(".downloads/jobs.json")))) ?? []
    }

    func testBackgroundConfigurationSendsLaunchEvents() {
        let configuration = BlobDownloader.backgroundConfiguration(identifier: "test.bg.\(UUID().uuidString)")
        XCTAssertTrue(configuration.sessionSendsLaunchEvents)
        XCTAssertFalse(configuration.isDiscretionary)
        XCTAssertNotNil(configuration.identifier)
    }

    func testDownloadRetriesAfterMidwayFailureAndLeavesNoOrphans() throws {
        let data = Data((0..<4096).map { UInt8($0 % 251) })
        let hash = sha(data)
        DLMock.handler = { _, n in
            switch n {
            case 1: return .partialThenFail(data.prefix(1000), total: data.count)   // corte a mitad
            case 2: return .ok(Data(data.reversed()))                                // llega completo pero corrupto
            default: return .ok(data)
            }
        }
        let done = expectation(description: "completed")
        let log = EventLog()
        let d = try downloader(events: done, log: log)
        d.enqueue(sha256: hash, size: Int64(data.count), destination: "Mix/a.mp3")
        wait(for: [done], timeout: 10)
        XCTAssertEqual(log.all, [.completed(hash)])
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Mix/a.mp3")), data)
        XCTAssertEqual(DLMock.requests.count, 3)
        XCTAssertEqual(DLMock.requests[0].url?.path, "/api/blob/\(hash)")
        XCTAssertEqual(DLMock.requests[0].value(forHTTPHeaderField: "Authorization"), "Bearer tok")
        XCTAssertEqual(stagingLeftovers(), [])
        XCTAssertTrue(manifestJobs().isEmpty)
    }

    func testNeverOverwritesAFileThatAppearedWhileDownloading() throws {
        let data = Data("servidor".utf8)
        let destination = root.appendingPathComponent("a.mp3")
        DLMock.handler = { _, _ in
            try? Data("importada".utf8).write(to: destination)
            return .ok(data)
        }
        let done = expectation(description: "completed")
        let d = try downloader(events: done)
        d.enqueue(sha256: sha(data), size: Int64(data.count), destination: "a.mp3")
        wait(for: [done], timeout: 10)
        XCTAssertEqual(try Data(contentsOf: destination), Data("importada".utf8))
        XCTAssertEqual(stagingLeftovers(), [])
    }

    func testGivesUpAfterMaxAttemptsWithoutLeavingFiles() throws {
        DLMock.handler = { _, _ in .status(500) }
        let hash = sha(Data("x".utf8))
        let failed = expectation(description: "failed")
        let log = EventLog()
        let d = try downloader(maxAttempts: 3, events: failed, log: log)
        d.enqueue(sha256: hash, size: nil, destination: "a.mp3")
        wait(for: [failed], timeout: 10)
        XCTAssertEqual(log.all, [.failed(hash)])
        XCTAssertEqual(DLMock.requests.count, 3)
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("a.mp3").path))
        XCTAssertEqual(stagingLeftovers(), [])
        XCTAssertTrue(d.pending.isEmpty)
    }

    func testNotFoundFailsWithoutRetrying() throws {
        DLMock.handler = { _, _ in .status(404) }
        let failed = expectation(description: "failed")
        let d = try downloader(events: failed)
        d.enqueue(sha256: sha(Data("y".utf8)), size: nil, destination: "b.mp3")
        wait(for: [failed], timeout: 10)
        XCTAssertEqual(DLMock.requests.count, 1)
    }

    func testRelaunchRemovesOrphansAndRestartsInterruptedJobs() async throws {
        let data = Data("pista".utf8)
        let hash = sha(data)
        let staging = root.appendingPathComponent(".downloads")
        try FileManager.default.createDirectory(at: staging, withIntermediateDirectories: true)
        try Data("resto".utf8).write(to: staging.appendingPathComponent("\(String(repeating: "a", count: 64)).part"))
        try Data("x".utf8).write(to: staging.appendingPathComponent("tmp-stray"))
        try JSONEncoder().encode([DownloadJob(sha256: hash, size: Int64(data.count), destination: "c.mp3", attempts: 1)]).write(to: staging.appendingPathComponent("jobs.json"))
        DLMock.handler = { _, _ in .ok(data) }
        let done = expectation(description: "completed")
        let d = try downloader(events: done)
        XCTAssertEqual(stagingLeftovers(), [])        // huérfanos fuera nada más arrancar
        XCTAssertEqual(d.pending.map(\.sha256), [hash])
        await d.reconcile()
        await fulfillment(of: [done], timeout: 10)
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("c.mp3")), data)
        XCTAssertTrue(manifestJobs().isEmpty)
    }

    func testRejectsBadIdentifiersAndPaths() throws {
        let d = try downloader()
        d.enqueue(sha256: "nope", size: nil, destination: "a.mp3")
        d.enqueue(sha256: String(repeating: "a", count: 64), size: nil, destination: "../escape.mp3")
        XCTAssertTrue(d.pending.isEmpty)
        XCTAssertTrue(DLMock.requests.isEmpty)
    }

    // MARK: 3.6 espacio y caché

    func testSpacePreviewCountsOnlyMissingAndComparesWithFree() {
        let mb: Int64 = 1_048_576
        let items: [(sha256: String, size: Int64)] = [("a", 100 * mb), ("b", 50 * mb), ("b", 50 * mb), ("c", 30 * mb)]
        let preview = StoragePlanner.preview(items: items, present: ["a"], free: 200 * mb, reserve: 100 * mb)
        XCTAssertEqual(preview.needed, 80 * mb)
        XCTAssertEqual(preview.missing, ["b", "c"])
        XCTAssertTrue(preview.fits)
        let tight = StoragePlanner.preview(items: items, present: [], free: 200 * mb, reserve: 100 * mb)
        XCTAssertEqual(tight.needed, 180 * mb)
        XCTAssertFalse(tight.fits)
        XCTAssertEqual(tight.shortfall, 80 * mb)
    }

    func testFolderModeDefaultsToOnDemandAndPersists() throws {
        let store = FolderPolicyStore(file: root.appendingPathComponent("policy.json"))
        XCTAssertEqual(store.mode("Techno"), .onDemand)
        try store.set("Techno", .offline)
        XCTAssertEqual(FolderPolicyStore(file: store.file).mode("Techno"), .offline)
        try store.set("Techno", .onDemand)
        XCTAssertEqual(store.mode("Techno"), .onDemand)
        XCTAssertTrue(store.modes().isEmpty)
    }

    func testCacheEvictsLeastRecentlyUsedAndNeverPinned() {
        let now = Date()
        let entries = [
            CacheEntry(sha256: "old", size: 40, lastAccess: now.addingTimeInterval(-300)),
            CacheEntry(sha256: "pinned", size: 40, lastAccess: now.addingTimeInterval(-900), pinned: true),
            CacheEntry(sha256: "new", size: 40, lastAccess: now.addingTimeInterval(-10)),
        ]
        let plan = CachePlanner.evictions(entries: entries, limit: 150, incoming: 50)
        XCTAssertEqual(plan.victims, ["old"])
        XCTAssertTrue(plan.fits)
        let impossible = CachePlanner.evictions(entries: entries, limit: 80, incoming: 50)
        XCTAssertEqual(impossible.victims, ["old", "new"])
        XCTAssertFalse(impossible.fits)
        XCTAssertEqual(CachePlanner.evictions(entries: entries, limit: 1000, incoming: 10).victims, [])
    }

    func testOnDemandCacheDeletesOldestFilesAndTouchRefreshes() throws {
        let dir = root.appendingPathComponent("cache")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let cache = OnDemandCache(directory: dir, limit: 100)
        let now = Date()
        for (name, age) in [("a", 300.0), ("b", 200.0), ("c", 100.0)] {
            try Data(repeating: 1, count: 40).write(to: cache.url(name))
            try FileManager.default.setAttributes([.modificationDate: now.addingTimeInterval(-age)], ofItemAtPath: cache.url(name).path)
        }
        cache.touch("a", now: now)   // a pasa a ser la más reciente
        XCTAssertTrue(cache.makeRoom(for: 40))
        XCTAssertFalse(FileManager.default.fileExists(atPath: cache.url("b").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: cache.url("a").path))
        let total = cache.entries().reduce(0) { $0 + $1.size }
        XCTAssertLessThanOrEqual(total + 40, 100)
        XCTAssertFalse(cache.makeRoom(for: 500, pinned: ["a"]))
        XCTAssertTrue(FileManager.default.fileExists(atPath: cache.url("a").path))
    }

    // MARK: 3.7 tombstones

    func testTombstoneDeletesIntactCopyButKeepsModifiedOne() async throws {
        let storage = LocalLibraryStorage(root: root)
        let intact = Data("intacta".utf8), original = Data("original".utf8)
        try intact.write(to: root.appendingPathComponent("intact.mp3"))
        try original.write(to: root.appendingPathComponent("edited.mp3"))
        let other = Data("otra".utf8)
        try other.write(to: root.appendingPathComponent("other.mp3"))
        try await storage.save([
            LocalSong(id: "1", file: "intact.mp3", folder: "F", name: "i", artist: "F", duration: 1, cloudHash: sha(intact)),
            LocalSong(id: "2", file: "edited.mp3", folder: "F", name: "e", artist: "F", duration: 1, syncedHash: sha(original)),
            LocalSong(id: "3", file: "other.mp3", folder: "F", name: "o", artist: "F", duration: 1, syncedHash: sha(other)),
        ])
        // la segunda se edita después de sincronizar
        try Data("original + retoques".utf8).write(to: root.appendingPathComponent("edited.mp3"))
        let report = try await storage.applyTombstones([sha(intact), sha(original)])
        XCTAssertEqual(report.deleted, ["1"])
        XCTAssertEqual(report.keptModified, ["2"])
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("intact.mp3").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("edited.mp3").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("other.mp3").path))
        let remaining = try await storage.read().map(\.id)
        XCTAssertEqual(remaining, ["2", "3"])
    }
}

// MARK: Disparadores y likes

private final class SyncNetMock: URLProtocol {
    nonisolated(unsafe) static var handler: ((URLRequest) throws -> (Int, Data))?
    nonisolated(unsafe) static var requests: [URLRequest] = []
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        Self.requests.append(request)
        do {
            let (code, body) = try Self.handler!(request)
            client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: code, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: body)
            client?.urlProtocolDidFinishLoading(self)
        } catch { client?.urlProtocol(self, didFailWithError: error) }
    }
}

@MainActor
final class SyncCoordinatorTests: XCTestCase {
    private var dir: URL!
    override func setUp() {
        SyncNetMock.requests = []
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("coord-\(UUID().uuidString)")
    }
    override func tearDown() { try? FileManager.default.removeItem(at: dir) }

    private func coordinator() throws -> SyncCoordinator {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [SyncNetMock.self]
        let api = try WaveAPI(server: "https://example.com/", session: URLSession(configuration: configuration), token: "tok")
        return SyncCoordinator(directory: dir) { SyncClient(api: api) }
    }
    private func okHandler() {
        SyncNetMock.handler = { req in
            if req.url!.path.hasSuffix("/sync/changes") { return (200, Data(#"{"changes":[],"next":0,"has_more":false}"#.utf8)) }
            var raw = req.httpBody ?? Data()
            if raw.isEmpty, let stream = req.httpBodyStream {
                stream.open(); defer { stream.close() }
                var buffer = [UInt8](repeating: 0, count: 4096)
                while stream.hasBytesAvailable { let n = stream.read(&buffer, maxLength: buffer.count); if n <= 0 { break }; raw.append(buffer, count: n) }
            }
            let ops = ((try? JSONSerialization.jsonObject(with: raw)) as? [String: Any])?["ops"] as? [[String: Any]] ?? []
            let results = ops.map { #"{"op_id":"\#($0["op_id"] as! String)","status":"applied","ver":1,"seq":1}"# }.joined(separator: ",")
            return (200, Data(#"{"results":[\#(results)]}"#.utf8))
        }
    }

    func testBackoffGrowsCapsAndResets() {
        var backoff = SyncBackoff(base: 5, cap: 40, interval: 60)
        XCTAssertEqual(backoff.delay(), 60)
        backoff.failure(); XCTAssertEqual(backoff.delay(), 5)
        backoff.failure(); XCTAssertEqual(backoff.delay(), 10)
        backoff.failure(); backoff.failure(); backoff.failure(); XCTAssertEqual(backoff.delay(), 40)
        XCTAssertEqual(backoff.delay(jitter: 1), 48, accuracy: 0.001)
        XCTAssertEqual(backoff.delay(jitter: -5), 32, accuracy: 0.001)
        backoff.success(); XCTAssertEqual(backoff.delay(), 60)
    }

    func testFailedCycleBacksOffAndNextSuccessResets() async throws {
        let sync = try coordinator()
        SyncNetMock.handler = { _ in throw URLError(.notConnectedToInternet) }
        let failed = await sync.run(.launch)
        XCTAssertFalse(failed)
        XCTAssertEqual(sync.backoff.failures, 1)
        XCTAssertEqual(sync.status, .offline)
        okHandler()
        let ok = await sync.run(.network)
        XCTAssertTrue(ok)
        XCTAssertEqual(sync.backoff.failures, 0)
        XCTAssertEqual(sync.status, .idle)
        XCTAssertNotNil(sync.lastSync)
    }

    func testAuthErrorDoesNotCountAsBackoff() async throws {
        let sync = try coordinator()
        SyncNetMock.handler = { _ in (401, Data()) }
        _ = await sync.run(.foreground)
        XCTAssertEqual(sync.status, .authRequired)
        XCTAssertEqual(sync.backoff.failures, 0)
    }

    func testConcurrentTriggersFoldIntoOneCycle() async throws {
        let sync = try coordinator()
        okHandler()
        async let a = sync.run(.launch)
        async let b = sync.run(.foreground)
        _ = await (a, b)
        let pulls = SyncNetMock.requests.filter { $0.url!.path.hasSuffix("/sync/changes") }.count
        XCTAssertLessThanOrEqual(pulls, 2)   // un ciclo + como mucho una repetición
        XCTAssertGreaterThanOrEqual(pulls, 1)
    }

    func testLikeButtonPathUsesSyncQueueWithSha256Id() async throws {
        let sync = try coordinator()
        okHandler()
        let storage = LibraryPreferencesStorage(file: dir.appendingPathComponent("preferences.json"))
        let preferences = LibraryPreferences(storage: storage)
        preferences.attach(sync)
        await preferences.load()
        let hash = String(repeating: "ab", count: 32)
        let song = PlaybackSong(track: WaveTrack(name: "n", artist: "a", duration: 1, relPath: "F/n.mp3", filename: "n.mp3"), url: nil, source: "local", identity: "local:1", sha256: hash)
        XCTAssertFalse(preferences.liked(song))
        await preferences.toggle(song)
        XCTAssertTrue(preferences.liked(song))
        let pending = await sync.engine.pending
        XCTAssertEqual(pending.map(\.entityId), [hash])
        XCTAssertEqual(pending.first?.type, "like.set")
        XCTAssertFalse(SyncNetMock.requests.contains { $0.url!.path.contains("/api/like") && !$0.url!.path.contains("/sync/") })
        await preferences.toggle(song)
        XCTAssertFalse(preferences.liked(song))
    }
}
