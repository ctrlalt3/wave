import XCTest
@testable import Wave

final class AstralReporterTests: XCTestCase {
    func testFingerprintIgnoresNumbersAndAddresses() {
        let a = AstralReporter.fingerprint("MyError", "3   Wave   0x0000000102abcdef  play(id:) + 120")
        let b = AstralReporter.fingerprint("MyError", "7   Wave   0x0000000999111222  play(id:) + 48")
        XCTAssertEqual(a, b)
        XCTAssertNotEqual(a, AstralReporter.fingerprint("OtherError", "3   Wave   0x0000000102abcdef  play(id:) + 120"))
    }

    func testFingerprintSkipsReporterFrames() {
        let a = AstralReporter.fingerprint("E", "0 Wave AstralReporter.record\n1 Wave play(id:) + 4")
        XCTAssertNotEqual(a, AstralReporter.fingerprint("E", "0 Wave AstralReporter.record\n1 Wave seek(to:) + 4"))
    }

    func testSuggestionRejectsEmptyText() async {
        do { try await AstralReporter.shared.suggest("   ", section: "server"); XCTFail("Debe fallar") }
        catch { XCTAssertEqual(error as? AstralError, .empty) }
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

    func testOffByDefault() {
        XCTAssertFalse(ReportingOptIn.enabled(defaults: defaults()))
    }

    func testEnableStoresTokenForConfiguredServerAndDisableClearsIt() {
        let d = defaults()
        XCTAssertFalse(ReportingOptIn.enable(token: "  ", defaults: d))
        XCTAssertTrue(ReportingOptIn.enable(token: " relay-tok ", defaults: d))
        XCTAssertTrue(ReportingOptIn.enabled(defaults: d))
        XCTAssertEqual(ReportingOptIn.token(host: "relay-opt-in.example"), "relay-tok")
        ReportingOptIn.disable(defaults: d)
        XCTAssertFalse(ReportingOptIn.enabled(defaults: d))
        XCTAssertNil(ReportingOptIn.token(host: "relay-opt-in.example"))
    }
}
