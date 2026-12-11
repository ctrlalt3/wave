import Foundation
import UIKit
import XCTest
@testable import Wave

final class LocalLibraryTests: XCTestCase {
    func testImportOwnsCopyAndSurvivesRestart() async throws {
        let temporary = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: temporary, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: temporary) }
        let source = temporary.appendingPathComponent("Canción #1.wav")
        try waveAudio().write(to: source)
        let root = temporary.appendingPathComponent("library")
        let storage = LocalLibraryStorage(root: root)
        let report = try await storage.importFiles([source])
        XCTAssertTrue(report.failures.isEmpty, report.failures.joined(separator: "\n"))
        XCTAssertEqual(report.songs.count, 1)
        let song = try XCTUnwrap(report.songs.first)
        XCTAssertEqual(song.name, "Canción #1")
        XCTAssertEqual(song.track.filename, "Canción #1.wav")
        XCTAssertGreaterThan(song.duration, 0)
        try FileManager.default.removeItem(at: source)
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent(song.file).path))
        let reopened = LocalLibraryStorage(root: root)
        let restored = try await reopened.read()
        XCTAssertEqual(restored.first?.id, song.id)
        var hidden = restored
        hidden[0].hidden = true
        try await reopened.save(hidden)
        let persisted = try await storage.read()
        XCTAssertEqual(persisted.first?.hidden, true)
    }

    func testFolderImportPreservesGroupsAndRejectsInvalidAudio() async throws {
        let temporary = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: temporary) }
        let folder = temporary.appendingPathComponent("Colección/Álbum", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try waveAudio().write(to: folder.appendingPathComponent("válida.wav"))
        try Data("invalid audio".utf8).write(to: folder.appendingPathComponent("inválida.mp3"))
        let storage = LocalLibraryStorage(root: temporary.appendingPathComponent("library"))
        let report = try await storage.importFiles([temporary.appendingPathComponent("Colección")])
        XCTAssertEqual(report.songs.count, 1)
        XCTAssertEqual(report.songs.first?.folder, "Colección/Álbum")
        XCTAssertEqual(report.failures.count, 1)
        let saved = try await storage.read()
        XCTAssertEqual(saved.count, 1)
        let audioCopies = try FileManager.default.contentsOfDirectory(at: temporary.appendingPathComponent("library"), includingPropertiesForKeys: nil).filter { $0.pathExtension != "json" }
        XCTAssertEqual(audioCopies.count, 1)
    }

    func testCorruptManifestIsNotOverwritten() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let manifest = root.appendingPathComponent("library.json")
        let original = Data("broken manifest".utf8)
        try original.write(to: manifest)
        let storage = LocalLibraryStorage(root: root)
        do {
            _ = try await storage.importFiles([])
            XCTFail("A corrupt library must not be replaced during import.")
        } catch { }
        XCTAssertEqual(try Data(contentsOf: manifest), original)
    }

    func testTrackSplitsArtistTitleOnlyWhenArtistIsFiller() {
        func track(_ name: String, _ artist: String) -> WaveTrack {
            LocalSong(id: "1", file: "1.wav", folder: "Mix/Verano", name: name, artist: artist, duration: 1).track
        }
        XCTAssertEqual(track("A - B", "Verano").name, "B")
        XCTAssertEqual(track("A - B", "Verano").artist, "A")
        XCTAssertEqual(track("A - B", "Música local").artist, "A")
        XCTAssertEqual(track("A - B", "Real").name, "A - B")
        XCTAssertEqual(track("A - B", "Real").artist, "Real")
        XCTAssertEqual(track("Solo", "Verano").artist, "Verano")
    }

    func testPlaylistFoldersIncludeParentsAndDeduplicateSharedFolders() {
        let songs = [
            LocalSong(id: "1", file: "1.wav", folder: "Colección/Álbum/Disco 1", name: "Uno", artist: "Artista", duration: 1),
            LocalSong(id: "2", file: "2.wav", folder: "Colección/Álbum/Disco 1", name: "Dos", artist: "Artista", duration: 1),
            LocalSong(id: "3", file: "3.wav", folder: "Colección/Otro álbum", name: "Tres", artist: "Artista", duration: 1)
        ]
        XCTAssertEqual(LocalSong.playlistFolders(for: songs), [
            "Colección", "Colección/Álbum", "Colección/Álbum/Disco 1", "Colección/Otro álbum"
        ])
        XCTAssertEqual(LocalSong.playlistFolders(for: []), [])
        XCTAssertEqual(LocalSong.childFolders(in: nil, songs: songs), ["Colección"])
        XCTAssertEqual(LocalSong.childFolders(in: "Colección", songs: songs), ["Colección/Álbum", "Colección/Otro álbum"])
        XCTAssertEqual(LocalSong.childFolders(in: "Colección/Álbum", songs: songs), ["Colección/Álbum/Disco 1"])
        XCTAssertEqual(LocalSong.childFolders(in: "Colección/Álbum/Disco 1", songs: songs), [])
        XCTAssertEqual(LocalSong.childFolders(in: "Colección/Ál", songs: songs), [])
    }

    func testReimportSkipsSameFilesAndRegistersChildPlaylists() async throws {
        let temporary = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: temporary) }
        let selected = temporary.appendingPathComponent("sesion")
        let album = selected.appendingPathComponent("House")
        try FileManager.default.createDirectory(at: album, withIntermediateDirectories: true)
        try waveAudio().write(to: album.appendingPathComponent("song.wav"))
        let storage = LocalLibraryStorage(root: temporary.appendingPathComponent("library"))
        let first = try await storage.importFiles([selected])
        let repeated = try await storage.importFiles([selected])
        XCTAssertEqual(first.playlistFolders, ["sesion/House"])
        XCTAssertEqual(repeated.playlistFolders, ["sesion/House"])
        XCTAssertEqual(repeated.skipped, 1)
        XCTAssertEqual(repeated.songs.count, 1)
        XCTAssertEqual(repeated.songs.first?.id, first.songs.first?.id)
    }

    func testReimportReusesCachedHashesWithoutRewritingUnchangedEntries() async throws {
        let temporary = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: temporary) }
        let selected = temporary.appendingPathComponent("sesion")
        let album = selected.appendingPathComponent("House")
        try FileManager.default.createDirectory(at: album, withIntermediateDirectories: true)
        try waveAudio().write(to: album.appendingPathComponent("song.wav"))
        let libraryRoot = temporary.appendingPathComponent("library")
        let storage = LocalLibraryStorage(root: libraryRoot)
        _ = try await storage.importFiles([selected])
        let second = try await storage.importFiles([selected])
        XCTAssertEqual(second.skipped, 1)
        let manifest = libraryRoot.appendingPathComponent("library.json")
        let manifestAfterSecondCall = try Data(contentsOf: manifest)
        let third = try await storage.importFiles([selected])
        XCTAssertEqual(third.skipped, 1)
        XCTAssertEqual(try Data(contentsOf: manifest), manifestAfterSecondCall,
                       "An unchanged library must not be re-stamped or rewritten (hash, size and mtime live in library.json).")
    }

    func testLegacyManifestMigratesOnceAndDoesNotRereadFiles() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        try waveAudio().write(to: root.appendingPathComponent("a.wav"))
        let legacy = #"[{"id":"a","file":"a.wav","folder":"F","name":"A","artist":"X","duration":1,"hidden":false}]"#
        try Data(legacy.utf8).write(to: root.appendingPathComponent("library.json"))

        let first = LocalLibraryStorage(root: root)
        let migrated = try await first.stampHashes()
        XCTAssertNotNil(migrated[0].contentHash)
        XCTAssertNotNil(migrated[0].size)
        XCTAssertNotNil(migrated[0].mtime)
        let firstReads = await first.fingerprintCount
        XCTAssertEqual(firstReads, 1)

        // Arranque siguiente con la biblioteca sin cambios: ninguna lectura de archivo.
        let second = LocalLibraryStorage(root: root)
        let again = try await second.stampHashes()
        XCTAssertEqual(again[0].contentHash, migrated[0].contentHash)
        let secondReads = await second.fingerprintCount
        XCTAssertEqual(secondReads, 0)

        // Si el archivo cambia (size/mtime), se recalcula.
        try waveAudio(bytes: 4000).write(to: root.appendingPathComponent("a.wav"))
        let third = LocalLibraryStorage(root: root)
        let changed = try await third.stampHashes()
        XCTAssertNotEqual(changed[0].contentHash, migrated[0].contentHash)
        let thirdReads = await third.fingerprintCount
        XCTAssertEqual(thirdReads, 1)
    }

    func testImportOf2000SongsUsesBoundedWrites() async throws {
        let temporary = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: temporary) }
        let folder = temporary.appendingPathComponent("Bulk", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let audio = waveAudio(bytes: 800)
        for index in 0..<2000 { try audio.write(to: folder.appendingPathComponent(String(format: "t%04d.wav", index))) }
        let storage = LocalLibraryStorage(root: temporary.appendingPathComponent("library"))
        let report = try await storage.importFiles([folder])
        XCTAssertEqual(report.songs.count, 2000)
        XCTAssertTrue(report.failures.isEmpty)
        let writes = await storage.saveCount
        XCTAssertLessThanOrEqual(writes, 2000 / LocalLibraryStorage.importBatchSize + 1)
        let stored = try await storage.read()
        XCTAssertEqual(stored.count, 2000)
        XCTAssertTrue(stored.allSatisfy { $0.contentHash != nil && $0.size != nil && $0.mtime != nil })

        // Reimportar no relee la biblioteca ya guardada (solo hashea los archivos de origen).
        let again = LocalLibraryStorage(root: temporary.appendingPathComponent("library"))
        let report2 = try await again.importFiles([folder])
        XCTAssertEqual(report2.skipped, 2000)
        let reads = await again.fingerprintCount
        XCTAssertEqual(reads, 2000)
    }

    private func waveAudio(bytes: Int = 44100 * 2) -> Data {
        let samples = Data(repeating: 0, count: bytes)
        var data = Data("RIFF".utf8)
        func append<T: FixedWidthInteger>(_ value: T) {
            var littleEndian = value.littleEndian
            withUnsafeBytes(of: &littleEndian) { data.append(contentsOf: $0) }
        }
        append(UInt32(36 + samples.count))
        data.append(Data("WAVEfmt ".utf8))
        append(UInt32(16)); append(UInt16(1)); append(UInt16(1))
        append(UInt32(44100)); append(UInt32(88200)); append(UInt16(2)); append(UInt16(16))
        data.append(Data("data".utf8)); append(UInt32(samples.count)); data.append(samples)
        return data
    }
}

