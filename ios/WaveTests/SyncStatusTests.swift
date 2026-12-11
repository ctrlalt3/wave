import CryptoKit
import XCTest
@testable import Wave

final class SyncStatusTests: XCTestCase {
    private var root: URL!
    override func setUp() {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("wave-status-\(UUID().uuidString)")
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }
    override func tearDown() { try? FileManager.default.removeItem(at: root) }
    private func sha(_ data: Data) -> String { SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() }

    func testSummaryPriority() {
        XCTAssertEqual(SyncSummary.make(status: .idle, connected: false, pending: 3, hasSynced: true), .disconnected)
        XCTAssertEqual(SyncSummary.make(status: .offline, connected: true, pending: 0, hasSynced: true), .offline)
        XCTAssertEqual(SyncSummary.make(status: .syncing, connected: true, pending: 2, hasSynced: true), .syncing)
        XCTAssertEqual(SyncSummary.make(status: .idle, connected: true, pending: 2, hasSynced: true), .pending(2))
        XCTAssertEqual(SyncSummary.make(status: .idle, connected: true, pending: 0, hasSynced: true), .upToDate)
        XCTAssertEqual(SyncSummary.make(status: .idle, connected: true, pending: 0, hasSynced: false), .neverSynced)
        XCTAssertEqual(SyncSummary.make(status: .failed("x"), connected: true, pending: 0, hasSynced: true), .failed("x"))
        XCTAssertNil(SyncSummary.lastSyncText(nil))
    }

    func testServerDeletionNeverReachesSongsOnlyImportedOnThisPhone() async throws {
        let storage = LocalLibraryStorage(root: root)
        let data = Data("solo aquí".utf8)
        try data.write(to: root.appendingPathComponent("a.mp3"))
        try await storage.save([LocalSong(id: "1", file: "a.mp3", folder: "sesion/00sesion/dark", name: "a", artist: "F", duration: 1, contentHash: sha(data))])
        let plan = try await storage.previewTombstones([sha(data)])
        XCTAssertTrue(plan.isEmpty)
        let report = try await storage.applyTombstones([sha(data)])
        XCTAssertEqual(report.deleted, [])
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("a.mp3").path))
    }

    func testPreviewDeletesNothingAndApplyRunsExactlyWhatWasShown() async throws {
        let storage = LocalLibraryStorage(root: root)
        let a = Data("aaaa".utf8), b = Data("bbbbbb".utf8), edited = Data("orig".utf8)
        try a.write(to: root.appendingPathComponent("a.mp3"))
        try b.write(to: root.appendingPathComponent("b.mp3"))
        try edited.write(to: root.appendingPathComponent("e.mp3"))
        try await storage.save([
            LocalSong(id: "1", file: "a.mp3", folder: "F", name: "a", artist: "F", duration: 1, syncedHash: sha(a)),
            LocalSong(id: "2", file: "b.mp3", folder: "F", name: "b", artist: "F", duration: 1, syncedHash: sha(b)),
            LocalSong(id: "3", file: "e.mp3", folder: "F", name: "e", artist: "F", duration: 1, syncedHash: sha(edited)),
        ])
        try Data("orig y más".utf8).write(to: root.appendingPathComponent("e.mp3"))
        let shas: Set<String> = [sha(a), sha(b), sha(edited)]
        let plan = try await storage.previewTombstones(shas)
        XCTAssertEqual(plan.itemIds, ["1", "2"])
        XCTAssertEqual(plan.bytes, 10)
        XCTAssertEqual(plan.keptModified, ["3"])
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("a.mp3").path))
        // Aparece un tercer borrado después de mostrar la vista previa: no se ejecuta.
        let report = try await storage.applyTombstones(plan.shas, only: ["1"])
        XCTAssertEqual(report.deleted, ["1"])
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("b.mp3").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("e.mp3").path))
    }
}
