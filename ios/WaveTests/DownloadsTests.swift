import XCTest
@testable import Wave

final class DownloadsTests: XCTestCase {
    func testAcceptsSoundCloudSongsAndPlaylists() {
        for link in ["https://soundcloud.com/artista/tema", "https://soundcloud.com/artista/sets/lista",
                     "https://on.soundcloud.com/AbC123", "https://m.soundcloud.com/artista/tema?si=1",
                     "https://soundcloud.com:443/artista/tema"] {
            XCTAssertEqual(DownloadLink.normalize(link), link)
        }
    }

    func testAcceptsBeatportAndSpotifySongsAndPlaylists() {
        for link in ["https://www.beatport.com/track/un-tema/123", "https://beatport.com/es/track/un-tema/123",
                     "https://www.beatport.com/playlists/share/123", "https://www.beatport.com/library/playlists/123",
                     "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC",
                     "https://open.spotify.com/intl-es/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc"] {
            XCTAssertEqual(DownloadLink.normalize(link), link)
        }
    }

    func testRejectsOtherBeatportAndSpotifyLinks() {
        for link in ["https://www.beatport.com/artist/alguien/1", "https://www.beatport.com/label/sello/1",
                     "https://www.beatport.com/release/disco/1", "https://www.beatport.com/chart/top/1",
                     "https://www.beatport.com/track/un-tema/abc", "https://www.beatport.com",
                     "https://open.spotify.com/album/1", "https://open.spotify.com/artist/1", "https://spotify.link/abc",
                     "http://open.spotify.com/track/1", "https://beatport.com.evil.com/track/a/1",
                     "https://open.spotify.com@evil.com/track/1", "https://api.beatport.com/track/a/1",
                     "https://open.spotify.com:8080/track/1", "spotify:track:1"] {
            XCTAssertNil(DownloadLink.normalize(link), link)
        }
    }

    func testBeatportAndSpotifyWaitLonger() {
        XCTAssertEqual(DownloadLink.timeout("https://soundcloud.com/artista/tema"), 12 * 60)
        XCTAssertEqual(DownloadLink.timeout("https://www.beatport.com/playlists/share/1"), 65 * 60)
        XCTAssertEqual(DownloadLink.timeout("https://open.spotify.com/playlist/1"), 65 * 60)
    }

    func testCompletesPastedLinks() {
        XCTAssertEqual(DownloadLink.normalize("  soundcloud.com/artista/tema\n"), "https://soundcloud.com/artista/tema")
    }

    func testRejectsEverythingElse() {
        for link in ["", "   ", "hola", "https://youtube.com/watch?v=1",
                     "http://soundcloud.com/artista/tema", "https://soundcloud.com.evil.com/tema",
                     "https://evilsoundcloud.com/tema", "https://evil.com/soundcloud.com/tema",
                     "https://user@soundcloud.com/tema", "https://soundcloud.com:8080/tema",
                     "https://soundcloud.com", "https://soundcloud.com/", "mira https://soundcloud.com/tema"] {
            XCTAssertNil(DownloadLink.normalize(link), link)
        }
    }

    func testDestinationsIncludeEverySessionFolder() {
        let options = DownloadDestination.options(folders: ["House", "sesion", "Descargas"],
                                                  sessionPaths: ["sesion/Viernes/hard/a.mp3", "sesion/Viernes/b.mp3", "sesion/suelta.mp3"])
        XCTAssertEqual(options.library, ["Descargas", "House"])
        XCTAssertEqual(options.session, ["sesion/Viernes", "sesion/Viernes/hard"])
        XCTAssertEqual(DownloadDestination.label("sesion/Viernes/hard"), "Viernes › hard")
    }

    func testAServerThatIgnoresTheFolderIsReported() throws {
        XCTAssertEqual(try WaveAPI.downloadJob(Data(#"{"job_id":"1","folder":"x"}"#.utf8), code: 200), "1")
        XCTAssertThrowsError(try WaveAPI.downloadJob(Data(#"{"job_id":"1"}"#.utf8), code: 200))
    }

    func testDecodesServerStatus() throws {
        let data = Data(#"{"status":"done","folder":"x","paths":[],"files":[],"error":null,"new_count":2,"skipped":1}"#.utf8)
        let status = try JSONDecoder().decode(DownloadStatus.self, from: data)
        XCTAssertEqual(status.summary, "2 canciones nuevas, 1 ya estaba.")
        XCTAssertNil(status.unmatched)
        XCTAssertNil(status.partial)
        XCTAssertEqual(status.progress, "Descargando en el servidor…")
    }

    func testDecodesProgressAndMissingSongs() throws {
        let data = Data(#"{"status":"running","total":10,"done_count":3,"partial":true,"unmatched":[{"title":"Tema","reason":"No está en Beatport"}]}"#.utf8)
        let status = try JSONDecoder().decode(DownloadStatus.self, from: data)
        XCTAssertEqual(status.progress, "Descargando en el servidor: 3 de 10…")
        XCTAssertEqual(status.unmatched, [.init(title: "Tema", reason: "No está en Beatport")])
        XCTAssertEqual(status.partial, true)
    }

    func testDecodesLinkedPlaylistsAndRefreshAnswers() throws {
        let data = Data(#"[{"folder":"Viernes","url":"https://open.spotify.com/playlist/abc","last_sync":1000.5,"last_error":"Falta beatportdl.","unmatched":[{"title":"Tema","reason":"No está"}],"partial":false},{"folder":"Suelta","url":null,"last_sync":null}]"#.utf8)
        let playlists = try JSONDecoder().decode([LinkedPlaylist].self, from: data)
        XCTAssertEqual(playlists[0].lastSync, 1000.5)
        XCTAssertEqual(playlists[0].lastError, "Falta beatportdl.")
        XCTAssertEqual(playlists[0].unmatched?.first?.title, "Tema")
        XCTAssertNil(playlists[1].url)
        XCTAssertNoThrow(try WaveAPI.checkRefresh(Data(#"{"job_id":"1"}"#.utf8), code: 200))
        XCTAssertNoThrow(try WaveAPI.checkRefresh(Data(#"{"error":"already_syncing"}"#.utf8), code: 409))
        XCTAssertThrowsError(try WaveAPI.checkRefresh(Data(#"{"error":"folder_not_found"}"#.utf8), code: 404)) {
            XCTAssertEqual($0.localizedDescription, "folder_not_found")
        }
    }
}
