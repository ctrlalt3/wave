#if WAVE_AGENT
import Combine
import Foundation
import Network

// WaveHome mirrors its navigation here so the server never reaches into the view hierarchy.
@MainActor
final class AgentNavigation {
    static let shared = AgentNavigation()
    var section = WaveSection.server
    var expanded = false
    var showsDock = false
    let select = PassthroughSubject<WaveSection, Never>()
}

// Loopback-only control channel for the WaveAgent build, reached over USB with iproxy.
// One JSON object per line in each direction. Sockets live on `queue`; only state/act hop to the main actor.
final class AgentServer {
    struct Request: Decodable {
        let cmd: String
        var op: String?
        var at: Double?
        var value: String?
        var id: String?
        var url: String?
        var queueLimit: Int?
    }

    static let shared = AgentServer()
    static let port: NWEndpoint.Port = 7771
    static let maxLine = 64 * 1024
    static let maxConnections = 4
    static let idleTimeout: TimeInterval = 30
    private let queue = DispatchQueue(label: "app.wave.music.agent.server")
    private var listener: NWListener?
    private var connections: [ObjectIdentifier: NWConnection] = [:]
    private var retryDelay: TimeInterval = 0.5
    private var retryScheduled = false

    // Called when the scene becomes active; a suspended app usually comes back with a dead listener.
    func start() {
        queue.async { self.retryDelay = 0.5; self.listen() }
    }

