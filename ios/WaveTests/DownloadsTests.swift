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

    func testDecodesTheSongListGroupedByState() throws {
        let data = Data(#"{"status":"downloading","total":5,"done_count":3,"songs":[{"title":"Uno","artist":"A","state":"done","source":"soundcloud"},{"title":"Dos","artist":"A","state":"missing","reason":"No está en Beatport ni en SoundCloud."},{"title":"Tres","artist":"A","state":"repeated"},{"title":"Cuatro","artist":"A, B","state":"loading","source":"beatport"},{"title":"Cinco","artist":"A","state":"queued"}]}"#.utf8)
        let status = try JSONDecoder().decode(DownloadStatus.self, from: data)
        XCTAssertEqual(status.songGroups.map(\.title), ["Cargando", "Para importar", "No están", "Descargadas", "Ya estaban"])
        XCTAssertEqual(status.songGroups[2].songs.first?.reason, "No está en Beatport ni en SoundCloud.")
        XCTAssertEqual(status.songGroups[3].songs.first?.sourceName, "SoundCloud")
        XCTAssertEqual(status.nowLoading, "Cargando de Beatport: Cuatro · A, B")
    }

    func testPlaylistDurationInHoursAndMinutes() throws {
        func status(_ seconds: [Double?], missing: Int = 0) -> DownloadStatus {
            let songs = seconds.map { DownloadStatus.Song(title: "T", state: "done", duration: $0) }
            return DownloadStatus(status: "done", songs: songs + Array(repeating: .init(title: "F", state: "missing"), count: missing))
        }
        XCTAssertEqual(status([3600, 3000, 1200]).totalDuration, "2 h 10 min")
        XCTAssertEqual(status([1500, 1380]).totalDuration, "48 min")
        XCTAssertEqual(status([3600, 3600]).totalDuration, "2 h")
        XCTAssertNil(status([nil, nil]).totalDuration)
        XCTAssertEqual(status([1500, 1380], missing: 3).songListTitle, "5 canciones · 48 min · faltan 3")
        XCTAssertEqual(status([nil, nil], missing: 1).songListTitle, "3 canciones · falta 1")
        XCTAssertEqual(DownloadStatus.Song(title: "T", state: "done", duration: 205.4).length, "3:25")
        XCTAssertNil(DownloadStatus.Song(title: "T", state: "done").length)
    }

    func testMissingSongsGoWhereThePlaylistHasThem() throws {
        func track(_ name: String) -> WaveTrack { WaveTrack(name: name, artist: "A", duration: 200, relPath: "P/\(name).mp3", filename: "\(name).mp3") }
        let missing = try JSONDecoder().decode([DownloadStatus.Missing].self, from: Data(#"[{"title":"Cero","reason":"No está"},{"title":"Dos","reason":"DRM","after":"P/Uno.mp3"},{"title":"Cinco","after":"P/Borrada.mp3"}]"#.utf8))
        XCTAssertEqual(missing[1].after, "P/Uno.mp3")
        func names(_ entries: [FolderEntry]) -> [String] {
            entries.map { switch $0 { case .track(let t): t.name; case .missing(let m, _): "falta " + m.title } }
        }
        let tracks = [track("Uno"), track("Tres")]
        XCTAssertEqual(names(FolderEntry.merge(tracks, missing: missing, inPlace: true)),
                       ["falta Cero", "Uno", "falta Dos", "Tres", "falta Cinco"])
        XCTAssertEqual(names(FolderEntry.merge(tracks, missing: missing, inPlace: false)),
                       ["Uno", "Tres", "falta Cero", "falta Dos", "falta Cinco"])
        XCTAssertEqual(Set(FolderEntry.merge(tracks, missing: missing, inPlace: true).map(\.id)).count, 5)
    }

    func testSongBeingSearchedAndOldServers() throws {
        let searching = Data(#"{"status":"downloading","songs":[{"title":"Uno","artist":"A","state":"loading"},{"title":"Dos","state":"done"}]}"#.utf8)
        let status = try JSONDecoder().decode(DownloadStatus.self, from: searching)
        XCTAssertEqual(status.nowLoading, "Buscando: Uno · A")
        XCTAssertEqual(status.songGroups.map(\.id), ["loading", "done"])
        let old = try JSONDecoder().decode(DownloadStatus.self, from: Data(#"{"status":"done","new_count":1}"#.utf8))
        XCTAssertNil(old.songs)
        XCTAssertNil(old.nowLoading)
        XCTAssertTrue(old.songGroups.isEmpty)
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

final class ShareToWaveTests: XCTestCase {
    private var root: URL!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    }

    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: root) }

    func testFindsTheFirstSupportedLinkInSharedText() {
        XCTAssertEqual(DownloadLink.first(in: "Escucha esto en Spotify: https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=1"),
                       "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=1")
        XCTAssertEqual(DownloadLink.first(in: "https://example.com/a y https://www.beatport.com/track/un-tema/123"),
                       "https://www.beatport.com/track/un-tema/123")
        XCTAssertNil(DownloadLink.first(in: "Mira https://example.com/tema"))
        XCTAssertNil(DownloadLink.first(in: "http://open.spotify.com/track/1 sin https"))
    }

    func testTakeEmptiesTheInboxAndDropsOldJobs() throws {
        let now = Date()
        try ShareInbox.add(SharedJob(job: "1", url: "https://soundcloud.com/a/b", folder: "Descargas", date: now), root: root)
        try ShareInbox.add(SharedJob(job: "2", url: "https://soundcloud.com/a/c", folder: "House", date: now.addingTimeInterval(-3 * 60 * 60)), root: root)
        XCTAssertEqual(ShareInbox.take(now: now, root: root).map(\.job), ["1"])
        XCTAssertEqual(ShareInbox.take(now: now, root: root), [])
    }

    func testPublishedDestinationsKeepTheirLabels() {
        let value = DownloadDestination.shared(folders: ["House", "sesion"], sessionPaths: ["sesion/Viernes/hard/a.mp3"], last: "sesion/Viernes")
        ShareInbox.publish(value, root: root)
        let read = ShareInbox.destinations(root: root)
        XCTAssertEqual(read?.library, ["Descargas", "House"])
        XCTAssertEqual(read?.session, [.init(path: "sesion/Viernes", label: "Viernes"), .init(path: "sesion/Viernes/hard", label: "Viernes › hard")])
        XCTAssertEqual(read?.last, "sesion/Viernes")
    }

    func testServerFoldersJoinThePublishedOnes() {
        let published = ShareDestinations(library: ["Descargas", "Techno"], session: [.init(path: "sesion/Sabado", label: "Sabado")], last: "sesion/Viernes/hard")
        let merged = published.merged(folders: ["house", "sesion", "Descargas", "sesion/Lunes"], sessionFolders: ["sesion/Viernes/hard", "../sesion/x"])
        XCTAssertEqual(merged.library, ["Descargas", "house", "Techno"])
        XCTAssertEqual(merged.session.map(\.path), ["sesion/Lunes", "sesion/Sabado", "sesion/Viernes", "sesion/Viernes/hard"])
        XCTAssertEqual(merged.session.last?.label, "Viernes › hard")
        XCTAssertEqual(merged.last, "sesion/Viernes/hard")
        XCTAssertEqual(DownloadDestination.label("sesion/Viernes/hard"), ShareDestinations.label("sesion/Viernes/hard"))
        XCTAssertEqual(ShareDestinations.label("House"), "House")
    }

    func testRemoveDropsOnlyThatJob() throws {
        try ShareInbox.add(SharedJob(job: "1", url: "https://soundcloud.com/a/b", folder: "Descargas", date: Date()), root: root)
        try ShareInbox.add(SharedJob(job: "2", url: "https://soundcloud.com/a/c", folder: "House", date: Date()), root: root)
        ShareInbox.remove(job: "1", root: root)
        XCTAssertEqual(ShareInbox.take(root: root).map(\.job), ["2"])
    }

    @MainActor
    func testQueueAdoptsSharedJobs() throws {
        try ShareInbox.add(SharedJob(job: "9", url: "https://soundcloud.com/a/b", folder: "House", date: Date()), root: root)
        let sync = SyncCoordinator(directory: root.appendingPathComponent("Sync")) { nil }
        let queue = DownloadQueue()
        queue.adoptShared(sync: sync, root: root)
        XCTAssertEqual(queue.items.map(\.url), ["https://soundcloud.com/a/b"])
        XCTAssertEqual(queue.items.first?.folder, "House")
        XCTAssertEqual(queue.items.first?.state, .queued)
        XCTAssertEqual(ShareInbox.take(root: root), [])
    }
}
