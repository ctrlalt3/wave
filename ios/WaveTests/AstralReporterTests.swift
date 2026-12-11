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
