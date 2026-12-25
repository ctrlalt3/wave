import XCTest
@testable import Wave

/// Usa un directorio temporal como raíz: nunca toca la biblioteca descargada del usuario.
@MainActor
final class LocalLibraryOfflinePlaybackTests: XCTestCase {
    static let server = "https://wave.example.com/" // como api.base, con barra final
    private var library: LocalLibrary!
    private var root: URL!
    private var audio: URL!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("WaveTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        library = LocalLibrary(root: root)
        audio = root.appendingPathComponent("offline-test.mp3")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func seed(path: String, hash: String) async throws {
        try FileManager.default.createDirectory(at: library.root, withIntermediateDirectories: true)
        try Data("audio".utf8).write(to: audio)
        let song = LocalSong(id: "offline-test", file: "offline-test.mp3", folder: "Pop", name: "Tema", artist: "Pop", duration: 1, cloudPath: path, cloudServer: Self.server, cloudHash: hash)
        try await LocalLibraryStorage(root: library.root).save([song])
        await library.load()
    }

    private func track(_ path: String) -> WaveTrack {
        WaveTrack(name: "Tema", artist: "Pop", duration: 1, relPath: path, filename: (path as NSString).lastPathComponent)
    }

    func testServerTrackWithLocalCopyPlaysLocallyWithoutAPI() async throws {
        try await seed(path: "Pop/tema.mp3", hash: "abc")
        let copy = try XCTUnwrap(library.localCopy(of: track("Pop/tema.mp3"), base: URL(string: Self.server)!))
        XCTAssertEqual(copy.source, "local")
        XCTAssertEqual(copy.url, library.root.appendingPathComponent("offline-test.mp3"))
    }

    func testServerTrackWithoutLocalCopyHasNoLocalSong() async throws {
        try await seed(path: "Pop/tema.mp3", hash: "abc")
        XCTAssertNil(library.localCopy(of: track("Pop/otra.mp3"), base: URL(string: Self.server)!))
        XCTAssertNil(library.localCopy(of: track("Pop/tema.mp3"), base: URL(string: "https://otro.example.com")!))
    }

    func testDifferentServerHashIsNotUsed() async throws {
        try await seed(path: "Pop/tema.mp3", hash: "abc")
        XCTAssertNil(library.localCopy(of: track("Pop/tema.mp3"), base: URL(string: Self.server)!, serverHash: "zzz"))
        XCTAssertNotNil(library.localCopy(of: track("Pop/tema.mp3"), base: URL(string: Self.server)!, serverHash: "abc"))
    }

    /// Historial, Descubre y carpetas del servidor piden la canción con song(for:api:): la copia si existe, si no el servidor.
    func testSongForTrackPrefersTheLocalCopyAndFallsBackToTheServer() async throws {
        try await seed(path: "Pop/tema.mp3", hash: "abc")
        let api = try WaveAPI(server: Self.server, token: "test")
        let local = try library.song(for: track("Pop/tema.mp3"), api: api)
        XCTAssertEqual(local.source, "local")
        XCTAssertEqual(local.id, api.base.absoluteString + "Pop/tema.mp3", "misma identidad que la del servidor: likes y fila activa no cambian")
        XCTAssertEqual(try library.song(for: track("Pop/otra.mp3"), api: api).source, "server")
    }

    func testSongForTrackIgnoresACopyWhoseFileIsGone() async throws {
        try await seed(path: "Pop/tema.mp3", hash: "abc")
        try FileManager.default.removeItem(at: audio)
        let api = try WaveAPI(server: Self.server, token: "test")
        XCTAssertEqual(try library.song(for: track("Pop/tema.mp3"), api: api).source, "server")
    }
}
