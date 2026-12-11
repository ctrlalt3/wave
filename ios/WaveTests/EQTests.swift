import AVFoundation
import Network
import XCTest
@testable import Wave

final class EQFilterTests: XCTestCase {
    /// Ganancia en dB que aplica el filtro a un tono, con el preamp incluido.
    private func response(_ gains: EQGains, at frequency: Double, sampleRate: Double = 48_000) -> Double {
        var filter = EQFilter(sampleRate: sampleRate, channels: 1)
        filter.configure(gains: gains, totalGainDb: EQProfile.preampDb(gains))
        let count = Int(sampleRate)
        let input = (0..<count).map { Float(0.5 * sin(2 * .pi * frequency * Double($0) / sampleRate)) }
        var output = input
        output.withUnsafeMutableBufferPointer { filter.process($0.baseAddress!, frames: count, channel: 0) }
        func rms(_ values: [Float]) -> Double {
            let tail = values[(count / 2)...]
            return sqrt(tail.reduce(0) { $0 + Double($1 * $1) } / Double(tail.count))
        }
        return 20 * log10(rms(output) / rms(input))
    }

    func testEachBandMovesItsFrequenciesAndPreampPreventsClipping() {
        // Subir graves 6 dB: preamp -6, así que los graves quedan en 0 y el resto baja 6.
        let bass = EQGains(6, 0, 0, 0)
        XCTAssertEqual(EQProfile.preampDb(bass), -6)
        XCTAssertEqual(response(bass, at: 20), 0, accuracy: 0.3)
        XCTAssertEqual(response(bass, at: 5000), -6, accuracy: 0.3)
        // Las campanas dan exactamente su ganancia en el centro.
        XCTAssertEqual(response(EQGains(0, -6, 0, 0), at: 400), -6, accuracy: 0.1)
        XCTAssertEqual(response(EQGains(0, 0, -4, 0), at: 3000), -4, accuracy: 0.1)
        XCTAssertEqual(response(EQGains(0, 0, -6, 0), at: 50), 0, accuracy: 0.2)
        let treble = EQGains(0, 0, 0, -6)
        XCTAssertEqual(response(treble, at: 20_000), -6, accuracy: 0.3)
        XCTAssertEqual(response(treble, at: 200), 0, accuracy: 0.2)
        XCTAssertEqual(response(treble, at: 10_000, sampleRate: 96_000), -3, accuracy: 0.2)
    }

    func testBandAboveNyquistIsLeftOutInsteadOfBlowingUp() {
        XCTAssertEqual(response(EQGains(0, 0, 0, -6), at: 1000, sampleRate: 16_000), 0, accuracy: 0.01)
    }

    func testProfileJSONMatchesDesktopAndClamps() throws {
        let desktop = #"{"version":1,"enabled":true,"gains":{"bass":4,"lowMid":-2,"presence":0,"treble":20}}"#
        let profile = try XCTUnwrap(EQProfile(json: desktop))
        XCTAssertEqual(profile.gains, EQGains(4, -2, 0, 6))
        XCTAssertTrue(profile.enabled)
        XCTAssertEqual(EQProfile(json: profile.json), profile)
        XCTAssertNil(EQProfile(json: ""))
        XCTAssertNil(EQProfile(json: #"{"version":2,"enabled":true,"gains":{"bass":0,"lowMid":0,"presence":0,"treble":0}}"#))
    }

    func testSavingEnablingAndDeletingChangesWhatPlays() throws {
        let name = "eq-tests"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: name))
        defer { defaults.removePersistentDomain(forName: name); WaveEQ.endPreview() }
        WaveEQ.save(EQProfile(gains: EQGains(4, 0, 0, 0), enabled: true), in: defaults)
        XCTAssertEqual(WaveEQ.current, WaveEQ.Setting(gains: EQGains(4, 0, 0, 0), totalGainDb: -4))
        WaveEQ.save(EQProfile(gains: EQGains(4, 0, 0, 0), enabled: false), in: defaults)
        XCTAssertNil(WaveEQ.current)
        XCTAssertNotNil(WaveEQ.profile(in: defaults))
        WaveEQ.save(nil, in: defaults)
        XCTAssertNil(WaveEQ.profile(in: defaults))
    }
}

final class EQWizardTests: XCTestCase {
    func testPreferringAEveryTimeAsksEightAndStaysInRange() {
        var wizard = EQWizard(swapSides: { false })
        var asked = 0
        while let step = wizard.current {
            XCTAssertEqual(step.band, EQBand.allCases[asked % 4])
            XCTAssertEqual(step.round, asked / 4)
            XCTAssertLessThanOrEqual(step.a.trimDb, 0)
            XCTAssertLessThanOrEqual(step.b.trimDb, 0)
            // Igualadas: mismo volumen estimado tras el recorte.
            XCTAssertEqual(EQWizard.loudnessDb(step.a.gains) + step.a.trimDb, EQWizard.loudnessDb(step.b.gains) + step.b.trimDb, accuracy: 1e-9)
            wizard.answer(.a)
            asked += 1
        }
        XCTAssertEqual(asked, 8)
        XCTAssertEqual(wizard.gains, EQGains(6, 6, 6, 6))
    }

    func testNoDifferenceSkipsSecondRound() {
        var wizard = EQWizard(swapSides: { false })
        wizard.answer(.b)
        for _ in 0..<3 { wizard.answer(.same) }
        XCTAssertEqual(wizard.current?.round, 1)
        XCTAssertEqual(wizard.current?.band, .bass)
        XCTAssertEqual(wizard.current?.total, 1)
        XCTAssertEqual(wizard.current?.a.gains, EQGains(-2, 0, 0, 0))
        wizard.answer(.same)
        XCTAssertNil(wizard.current)
        XCTAssertEqual(wizard.gains, EQGains(-4, 0, 0, 0))
    }

