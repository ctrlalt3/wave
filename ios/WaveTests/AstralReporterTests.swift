import XCTest
@testable import Wave

final class AstralReporterTests: XCTestCase {
    private func reporter(token: String? = "tok-secret", home: String = "/Users/someone") -> AstralReporter {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("astral-\(UUID().uuidString).json")
        addTeardownBlock { try? FileManager.default.removeItem(at: file) }
        return AstralReporter(file: file, token: token, home: home)
    }

    func testDisabledWithoutTokenCapturesNothing() {
        let r = reporter(token: nil)
        r.record(title: "t", message: "m")
        XCTAssertTrue(r.pending().isEmpty)
    }

    func testRedactsSecretsAndHome() {
        let r = reporter()
        r.record(title: "t", message: "Authorization: Bearer xyz123 y token=abc en /Users/someone/Music y tok-secret", stack: "at /Users/other/x")
        let item = r.pending()[0]
        XCTAssertFalse(item.message.contains("xyz123"))
        XCTAssertFalse(item.message.contains("abc"))
        XCTAssertFalse(item.message.contains("tok-secret"))
        XCTAssertFalse(item.message.contains("/Users/"))
        XCTAssertTrue(item.message.contains("[oculto]"))
        XCTAssertEqual(item.stack, "at ~/x")
    }

    func testQueueCapsItems() {
        let r = reporter()
        for i in 0..<(AstralReporter.maxItems + 5) { r.record(title: "t", message: "m\(i)") }
        let items = r.pending()
        XCTAssertEqual(items.count, AstralReporter.maxItems)
        XCTAssertEqual(items.last?.message, "m\(AstralReporter.maxItems + 4)")
    }

    func testQueueCapsBytes() {
        let r = reporter()
        let big = String(repeating: "x", count: 300_000)
        for _ in 0..<6 { r.record(title: "t", message: big) }
        XCTAssertLessThanOrEqual(r.pending().count, 3)
    }

    func testPayloadSerialization() throws {
        let report = AstralReport(title: "Fallo", message: "boom", stack: "s", extra: ["k": "v"])
        let json = try JSONSerialization.jsonObject(with: AstralReporter.payload(report)) as? [String: Any]
        XCTAssertEqual(json?["title"] as? String, "Fallo")
        XCTAssertEqual(json?["message"] as? String, "boom")
        XCTAssertEqual(json?["stack"] as? String, "s")
        XCTAssertNil(json?["logs"])
        XCTAssertNotNil(json?["created_at"])
    }

    func testPersistsAcrossInstances() {
        let r = reporter()
        r.record(title: "t", message: "m")
        let again = AstralReporter(file: AstralReporter.defaultFile.deletingLastPathComponent().appendingPathComponent("nope.json"), token: "x")
        XCTAssertTrue(again.pending().isEmpty)
        XCTAssertEqual(r.pending().count, 1)
    }
}
