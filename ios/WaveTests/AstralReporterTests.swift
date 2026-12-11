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

final class ReportingOptInTests: XCTestCase {
    private func defaults() -> UserDefaults {
        let suite = "reporting-\(UUID().uuidString)"
        let d = UserDefaults(suiteName: suite)!
        d.set("https://relay-opt-in.example", forKey: WaveServer.key)
        addTeardownBlock { d.removePersistentDomain(forName: suite); WaveKeychain.delete(host: "relay|relay-opt-in.example") }
        return d
    }

    func testOffByDefaultSendsNothing() {
        let d = defaults()
        XCTAssertFalse(ReportingOptIn.enabled(defaults: d))
        XCTAssertNil(AstralRelaySender.configured(defaults: d, info: [:]))
    }

    func testEnableUsesConfiguredServerAndDisableClearsTokenAndQueue() {
        let d = defaults()
        XCTAssertFalse(ReportingOptIn.enable(token: "  ", defaults: d))
        XCTAssertTrue(ReportingOptIn.enable(token: " relay-tok ", defaults: d))
        let sender = AstralRelaySender.configured(defaults: d, info: [:])
        XCTAssertEqual(sender?.token, "relay-tok")
        XCTAssertEqual(sender?.endpoint.absoluteString, "https://relay-opt-in.example/api/relay/errors")
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("astral-\(UUID().uuidString).json")
        addTeardownBlock { try? FileManager.default.removeItem(at: file) }
        let reporter = AstralReporter(file: file, token: nil, relay: { true })
        reporter.record(title: "t", message: "m")
        ReportingOptIn.disable(reporter: reporter, defaults: d)
        XCTAssertTrue(reporter.pending().isEmpty)
        XCTAssertNil(ReportingOptIn.token(host: "relay-opt-in.example"))
        XCTAssertNil(AstralRelaySender.configured(defaults: d, info: [:]))
    }
}

final class AstralRelayUpdatesTests: XCTestCase {
    func testFetchesWhitelistedFieldsAndAcksThroughRelay() async {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [RelayUpdatesProtocol.self]
        RelayUpdatesProtocol.requests = []
        let sender = AstralRelaySender(token: "relay-tok", endpoint: URL(string: "https://relay.example/api/relay/errors")!, session: URLSession(configuration: configuration))
        let updates = await sender.updates()
        XCTAssertEqual(updates, [["id": "u1", "title": "Mejora", "message": "Texto"]])
        let calls = RelayUpdatesProtocol.requests
        XCTAssertEqual(calls.map { $0.url?.path }, ["/api/relay/updates", "/api/relay/updates/ack"])
        XCTAssertEqual(calls.map { $0.value(forHTTPHeaderField: "X-Relay-Token") }, ["relay-tok", "relay-tok"])
        XCTAssertEqual(calls.last?.httpMethod, "POST")
    }
}

private final class RelayUpdatesProtocol: URLProtocol {
    nonisolated(unsafe) static var requests: [URLRequest] = []
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        Self.requests.append(request)
        let isGet = request.httpMethod == "GET"
        let body = isGet ? #"{"updates":[{"id":"u1","title":"Mejora","message":"Texto","secreto":"x"},{"id":"u2"}]}"# : #"{"accepted":1}"#
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}
