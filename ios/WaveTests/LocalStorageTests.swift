import Foundation
import XCTest
@testable import Wave

final class LocalStorageTests: XCTestCase {
    func testStorageManagerExposesSessionSubfoldersAsSeparateRows() {
        let songs = [
            LocalSong(id: "a", file: "a.wav", folder: "sesion/House", name: "A", artist: "Artist", duration: 1),
            LocalSong(id: "b", file: "b.wav", folder: "sesion/Techno/2025", name: "B", artist: "Artist", duration: 1),
            LocalSong(id: "c", file: "c.wav", folder: "Otra", name: "C", artist: "Artist", duration: 1)
        ]
        let rows = WaveStorageFolder.build(songs: songs, sizes: ["a": 10, "b": 20, "c": 30], customFolders: ["sesion/Live", "Empty"])
        XCTAssertEqual(Set(rows.map(\.id)), ["Otra", "sesion/House", "sesion/Techno", "sesion/Live", "Empty"])
        XCTAssertEqual(rows.first(where: { $0.id == "sesion/Techno" })?.bytes, 20)
        XCTAssertEqual(rows.first(where: { $0.id == "sesion/Techno" })?.songs.map(\.id), ["b"])
    }

    func testStorageSizesReportsExactByteCounts() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let storage = LocalLibraryStorage(root: root)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data(repeating: 0, count: 1234).write(to: root.appendingPathComponent("a.wav"))
        try Data(repeating: 0, count: 5678).write(to: root.appendingPathComponent("b.wav"))
        let songs = [
            LocalSong(id: "a", file: "a.wav", folder: "Colección", name: "A", artist: "Artist", duration: 1),
            LocalSong(id: "b", file: "b.wav", folder: "Colección", name: "B", artist: "Artist", duration: 1)
        ]
        let sizes = await storage.storageSizes(for: songs)
        XCTAssertEqual(sizes["a"], 1234)
        XCTAssertEqual(sizes["b"], 5678)
    }

    func testMoveAndCopyCreateRealDestinationFiles() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let storage = LocalLibraryStorage(root: root)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        let originalURL = root.appendingPathComponent("source.wav")
        try Data(repeating: 7, count: 32).write(to: originalURL)
        try await storage.save([LocalSong(id: "source", file: "source.wav", folder: "Origen", name: "Song", artist: "Artist", duration: 1)])

        let moved = try await storage.transfer(id: "source", to: "sesion/House", copy: false)
        let movedSong = try XCTUnwrap(moved.first)
        let movedURL = root.appendingPathComponent(movedSong.file)
        XCTAssertTrue(FileManager.default.fileExists(atPath: movedURL.path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: originalURL.path))
        XCTAssertEqual(movedSong.folder, "sesion/House")

        let copied = try await storage.transfer(id: "source", to: "Copias", copy: true)
        let copy = try XCTUnwrap(copied.first(where: { $0.id != "source" }))
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent(copy.file).path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: movedURL.path))
        let managedFolders = await storage.readManagedFolders()
        XCTAssertEqual(Set(managedFolders), ["Copias", "sesion", "sesion/House"])
    }

    func testDeleteRemovesFileAndManifestEntry() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let storage = LocalLibraryStorage(root: root)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data(repeating: 0, count: 10).write(to: root.appendingPathComponent("a.wav"))
        try Data(repeating: 0, count: 10).write(to: root.appendingPathComponent("b.wav"))
        let songs = [
            LocalSong(id: "a", file: "a.wav", folder: "Colección", name: "A", artist: "Artist", duration: 1),
            LocalSong(id: "b", file: "b.wav", folder: "Colección", name: "B", artist: "Artist", duration: 1)
        ]
        try await storage.save(songs)
        let remaining = try await storage.delete(ids: ["a"])
        XCTAssertEqual(remaining.map(\.id), ["b"])
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("a.wav").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("b.wav").path))
        let persisted = try await storage.read()
        XCTAssertEqual(persisted.map(\.id), ["b"])
    }

    func testDeleteToleratesAlreadyMissingFile() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let storage = LocalLibraryStorage(root: root)
        try await storage.save([LocalSong(id: "a", file: "missing.wav", folder: "Colección", name: "A", artist: "Artist", duration: 1)])
        let remaining = try await storage.delete(ids: ["a"])
        XCTAssertTrue(remaining.isEmpty)
    }
}