    func testFragmentsPreferLikedThenHeardWithoutDuplicates() {
        struct Song: Identifiable { let id: String }
        let songs = ["a", "b", "heard", "liked", "liked", "c", "d"].map(Song.init)
        let picked = EQWizard.pickFragments(songs, liked: { $0.id == "liked" }, plays: { $0.id == "heard" ? 1 : 0 })
        XCTAssertEqual(picked.count, 4)
        XCTAssertEqual(picked.prefix(2).map(\.id), ["liked", "heard"])
        XCTAssertEqual(Set(picked.map(\.id)).count, 4)
    }

    func testFragmentStart() {
        XCTAssertEqual(EQWizard.fragmentStart(duration: 100), 40)
        XCTAssertEqual(EQWizard.fragmentStart(duration: 25), 5)
        XCTAssertEqual(EQWizard.fragmentStart(duration: 12), 0)
        XCTAssertEqual(EQWizard.fragmentStart(duration: .nan), 0)
    }
}

/// El tap enganchado a un AVPlayer real, en el dispositivo. El tono va a volumen casi nulo.
@MainActor
final class EQTapPlaybackTests: XCTestCase {
    func testTapProcessesLocalWAV() async throws {
        let file = try makeTone(extension: "wav", format: kAudioFormatLinearPCM, rate: 44_100, bits: 16)
        defer { try? FileManager.default.removeItem(at: file) }
        try await assertProcessed(file)
    }

    func testTapProcessesLocalFLAC24Bit96kWithoutTouchingTheFile() async throws {
        let file = try makeTone(extension: "flac", format: kAudioFormatFLAC, rate: 96_000, bits: 24)
        defer { try? FileManager.default.removeItem(at: file) }
        let original = try Data(contentsOf: file)
        try await assertProcessed(file)
        XCTAssertEqual(try Data(contentsOf: file), original)
    }

    func testTapProcessesHTTPStream() async throws {
        let file = try makeTone(extension: "wav", format: kAudioFormatLinearPCM, rate: 44_100, bits: 16)
        defer { try? FileManager.default.removeItem(at: file) }
        let server = try RangeServer(data: Data(contentsOf: file))
        defer { server.stop() }
        let port = try await server.start()
        try await assertProcessed(try XCTUnwrap(URL(string: "http://127.0.0.1:\(port)/tone.wav")))
    }

    private func assertProcessed(_ url: URL) async throws {
        try AVAudioSession.sharedInstance().setCategory(.playback)
        try AVAudioSession.sharedInstance().setActive(true)
        WaveEQ.preview(EQGains(3, 0, 0, 0), trimDb: 0)
        defer { WaveEQ.endPreview() }
        let item = AVPlayerItem(url: url)
        await WaveEQ.attach(to: item)
        XCTAssertNotNil(item.audioMix)
        let before = WaveEQ.processedFrames
        let player = AVPlayer(playerItem: item)
        player.play()
        defer { player.pause() }
        for _ in 0..<100 where WaveEQ.processedFrames - before < 4096 {
            try await Task.sleep(for: .milliseconds(100))
        }
        XCTAssertGreaterThanOrEqual(WaveEQ.processedFrames - before, 4096, item.error?.localizedDescription ?? "el tap no recibió audio")
    }

    private func makeTone(extension ext: String, format: AudioFormatID, rate: Double, bits: Int) throws -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathExtension(ext)
        var settings: [String: Any] = [AVFormatIDKey: format, AVSampleRateKey: rate, AVNumberOfChannelsKey: 2]
        settings[format == kAudioFormatFLAC ? AVEncoderBitDepthHintKey : AVLinearPCMBitDepthKey] = bits
        let file = try AVAudioFile(forWriting: url, settings: settings)
        let frames = AVAudioFrameCount(rate * 3)
        let buffer = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: frames))
        buffer.frameLength = frames
        for channel in 0..<2 {
            let samples = try XCTUnwrap(buffer.floatChannelData)[channel]
            for frame in 0..<Int(frames) { samples[frame] = Float(0.001 * sin(2 * .pi * 440 * Double(frame) / rate)) }
        }
        try file.write(from: buffer)
        return url
    }
}

/// Servidor HTTP mínimo con `Range`, que es lo que AVPlayer exige para reproducir en streaming.
private final class RangeServer: @unchecked Sendable {
    private let listener: NWListener
    private let data: Data

    init(data: Data) throws {
        self.data = data
        listener = try NWListener(using: .tcp, on: .any)
    }

    func start() async throws -> UInt16 {
        listener.newConnectionHandler = { [data] connection in
            connection.start(queue: .global())
            connection.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { request, _, _, _ in
                let text = request.map { String(decoding: $0, as: UTF8.self) } ?? ""
                var start = 0, end = data.count - 1
                if let match = text.firstMatch(of: /(?i)range: bytes=(\d+)-(\d*)/) {
                    start = Int(match.1) ?? 0
                    end = min(Int(match.2) ?? end, end)
                }
                let head = "HTTP/1.1 206 Partial Content\r\nContent-Type: audio/wav\r\nAccept-Ranges: bytes\r\nContent-Range: bytes \(start)-\(end)/\(data.count)\r\nContent-Length: \(end - start + 1)\r\nConnection: close\r\n\r\n"
                connection.send(content: Data(head.utf8) + data[start...end], isComplete: true, completion: .contentProcessed { _ in connection.cancel() })
            }
        }
        listener.start(queue: .global())
        for _ in 0..<50 {
            if let port = listener.port?.rawValue, port != 0 { return port }
            try await Task.sleep(for: .milliseconds(100))
        }
        throw URLError(.cannotConnectToHost)
    }

    func stop() { listener.cancel() }
}
