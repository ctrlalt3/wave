import XCTest
@testable import Wave

final class SyncEngineTests: XCTestCase {
    private var dir: URL!
    override func setUp() {
        SyncMock.reset()
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("sync-\(UUID().uuidString)")
    }
    override func tearDown() { try? FileManager.default.removeItem(at: dir) }

    private func client() throws -> SyncClient {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [SyncMock.self]
        return SyncClient(api: try WaveAPI(server: "https://example.com/", session: URLSession(configuration: configuration), token: "tok"))
    }
    private func json(_ s: String) -> Data { Data(s.utf8) }

    func testLikeOfflineSurvivesRestartAndSendsLater() async throws {
        let engine = SyncEngine(directory: dir)
        try await engine.setLike("abc", liked: true)
        let liked = await engine.isLiked("abc")
        XCTAssertTrue(liked)
        // sin conexión
        SyncMock.handler = { _ in throw URLError(.notConnectedToInternet) }
        do { try await engine.sync(client: try client()); XCTFail("debía fallar") } catch {}
        let still = await engine.isLiked("abc")
        XCTAssertTrue(still)
        // reinicio
        let reborn = SyncEngine(directory: dir)
        let pending = await reborn.pending
        XCTAssertEqual(pending.count, 1)
        XCTAssertEqual(pending[0].clientSeq, 1)
        let likedAfter = await reborn.isLiked("abc")
        XCTAssertTrue(likedAfter)
        // vuelve la red
        SyncMock.handler = { req in
            if req.url!.path.hasSuffix("/sync/changes") { return (200, SyncMock.body(#"{"changes":[],"next":0,"has_more":false}"#)) }
            let ops = (SyncMock.jsonBody(req)["ops"] as? [[String: Any]]) ?? []
            let id = ops[0]["op_id"] as! String
            XCTAssertEqual(ops[0]["type"] as? String, "like.set")
            XCTAssertEqual(ops[0]["client_seq"] as? Int, 1)
            return (200, SyncMock.body(#"{"results":[{"op_id":"\#(id)","status":"applied","ver":1,"seq":1,"value":true}]}"#))
        }
        try await reborn.sync(client: try client())
        let empty = await reborn.pending
        XCTAssertTrue(empty.isEmpty)
        XCTAssertEqual(SyncMock.lastAuthorization, "Bearer tok")
    }

    func testCursorAdvancesAndPagesApplyLikes() async throws {
        let engine = SyncEngine(directory: dir)
        SyncMock.handler = { req in
            let since = URLComponents(url: req.url!, resolvingAgainstBaseURL: false)!.queryItems!.first { $0.name == "since" }!.value!
            if since == "0" { return (200, SyncMock.body(#"{"changes":[{"seq":1,"entity":"like","id":"a","op":"upsert","ver":1,"data":{"liked":true}}],"next":1,"has_more":true}"#)) }
            return (200, SyncMock.body(#"{"changes":[{"seq":2,"entity":"like","id":"b","op":"upsert","ver":1,"data":{"liked":true}},{"seq":3,"entity":"like","id":"a","op":"delete","ver":2,"data":{"liked":false}}],"next":3,"has_more":false}"#))
        }
        try await engine.pull(try client())
        let cursor = await engine.cursor
        let ids = await engine.likedIds()
        XCTAssertEqual(cursor, 3)
        XCTAssertEqual(ids, ["b"])
        XCTAssertEqual(SyncMock.requests.count, 2)
    }

    func testGoneResetsCursorAndResyncsFromZero() async throws {
        let engine = SyncEngine(directory: dir)
        SyncMock.handler = { _ in (200, SyncMock.body(#"{"changes":[{"seq":1,"entity":"like","id":"old","op":"upsert","ver":1,"data":{"liked":true}}],"next":5,"has_more":false}"#)) }
        try await engine.pull(try client())
        var calls = 0
        SyncMock.handler = { req in
            calls += 1
            let since = URLComponents(url: req.url!, resolvingAgainstBaseURL: false)!.queryItems!.first { $0.name == "since" }!.value!
            if calls == 1 { XCTAssertEqual(since, "5"); return (410, SyncMock.body(#"{"error":"resync_required"}"#)) }
            XCTAssertEqual(since, "0")
            return (200, SyncMock.body(#"{"changes":[{"seq":9,"entity":"like","id":"new","op":"upsert","ver":1,"data":{"liked":true}}],"next":9,"has_more":false}"#))
        }
        try await engine.pull(try client())
        let ids = await engine.likedIds()
        let cursor = await engine.cursor
        XCTAssertEqual(ids, ["new"])
        XCTAssertEqual(cursor, 9)
    }

    func testResendKeepsSameOpIdWhenServerOmitsResult() async throws {
        let engine = SyncEngine(directory: dir)
        try await engine.setLike("t", liked: true)
        var seen: [String] = []
        SyncMock.handler = { req in
            let ops = (SyncMock.jsonBody(req)["ops"] as? [[String: Any]]) ?? []
            let id = ops[0]["op_id"] as! String
            seen.append(id)
            if seen.count == 1 { return (200, SyncMock.body(#"{"results":[]}"#)) }  // el servidor omitió la op
            return (200, SyncMock.body(#"{"results":[{"op_id":"\#(id)","status":"applied"}]}"#))
        }
        try await engine.pushPending(try client())
        var pending = await engine.pending
        XCTAssertEqual(pending.count, 1)
        try await engine.pushPending(try client())
        pending = await engine.pending
        XCTAssertTrue(pending.isEmpty)
        XCTAssertEqual(seen.count, 2)
        XCTAssertEqual(seen[0], seen[1])
    }

    func testPendingUnlikeBeatsStalePull() async throws {
        let engine = SyncEngine(directory: dir)
        SyncMock.handler = { _ in (200, SyncMock.body(#"{"changes":[{"seq":1,"entity":"like","id":"x","op":"upsert","ver":1,"data":{"liked":true}}],"next":1,"has_more":false}"#)) }
        try await engine.pull(try client())
        try await engine.setLike("x", liked: false)
        let before = await engine.isLiked("x")
        XCTAssertFalse(before)
        try await engine.pull(try client())
        let after = await engine.isLiked("x")
        XCTAssertFalse(after)
    }

    func testUploadResumesFromServerOffsetAndCommits() async throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("up-\(UUID().uuidString).bin")
        try Data("0123456789".utf8).write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        var patches: [(Int, String)] = []
        SyncMock.handler = { req in
            let path = req.url!.path
            if path.hasSuffix("/api/uploads") { return (200, SyncMock.body(#"{"upload_id":"u1","chunk_size":4,"received":4,"path":"a.mp3"}"#)) }
            if req.httpMethod == "PATCH" {
                let offset = Int(req.value(forHTTPHeaderField: "Upload-Offset")!)!
                let chunk = String(decoding: SyncMock.rawBody(req), as: UTF8.self)
                patches.append((offset, chunk))
                if patches.count == 2 { return (409, SyncMock.body(#"{"error":"offset_mismatch","received":8}"#)) }
                return (200, SyncMock.body(#"{"received":\#(offset + chunk.utf8.count)}"#))
            }
            return (201, SyncMock.body(#"{"track_id":"t9","path":"a.mp3"}"#))
        }
        let result = try await client().upload(file: file, sha256: "ff", path: "a.mp3")
        XCTAssertEqual(result.trackId, "t9")
        XCTAssertEqual(patches.map(\.0), [4, 8, 8])
        XCTAssertEqual(patches.map(\.1), ["4567", "89", "89"])
    }

    func testUploadDedupeSkipsTransfer() async throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("up-\(UUID().uuidString).bin")
        try Data("abc".utf8).write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        SyncMock.handler = { _ in (200, SyncMock.body(#"{"exists":true,"track_id":"t1","path":"a.mp3"}"#)) }
        let result = try await client().upload(file: file, sha256: "aa", path: "a.mp3")
        XCTAssertEqual(result.exists, true)
        XCTAssertEqual(SyncMock.requests.count, 1)
    }

    func testHeadReturnsUploadOffset() async throws {
        SyncMock.handler = { _ in (200, Data()) }
        let offset = try await client().head(uploadId: "u1")
        XCTAssertEqual(offset, 42)
    }

    func test401ThrowsAuth() async throws {
        SyncMock.handler = { _ in (401, SyncMock.body("{}")) }
        do { _ = try await client().changes(since: 0); XCTFail("debía fallar") }
        catch { XCTAssertEqual(error as? SyncError, .auth) }
    }
}

private final class SyncMock: URLProtocol {
    static var handler: ((URLRequest) throws -> (Int, Data))?
    static var requests: [URLRequest] = []
    static var lastAuthorization: String?
    static func reset() { handler = nil; requests = []; lastAuthorization = nil }
    static func body(_ s: String) -> Data { Data(s.utf8) }
    static func rawBody(_ request: URLRequest) -> Data {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else { return Data() }
        stream.open(); defer { stream.close() }
        var data = Data(); var buffer = [UInt8](repeating: 0, count: 4096)
        while stream.hasBytesAvailable { let n = stream.read(&buffer, maxLength: buffer.count); if n <= 0 { break }; data.append(buffer, count: n) }
        return data
    }
    static func jsonBody(_ request: URLRequest) -> [String: Any] { (try? JSONSerialization.jsonObject(with: rawBody(request))) as? [String: Any] ?? [:] }
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        Self.requests.append(request)
        Self.lastAuthorization = request.value(forHTTPHeaderField: "Authorization")
        do {
            guard let handler = Self.handler else { throw URLError(.badServerResponse) }
            let (code, body) = try handler(request)
            var headers = ["Content-Type": "application/json"]
            if code == 200, body.isEmpty { headers["Upload-Offset"] = "42" }
            let response = HTTPURLResponse(url: request.url!, statusCode: code, httpVersion: nil, headerFields: headers)!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: body)
            client?.urlProtocolDidFinishLoading(self)
        } catch { client?.urlProtocol(self, didFailWithError: error) }
    }
    override func stopLoading() {}
}
