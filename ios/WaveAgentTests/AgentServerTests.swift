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

    func testFiniteReplacesNonFiniteWithZero() {
        XCTAssertEqual(AgentServer.finite(.nan), 0)
        XCTAssertEqual(AgentServer.finite(.infinity), 0)
        XCTAssertEqual(AgentServer.finite(12.5), 12.5)
    }
}
#endif
