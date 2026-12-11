import Foundation
import XCTest
@testable import Wave

final class ServerSettingsTests: XCTestCase {
    private func defaults() throws -> UserDefaults {
        let name = "WaveServerTests." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: name))
        addTeardownBlock { defaults.removePersistentDomain(forName: name) }
        return defaults
    }
    func testMissingOrBlankServerHasNoDefaultDomain() throws {
        let settings = try defaults()
        XCTAssertEqual(WaveServer.address(defaults: settings), "")
        settings.set(" \n ", forKey: WaveServer.key)
        XCTAssertEqual(WaveServer.address(defaults: settings), "")
    }
    func testCustomServerIsPreservedAndTrimmed() throws {
        let settings = try defaults()
        settings.set(" https://example.com/music/ ", forKey: WaveServer.key)
        XCTAssertEqual(WaveServer.address(defaults: settings), "https://example.com/music/")
    }
}