    private func listen() {
        guard listener == nil else { return }
        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: Self.port)
        parameters.allowLocalEndpointReuse = true
        guard let listener = try? NWListener(using: parameters) else { return retry() }
        listener.stateUpdateHandler = { [weak self, weak listener] state in
            guard let self, let listener else { return }
            switch state {
            case .ready: self.retryDelay = 0.5
            case .failed, .cancelled:
                guard self.listener === listener else { return }
                self.listener = nil
                listener.cancel()
                self.retry()
            default: break
            }
        }
        listener.newConnectionHandler = { [weak self] connection in self?.accept(connection) }
        self.listener = listener
        listener.start(queue: queue)
    }

    // Backoff up to 8 s, then wait for the next start() instead of polling.
    private func retry() {
        guard !retryScheduled, retryDelay <= 8 else { return }
        retryScheduled = true
        let delay = retryDelay
        retryDelay *= 2
        queue.asyncAfter(deadline: .now() + delay) { self.retryScheduled = false; self.listen() }
    }

    private func accept(_ connection: NWConnection) {
        guard connections.count < Self.maxConnections else { return connection.cancel() }
        let id = ObjectIdentifier(connection)
        connections[id] = connection
        connection.stateUpdateHandler = { [weak self, weak connection] state in
            switch state {
            case .failed: connection?.cancel()
            case .cancelled: self?.connections[id] = nil
            default: break
            }
        }
        connection.start(queue: queue)
        receive(connection, buffer: Data())
    }

    private func receive(_ connection: NWConnection, buffer: Data) {
        let idle = DispatchWorkItem { connection.cancel() }
        queue.asyncAfter(deadline: .now() + Self.idleTimeout, execute: idle)
        connection.receive(minimumIncompleteLength: 1, maximumLength: 16 * 1024) { data, _, complete, error in
            idle.cancel()
            var pending = buffer + (data ?? Data())
            var lines: [Data] = []
            var tooLong = false
            while let end = pending.firstIndex(of: 10) {
                let line = Data(pending[..<end])
                if line.count > Self.maxLine { tooLong = true; break }
                if !line.isEmpty { lines.append(line) }
                pending = Data(pending[(end + 1)...])
            }
            let remaining = pending
            if tooLong || remaining.count > Self.maxLine {
                connection.send(content: Data(#"{"ok":false,"error":"line_too_long"}"#.utf8) + [10], completion: .contentProcessed { _ in connection.cancel() })
                return
            }
            Task {
                for line in lines {
                    let response = await AgentServer.handle(line)
                    connection.send(content: response + [10], completion: .idempotent)
                }
                if complete || error != nil {
                    connection.cancel()
                } else {
                    self.receive(connection, buffer: remaining)
                }
            }
        }
    }

    // JSONSerialization raises an ObjC exception on NaN/Inf (streaming items before they load).
    static func finite(_ v: Double) -> Double { v.isFinite ? v : 0 }

    // One request line in, one response line out (without the trailing newline).
    static func handle(_ line: Data) async -> Data {
        let response: [String: Any]
        if let request = try? JSONDecoder().decode(Request.self, from: line) {
            response = await respond(request)
        } else {
            response = ["ok": false, "error": "invalid_json"]
        }
        return (try? JSONSerialization.data(withJSONObject: response)) ?? Data(#"{"ok":false,"error":"encoding"}"#.utf8)
    }

    @MainActor private static func respond(_ request: Request) async -> [String: Any] {
        switch request.cmd {
        case "state": return state(radius: min(max(request.queueLimit ?? 10, 0), 50))
        case "act":
            if let error = await act(request) { return ["ok": false, "error": error] }
            return ["ok": true]
        default: return ["ok": false, "error": "unknown_cmd"]
        }
    }

    // The queue can hold thousands of songs, so only a window around the current one is returned.
    @MainActor private static func state(radius: Int) -> [String: Any] {
        let player = WavePlayer.shared
        let navigation = AgentNavigation.shared
        let index = player.current.flatMap { current in player.queue.firstIndex { $0.id == current.id } }
        let center = index ?? 0
        let window = max(0, center - radius)..<min(player.queue.count, center + radius + 1)
        let screen: [String: Any] = ["section": navigation.section.rawValue, "expanded": navigation.expanded, "dock": navigation.showsDock]
        let playback: [String: Any] = ["current": nullable(player.current.map(song)), "isPlaying": player.playing, "elapsed": finite(player.elapsed),
                                       "duration": finite(player.duration), "shuffle": player.shuffle, "repeat": player.repeatQueue, "error": nullable(player.error)]
        let songs: [[String: Any]] = window.map { position in song(player.queue[position]).merging(["index": position]) { $1 } }
        let queue: [String: Any] = ["index": nullable(index), "total": player.queue.count, "window": songs]
        return ["ok": true, "screen": screen, "player": playback, "queue": queue]
    }

    @MainActor private static func act(_ request: Request) async -> String? {
        let player = WavePlayer.shared
        let op = request.op ?? ""
        if ["resume", "pause", "toggle", "next", "previous", "seek"].contains(op), player.current == nil { return "no_current" }
        switch op {
        case "resume": player.resume()
        case "pause": player.pause()
        case "toggle": player.toggle()
        case "next": player.next()
        case "previous": player.previous()
        case "seek":
            guard let at = request.at else { return "missing_at" }
            player.seek(at)
        case "shuffle": player.shuffle.toggle()
        case "repeat": player.repeatQueue.toggle()
        case "select":
            guard let section = request.value.flatMap(WaveSection.init(rawValue:)) else { return "unknown_section" }
            AgentNavigation.shared.select.send(section)
        case "server":
            guard let url = request.url, (try? WaveAPI(server: url)) != nil else { return "invalid_url" }
            UserDefaults.standard.set(url, forKey: "wave.server")
        case "play":
            guard let id = request.id else { return "missing_id" }
            guard let api = try? WaveAPI(server: UserDefaults.standard.string(forKey: "wave.server") ?? "") else { return "no_server" }
            await player.chooseWidgetSong(source: .server, id: id, serverID: WaveWidgetBrowserStorage.key(api.base.absoluteString))
            return player.error
        default: return "unknown_op"
        }
        return nil
    }

    private static func song(_ song: PlaybackSong) -> [String: Any] {
        ["id": song.id, "title": song.track.name, "artist": song.track.artist]
    }

    private static func nullable(_ value: Any?) -> Any { value ?? NSNull() }
}
#endif
