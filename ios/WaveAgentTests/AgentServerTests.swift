#if WAVE_AGENT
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
}
#endif
