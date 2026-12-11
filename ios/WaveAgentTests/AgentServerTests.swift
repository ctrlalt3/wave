#if WAVE_AGENT
import Network
import XCTest
@testable import WaveAgent

final class AgentServerTests: XCTestCase {
    private func send(_ json: String) async throws -> [String: Any] {
        let data = await AgentServer.handle(Data(json.utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    private func assertError(_ json: String, _ error: String? = nil, file: StaticString = #filePath, line: UInt = #line) async throws {
        let response = try await send(json)
        XCTAssertEqual(response["ok"] as? Bool, false, file: file, line: line)
        if let error { XCTAssertEqual(response["error"] as? String, error, file: file, line: line) }
    }

    func testInvalidJSONFails() async throws {
        try await assertError("not json", "invalid_json")
        try await assertError("{\"cmd\":", "invalid_json")
    }

    func testUnknownCommandFails() async throws {
        try await assertError(#"{"cmd":"nope"}"#, "unknown_cmd")
    }

    func testStateHasScreenPlayerAndQueue() async throws {
        let response = try await send(#"{"cmd":"state"}"#)
        XCTAssertEqual(response["ok"] as? Bool, true)
        XCTAssertNotNil(response["screen"] as? [String: Any])
        XCTAssertNotNil(response["player"] as? [String: Any])
        let queue = try XCTUnwrap(response["queue"] as? [String: Any])
        XCTAssertNotNil(queue["total"] as? Int)
        XCTAssertNotNil(queue["window"] as? [[String: Any]])
    }

    func testStateQueueLimitIsCapped() async throws {
        let response = try await send(#"{"cmd":"state","queueLimit":100000}"#)
        let queue = try XCTUnwrap(response["queue"] as? [String: Any])
        let window = try XCTUnwrap(queue["window"] as? [[String: Any]])
        XCTAssertLessThanOrEqual(window.count, 101)
    }

    func testTransportWithoutSongReturnsError() async throws {
        for op in ["pause", "resume", "toggle"] {
            try await assertError(#"{"cmd":"act","op":"\#(op)"}"#, "no_current")
        }
    }

    func testSeekWithNonNumberFails() async throws {
        try await assertError(#"{"cmd":"act","op":"seek","at":"abc"}"#)
    }

    func testSelectWithInvalidSectionFails() async throws {
        try await assertError(#"{"cmd":"act","op":"select","value":"nope"}"#, "unknown_section")
    }

    func testUnknownOpFails() async throws {
        try await assertError(#"{"cmd":"act","op":"nope"}"#, "unknown_op")
    }

    // Opens a real loopback connection, writes `payload` and returns the first `count` response lines.
    private func exchange(_ payload: Data, lines count: Int) async throws -> [String] {
        AgentServer.shared.start()
        let connection = NWConnection(host: "127.0.0.1", port: AgentServer.port, using: .tcp)
        defer { connection.cancel() }
        let ready = expectation(description: "ready")
        connection.stateUpdateHandler = { if case .ready = $0 { ready.fulfill() } }
        connection.start(queue: .global())
        await fulfillment(of: [ready], timeout: 5)
        connection.send(content: payload, completion: .idempotent)
        var received = Data()
        while received.filter({ $0 == 10 }).count < count {
            let chunk: Data? = await withCheckedContinuation { continuation in
                connection.receive(minimumIncompleteLength: 1, maximumLength: 16 * 1024) { data, _, _, _ in continuation.resume(returning: data) }
            }
            guard let chunk else { break }
            received += chunk
        }
        return String(decoding: received, as: UTF8.self).split(separator: "\n").map(String.init)
    }

    func testOversizedLineClosesConnection() async throws {
        let payload = Data(repeating: 0x61, count: AgentServer.maxLine + 1024)
        let lines = try await exchange(payload, lines: 1)
        XCTAssertEqual(lines.first, #"{"ok":false,"error":"line_too_long"}"#)
    }

    func testTwoCommandsInOnePacketGetTwoResponses() async throws {
        let payload = Data("{\"cmd\":\"nope\"}\n{\"cmd\":\"state\"}\n".utf8)
        let lines = try await exchange(payload, lines: 2)
        XCTAssertEqual(lines.count, 2)
        XCTAssertEqual(lines.first?.contains("unknown_cmd"), true)
        XCTAssertEqual(lines.last?.contains(#""ok":true"#), true)
    }

    private func filled(capacity: Int, count: Int) -> AgentLog {
        let log = AgentLog(capacity: capacity)
        for index in 1...count { log.append("info", "cmd", "m\(index)") }
        return log
    }

    func testTailWithoutSinceReturnsLastEntriesAscending() {
        let page = filled(capacity: 10, count: 6).page(since: nil, limit: 2, boot: nil)
        XCTAssertEqual(page.entries.map(\.seq), [5, 6])
        XCTAssertEqual(page.next, 6)
        XCTAssertFalse(page.dropped)
    }

    func testTailAfterOverflowWithSmallLimit() {
        let page = filled(capacity: 3, count: 5).page(since: nil, limit: 2, boot: nil)
        XCTAssertEqual(page.entries.map(\.seq), [4, 5])
        XCTAssertFalse(page.dropped)
    }

    func testTailAfterOverflowWithoutSinceIsNotDropped() {
        let page = filled(capacity: 3, count: 5).page(since: nil, limit: 100, boot: nil)
        XCTAssertEqual(page.entries.map(\.seq), [3, 4, 5])
        XCTAssertFalse(page.dropped)
    }

    func testPagingWithLimitBelowPending() {
        let log = filled(capacity: 10, count: 6)
        let first = log.page(since: 1, limit: 2, boot: nil)
        XCTAssertEqual(first.entries.map(\.seq), [2, 3])
        XCTAssertEqual(first.next, 3)
        XCTAssertEqual(log.page(since: first.next, limit: 2, boot: nil).entries.map(\.seq), [4, 5])
    }

    func testOverflowSetsDropped() {
        let log = filled(capacity: 3, count: 5)
        XCTAssertTrue(log.page(since: 1, limit: 100, boot: nil).dropped)
        XCTAssertFalse(log.page(since: 2, limit: 100, boot: nil).dropped)
    }

    func testSinceBeyondLastRestartsFromOldest() {
        let page = filled(capacity: 3, count: 5).page(since: 99, limit: 100, boot: nil)
        XCTAssertTrue(page.dropped)
        XCTAssertEqual(page.entries.map(\.seq), [3, 4, 5])
    }

    func testDifferentBootRestartsFromOldest() {
        let page = filled(capacity: 3, count: 5).page(since: 4, limit: 100, boot: "otro")
        XCTAssertTrue(page.dropped)
        XCTAssertEqual(page.entries.map(\.seq), [3, 4, 5])
    }

    func testDifferentBootWithEmptyBufferReturnsNextZero() {
        let page = AgentLog(capacity: 3).page(since: nil, limit: 100, boot: "otro")
        XCTAssertTrue(page.entries.isEmpty)
        XCTAssertEqual(page.next, 0)
        XCTAssertTrue(page.dropped)
    }

    func testInvalidLimitReturnsInvalidLimit() async {
        let bad = await AgentServer.handle(Data(#"{"cmd":"logs","limit":0}"#.utf8), log: AgentLog(capacity: 3))
        XCTAssertTrue(String(decoding: bad, as: UTF8.self).contains("invalid_limit"))
    }

    func testUnknownCmdIsLoggedWithoutReceivedValue() async {
        let log = AgentLog(capacity: 3)
        _ = await AgentServer.handle(Data(#"{"cmd":"SECRET"}"#.utf8), log: log)
        let logged = log.page(since: nil, limit: 100, boot: nil).entries.map(\.msg).joined()
        XCTAssertTrue(logged.contains("unknown_cmd"))
        XCTAssertFalse(logged.contains("SECRET"))
    }

    func testInvalidJSONIsLoggedWithoutBody() async {
        let log = AgentLog(capacity: 3)
        _ = await AgentServer.handle(Data("SECRET not json".utf8), log: log)
        let logged = log.page(since: nil, limit: 100, boot: nil).entries.map(\.msg).joined()
        XCTAssertTrue(logged.contains("invalid_json"))
        XCTAssertFalse(logged.contains("SECRET"))
    }

    func testLogsLimitAboveMaxIsClampedTo500() async throws {
        let log = AgentLog(capacity: 600)
        for index in 1...600 { log.append("info", "cmd", "m\(index)") }
        let data = await AgentServer.handle(Data(#"{"cmd":"logs","limit":100000}"#.utf8), log: log)
        let response = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        let entries = try XCTUnwrap(response["entries"] as? [[String: Any]])
        XCTAssertEqual(entries.count, 500)
        XCTAssertEqual(response["next"] as? Int, 600)
    }

    func testActOkLogsExactlyOneEntryPerRequest() async throws {
        let log = AgentLog(capacity: 10)
        _ = await AgentServer.handle(Data(#"{"cmd":"act","op":"shuffle"}"#.utf8), log: log)
        XCTAssertEqual(log.page(since: nil, limit: 100, boot: nil).entries.count, 1)
        _ = await AgentServer.handle(Data(#"{"cmd":"act","op":"shuffle"}"#.utf8), log: log)
        let entries = log.page(since: nil, limit: 100, boot: nil).entries
        XCTAssertEqual(entries.map(\.msg), ["act ok", "act ok"])
    }

    func testSuccessfulStateAndLogsAreNotLogged() async {
        let log = AgentLog(capacity: 10)
        _ = await AgentServer.handle(Data(#"{"cmd":"state"}"#.utf8), log: log)
        _ = await AgentServer.handle(Data(#"{"cmd":"logs"}"#.utf8), log: log)
        XCTAssertTrue(log.page(since: nil, limit: 100, boot: nil).entries.isEmpty)
    }

    func testOversizedLineIsLoggedFromReceive() async throws {
        let before = AgentLog.shared.page(since: nil, limit: 1, boot: nil).next
        _ = try await exchange(Data(repeating: 0x61, count: AgentServer.maxLine + 1024), lines: 1)
        let logged = AgentLog.shared.page(since: before, limit: 500, boot: nil).entries
        XCTAssertTrue(logged.contains { $0.source == "cmd" && $0.msg == "line_too_long" })
    }

    @MainActor func testRepeatedStartDoesNotDuplicatePlayerErrors() async throws {
        AgentServer.shared.start()
        AgentServer.shared.start()
        try await Task.sleep(nanoseconds: 300_000_000)
        let marker = "dup-check-\(UUID().uuidString)"
        WavePlayer.shared.error = marker
        try await Task.sleep(nanoseconds: 300_000_000)
        let logged = AgentLog.shared.page(since: nil, limit: 500, boot: nil).entries
        XCTAssertEqual(logged.filter { $0.source == "player" && $0.msg == marker }.count, 1)
        WavePlayer.shared.error = nil
    }

    func testLogTruncatesAndKeepsHostOnly() {
        let log = AgentLog(capacity: 2)
        log.append("error", "player", AgentLog.sanitize("fallo https://host.example/a?token=x " + String(repeating: "a", count: 3000)))
        let msg = log.page(since: nil, limit: 1, boot: nil).entries[0].msg
        XCTAssertLessThanOrEqual(msg.utf8.count, 1024)
        XCTAssertTrue(msg.contains("host.example"))
        XCTAssertFalse(msg.contains("token"))
    }

    func testFiniteReplacesNonFiniteWithZero() {
        XCTAssertEqual(AgentServer.finite(.nan), 0)
        XCTAssertEqual(AgentServer.finite(.infinity), 0)
        XCTAssertEqual(AgentServer.finite(12.5), 12.5)
    }
}
#endif

#if WAVE_AGENT
final class AgentTokenTests: XCTestCase {
    private final class FakeStore: AgentTokenStore {
        var saved: String?
        func load() -> String? { saved }
        func save(_ token: String) { saved = token }
    }
    private final class FakeSession: AgentSession {
        var cancelled = false
        func cancel() { cancelled = true }
    }

    private func makeServer() -> (AgentServer, FakeStore) {
        let store = FakeStore()
        var n = 0
        let tokens = AgentToken(store: store, make: { n += 1; return "token-\(n)" })
        return (AgentServer(tokens: tokens), store)
    }

    func testRegenerateChangesTokenAndRejectsTheOldOne() {
        let (server, store) = makeServer()
        let old = server.tokens.currentToken
        XCTAssertEqual(store.saved, old)
        let fresh = server.regenerateToken()
        XCTAssertNotEqual(fresh, old)
        XCTAssertEqual(server.tokens.currentToken, fresh)
        XCTAssertEqual(store.saved, fresh)
        XCTAssertFalse(AgentServer.tokenMatches(old, expected: server.tokens.currentToken))
        XCTAssertTrue(AgentServer.tokenMatches(fresh, expected: server.tokens.currentToken))
    }

    func testRegenerateClosesOpenSessions() {
        let (server, _) = makeServer()
        let a = FakeSession(), b = FakeSession()
        server.register(a, id: ObjectIdentifier(a))
        server.register(b, id: ObjectIdentifier(b))
        XCTAssertEqual(server.openSessionCount(), 2)
        server.regenerateToken()
        XCTAssertTrue(a.cancelled && b.cancelled)
        XCTAssertEqual(server.openSessionCount(), 0)
    }

    func testStoredTokenIsReused() {
        let store = FakeStore()
        store.saved = "kept"
        XCTAssertEqual(AgentToken(store: store).currentToken, "kept")
    }
}
#endif
