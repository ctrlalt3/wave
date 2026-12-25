import XCTest
@testable import Wave

private func change(_ json: String) -> SyncChange {
    try! JSONDecoder().decode(SyncChange.self, from: Data(json.utf8))
}

private func upsert(_ sha: String, _ aliases: [String]) -> SyncChange {
    let list = aliases.map { "\"\($0)\"" }.joined(separator: ",")
    return change(#"{"seq":1,"entity":"track","id":"\#(sha)","op":"upsert","data":{"sha256":"\#(sha)","size":3,"path":"\#(aliases.first ?? "")","aliases":[\#(list)]}}"#)
}

private func removal(_ sha: String) -> SyncChange {
    change(#"{"seq":2,"entity":"track","id":"\#(sha)","op":"delete"}"#)
}

final class SessionIndexTests: XCTestCase {
    func testTreeUsesEveryAliasAndIgnoresOtherFolders() {
        var index = SessionIndex()
        index.apply(upsert("a", ["Pop/x.mp3", "sesion/DJ/hard/vocal/x.mp3", "sesion/DJ/dark/x.mp3"]))
        index.apply(upsert("b", ["sesion/DJ/hard/K Ø Z L Ø V.mp3"]))
        XCTAssertEqual(index.subfolders(of: "sesion"), ["sesion/DJ"])
        XCTAssertEqual(index.subfolders(of: "sesion/DJ"), ["sesion/DJ/dark", "sesion/DJ/hard"])
        XCTAssertEqual(index.subfolders(of: "sesion/DJ/hard"), ["sesion/DJ/hard/vocal"])
        XCTAssertEqual(index.songs(in: "sesion/DJ/hard"), ["sesion/DJ/hard/K Ø Z L Ø V.mp3"])
        XCTAssertEqual(index.songs(in: "sesion/DJ/hard/vocal"), ["sesion/DJ/hard/vocal/x.mp3"])
        XCTAssertEqual(index.tree(under: "sesion/DJ/hard").count, 2)
        XCTAssertNil(index.files["Pop/x.mp3"])
    }

    func testRemovedAliasAndDeletedTrackWaitForConfirmation() {
        var index = SessionIndex()
        index.apply(upsert("a", ["sesion/DJ/hard/x.mp3", "sesion/DJ/dark/x.mp3"]))
        index.apply(upsert("a", ["sesion/DJ/dark/x.mp3"]))
        XCTAssertEqual(Array(index.deleted.keys), ["sesion/DJ/hard/x.mp3"])
        XCTAssertEqual(index.songs(in: "sesion/DJ/hard"), ["sesion/DJ/hard/x.mp3"], "sigue visible hasta confirmar")
        index.apply(removal("a"))
        XCTAssertTrue(index.files.isEmpty)
        XCTAssertEqual(index.deleted.count, 2)
    }

    func testResyncKeepsUploadsAndRecoversAnnouncedPaths() {
        var index = SessionIndex()
        index.apply(upsert("a", ["sesion/DJ/a.mp3"]))
        index.apply(upsert("b", ["sesion/DJ/b.mp3"]))
        index.files["sesion/DJ/new.mp3"] = SessionFile(sha: "c", size: 1, duration: 0)
        index.uploads = ["sesion/DJ/new.mp3"]
        index.reset()
        index.apply(upsert("a", ["sesion/DJ/a.mp3"]))
        XCTAssertEqual(index.files.keys.sorted(), ["sesion/DJ/a.mp3", "sesion/DJ/new.mp3"])
        XCTAssertEqual(Array(index.deleted.keys), ["sesion/DJ/b.mp3"])
    }

    func testUnsentDeletionDoesNotReappearAndReplacementIsReported() {
        var index = SessionIndex()
        index.apply(upsert("a", ["sesion/DJ/a.mp3"]), hidden: ["sesion/DJ/a.mp3"])
        XCTAssertTrue(index.files.isEmpty)
        index.apply(upsert("a", ["sesion/DJ/a.mp3"]))
        let replaced = index.apply(upsert("b", ["sesion/DJ/a.mp3"]))
        XCTAssertEqual(replaced.map(\.old.sha), ["a"])
        XCTAssertEqual(index.files["sesion/DJ/a.mp3"]?.sha, "b")
    }

    func testAllFoldersListsEachFolderBeforeItsChildren() {
        var index = SessionIndex()
        index.folders = ["sesion/b", "sesion/a/hard", "sesion/a"]
        XCTAssertEqual(index.allFolders(), ["sesion/a", "sesion/a/hard", "sesion/b"])
    }

    func testEmptyServerFoldersAreListed() {
        var index = SessionIndex()
        index.apply(upsert("a", ["sesion/suelta.mp3"]))
        index.folders = ["sesion/00sesion", "sesion/00sesion/dark"]
        XCTAssertEqual(index.subfolders(of: "sesion"), ["sesion/00sesion"])
        XCTAssertEqual(index.subfolders(of: "sesion/00sesion"), ["sesion/00sesion/dark"])
        XCTAssertEqual(index.songs(in: "sesion"), ["sesion/suelta.mp3"])
    }

    func testIndexSavedWithoutFoldersStillLoads() throws {
        let saved = Data(#"{"files":{},"deleted":{},"uploads":["sesion/DJ/a.mp3"]}"#.utf8)
        XCTAssertEqual(try JSONDecoder().decode(SessionIndex.self, from: saved).uploads, ["sesion/DJ/a.mp3"])
    }

    func testOldServerAsksToBeUpdated() {
        XCTAssertEqual(WaveAPI.sessionError(status: 404, data: Data("<html>".utf8)), WaveAPI.outdatedServer)
        XCTAssertNotEqual(WaveAPI.sessionError(status: 404, data: Data(#"{"error":"not_available"}"#.utf8)), WaveAPI.outdatedServer)
    }

    func testImportNeedsAFolderInsideASession() {
        XCTAssertFalse(SessionIndex.acceptsImport("sesion"))
        XCTAssertFalse(SessionIndex.acceptsImport("Pop"))
        XCTAssertFalse(SessionIndex.acceptsImport("sesion/../Pop"))
        XCTAssertTrue(SessionIndex.acceptsImport("sesion/DJ/dark/vocal"))
    }
}

@MainActor
final class SessionCoordinatorTests: XCTestCase {
    private var base: URL!
    private var sync: SyncCoordinator!

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("session-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        sync = SyncCoordinator(directory: base.appendingPathComponent("Sync")) { nil }
    }
    override func tearDown() async throws { try? FileManager.default.removeItem(at: base) }

    private func file(_ name: String, _ contents: String) throws -> URL {
        let folder = base.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appendingPathComponent(name)
        try Data(contents.utf8).write(to: url)
        return url
    }
    private func exists(_ path: String) -> Bool { FileManager.default.fileExists(atPath: sync.sessionURL(path).path) }

    func testImportCopiesIntoSubfolderKeepingBothWhenContentDiffers() async throws {
        let failures = await sync.importIntoSession([try file("tema.mp3", "uno")], folder: "sesion/DJ/dark/vocal")
        XCTAssertTrue(failures.isEmpty)
        _ = await sync.importIntoSession([try file("tema.mp3", "dos")], folder: "sesion/DJ/dark/vocal")
        _ = await sync.importIntoSession([try file("tema.mp3", "uno")], folder: "sesion/DJ/dark/vocal")
        let expected = ["sesion/DJ/dark/vocal/tema (2).mp3", "sesion/DJ/dark/vocal/tema.mp3"]
        XCTAssertEqual(sync.session.uploads.sorted(), expected)
        XCTAssertTrue(expected.allSatisfy(exists))
        // La cola de subida sobrevive a un reinicio.
        let reborn = SyncCoordinator(directory: base.appendingPathComponent("Sync")) { nil }
        XCTAssertEqual(reborn.session.uploads.sorted(), expected)
    }

    func testSameSongInTwoFoldersIsListedInBothButStoredOnce() async throws {
        _ = await sync.importIntoSession([try file("tema.mp3", "uno")], folder: "sesion/DJ/a")
        _ = await sync.importIntoSession([try file("tema.mp3", "uno")], folder: "sesion/DJ/b")
        XCTAssertEqual(sync.session.songs(in: "sesion/DJ/a"), ["sesion/DJ/a/tema.mp3"])
        XCTAssertEqual(sync.session.songs(in: "sesion/DJ/b"), ["sesion/DJ/b/tema.mp3"])
        let ids = try ["sesion/DJ/a/tema.mp3", "sesion/DJ/b/tema.mp3"].map {
            try FileManager.default.attributesOfItem(atPath: sync.sessionURL($0).path)[.systemFileNumber] as? Int
        }
        XCTAssertEqual(ids[0], ids[1], "un solo archivo en disco")
    }

    func testImportingAFolderAtTheRootKeepsItsSubfolders() async throws {
        let source = base.appendingPathComponent("00sesion", isDirectory: true)
        try FileManager.default.createDirectory(at: source.appendingPathComponent("dark/vocal"), withIntermediateDirectories: true)
        try Data("uno".utf8).write(to: source.appendingPathComponent("a.mp3"))
        try Data("dos".utf8).write(to: source.appendingPathComponent("dark/vocal/b.flac"))
        try Data("no".utf8).write(to: source.appendingPathComponent("notas.txt"))
        let failures = await sync.importIntoSession([source], folder: "sesion")
        XCTAssertTrue(failures.isEmpty, failures.joined())
        XCTAssertEqual(sync.session.uploads.sorted(), ["sesion/00sesion/a.mp3", "sesion/00sesion/dark/vocal/b.flac"])
    }

    func testImportOutsideASessionIsRejected() async throws {
        let failures = await sync.importIntoSession([try file("tema.mp3", "uno")], folder: "sesion")
        XCTAssertEqual(failures.count, 1)
        XCTAssertTrue(sync.session.files.isEmpty)
    }

    func testSessionSongUsesLocalLibraryCopyBySha() async throws {
        let path = "sesion/DJ/hard/a.mp3"
        await sync.applySession([upsert("a", [path])], resync: false)
        XCTAssertNil(sync.sessionSong(path), "sin copia ni conexión no hay nada que reproducir")

        let library = LocalLibrary(root: base.appendingPathComponent("WaveMusic", isDirectory: true))
        let audio = library.root.appendingPathComponent("session-offline-test.mp3")
        try FileManager.default.createDirectory(at: library.root, withIntermediateDirectories: true)
        try Data("audio".utf8).write(to: audio)
        let song = LocalSong(id: "session-offline-test", file: "session-offline-test.mp3", folder: "Pop", name: "a", artist: "Pop", duration: 1, cloudPath: "Pop/a.mp3", cloudServer: "https://wave.example.com", cloudHash: "a")
        try await LocalLibraryStorage(root: library.root).save([song])
        await library.load()

        let copy = try XCTUnwrap(sync.sessionSong(path, library: library))
        XCTAssertEqual(copy.source, "local")
        XCTAssertEqual(copy.url, audio)
        XCTAssertEqual(copy.identity, "session:" + path)
    }

    func testOnlyOfflineSubfoldersDownload() async {
        await sync.applySession([upsert("a", ["sesion/DJ/schranz/a.mp3"]), upsert("b", ["sesion/DJ/schranz/deep/b.mp3"]), upsert("c", ["sesion/DJ/hard/c.mp3"])], resync: false)
        XCTAssertTrue(sync.sessionDownloadsNeeded().isEmpty, "bajo demanda por defecto")
        sync.setMode(.offline, for: "sesion/DJ/schranz", present: [])
        XCTAssertEqual(sync.sessionDownloadsNeeded(), ["sesion/DJ/schranz/a.mp3", "sesion/DJ/schranz/deep/b.mp3"])
    }

    func testRemoteDeletionKeepsTheFileUntilConfirmedAndRestores() async throws {
        let path = "sesion/DJ/hard/a.mp3"
        await sync.applySession([upsert("a", [path])], resync: false)
        try FileManager.default.createDirectory(at: sync.sessionURL(path).deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("audio".utf8).write(to: sync.sessionURL(path))

        await sync.applySession([removal("a")], resync: false)
        XCTAssertTrue(exists(path), "nada se borra sin confirmar")

        try sync.confirmSessionDeletes([path])
        XCTAssertFalse(exists(path))
        XCTAssertNil(sync.session.visible[path])
        let entry = try XCTUnwrap(sync.sessionTrash.entries().first)

        try await sync.restoreFromSessionTrash(entry)
        XCTAssertEqual(try Data(contentsOf: sync.sessionURL(path)), Data("audio".utf8))
        XCTAssertEqual(sync.session.files[path]?.sha, "a")
        XCTAssertTrue(sync.sessionTrash.entries().isEmpty)
        let ops = await sync.engine.pending
        XCTAssertEqual(ops.map(\.type), ["track.restore"])
    }

    func testARestoredTrackIsNoLongerPendingDeletion() async {
        await sync.apply([removal("a")], resync: false)
        XCTAssertEqual(sync.pendingDeletes, ["a"])
        await sync.apply([upsert("a", ["Pop/a.mp3"])], resync: false)
        XCTAssertTrue(sync.pendingDeletes.isEmpty)
        // Historial completo en una sola página: borrada y luego restaurada.
        await sync.apply([removal("b"), upsert("b", ["Pop/b.mp3"])], resync: true)
        XCTAssertTrue(sync.pendingDeletes.isEmpty)
        await sync.apply([upsert("b", ["Pop/b.mp3"]), removal("b")], resync: false)
        XCTAssertEqual(sync.pendingDeletes, ["b"])
    }

    func testDeletingHereSendsOnlyThatPath() async throws {
        await sync.applySession([upsert("a", ["sesion/DJ/hard/a.mp3", "sesion/DJ/dark/a.mp3"])], resync: false)
        try await sync.deleteFromSession("sesion/DJ/hard/a.mp3")
        let ops = await sync.engine.pending
        XCTAssertEqual(ops.map(\.type), ["track.path.delete"])
        XCTAssertEqual(ops.first?.payload["path"], .string("sesion/DJ/hard/a.mp3"))
        XCTAssertEqual(Array(sync.session.files.keys), ["sesion/DJ/dark/a.mp3"])
        XCTAssertEqual(sync.sessionTrash.entries().map(\.path), ["sesion/DJ/hard/a.mp3"])
    }

    func testRestoringAnUnsentImportQueuesTheUploadAgain() async throws {
        _ = await sync.importIntoSession([try file("tema.mp3", "uno")], folder: "sesion/DJ")
        try await sync.deleteFromSession("sesion/DJ/tema.mp3")
        XCTAssertTrue(sync.session.uploads.isEmpty)
        try await sync.restoreFromSessionTrash(try XCTUnwrap(sync.sessionTrash.entries().first))
        XCTAssertEqual(sync.session.uploads, ["sesion/DJ/tema.mp3"])
        let ops = await sync.engine.pending
        XCTAssertTrue(ops.isEmpty)
    }

    func testTrashPurgesAfterThirtyDays() throws {
        let trash = sync.sessionTrash
        let source = try file("a.mp3", "audio")
        let start = Date()
        try trash.add(path: "sesion/DJ/a.mp3", file: SessionFile(sha: "a", size: 5, duration: 0), source: source, now: start)
        trash.purge(now: start.addingTimeInterval(29 * 86_400))
        XCTAssertEqual(trash.entries().count, 1)
        trash.purge(now: start.addingTimeInterval(30 * 86_400))
        XCTAssertTrue(trash.entries().isEmpty)
    }
}