final class FlacArtworkTests: XCTestCase {
    @MainActor
    func testReadsFlacPictureBlock() async throws {
        let png = UIGraphicsImageRenderer(size: CGSize(width: 8, height: 8)).pngData { context in
            UIColor.red.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 8, height: 8))
        }
        func u32(_ value: Int) -> Data { Data((0..<4).map { UInt8(truncatingIfNeeded: value >> (24 - 8 * $0)) }) }
        func block(_ type: Int, _ body: Data) -> Data { u32(type << 24 | body.count) + body }
        let mime = Data("image/png".utf8)
        let picture = u32(3) + u32(mime.count) + mime + u32(0) + Data(count: 16) + u32(png.count) + png
        let streamInfo = block(0, Data(count: 34))
        let magic = Data("fLaC".utf8)

        func artwork(_ contents: Data) async throws -> UIImage? {
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".flac")
            try contents.write(to: url)
            defer { try? FileManager.default.removeItem(at: url) }
            return await ArtworkCache.shared.image(remote: nil, audio: url)
        }
        let found = try await artwork(magic + streamInfo + block(0x86, picture))
        XCTAssertNotNil(found)
        let missing = try await artwork(magic + block(0x80, Data(count: 34)))
        XCTAssertNil(missing)
        let truncated = try await artwork(magic + streamInfo + block(0x86, picture).dropLast(20))
        XCTAssertNil(truncated)
    }
}
