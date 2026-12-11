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

protocol AgentSession: AnyObject { func cancel() }
extension NWConnection: AgentSession {}

protocol AgentTokenStore {
    func load() -> String?
    func save(_ token: String)
}

struct UserDefaultsAgentTokenStore: AgentTokenStore {
    static let key = "wave.agent.token"
    func load() -> String? { UserDefaults.standard.string(forKey: Self.key) }
    func save(_ token: String) { UserDefaults.standard.set(token, forKey: Self.key) }
}

// The LAN token: created on first use, replaced on demand. Safe to read from any thread.
final class AgentToken: @unchecked Sendable {
    private let store: AgentTokenStore
    private let make: () -> String
    private let lock = NSLock()
    private var cached: String?

    init(store: AgentTokenStore = UserDefaultsAgentTokenStore(), make: @escaping () -> String = AgentToken.random) {
        self.store = store
        self.make = make
    }

    static func random() -> String {
        var bytes = [UInt8](repeating: 0, count: 24)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        return bytes.map { String(format: "%02x", $0) }.joined()
    }

    var currentToken: String {
        lock.lock(); defer { lock.unlock() }
        if let cached { return cached }
        let value = store.load() ?? { let made = make(); store.save(made); return made }()
        cached = value
        return value
    }

    @discardableResult
    func regenerate() -> String {
        lock.lock(); defer { lock.unlock() }
        var fresh = make()
        if let cached, fresh == cached { fresh = make() }
        store.save(fresh)
        cached = fresh
        return fresh
    }
}

// Control channel for the WaveAgent build. Loopback (USB, iproxy) needs no auth; the LAN listener is
// announced as _waveagent._tcp and every connection must send {"cmd":"auth","token":…} first.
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
        var since: Int?
        var limit: Int?
        var boot: String?
    }

    static let shared = AgentServer()
    static let port: NWEndpoint.Port = 7771
    static let maxLine = 64 * 1024
    static let maxConnections = 4
    private static let errorCodes: Set<String> = ["unknown_cmd", "invalid_limit", "no_current", "missing_at", "unknown_section", "invalid_url", "missing_id", "no_server", "unknown_op"]
    static let idleTimeout: TimeInterval = 30
    static let serviceType = "_waveagent._tcp"

    // Token of the shared server; the desktop reads it once over USB with {"cmd":"token"} (loopback only).
    static var token: String { shared.tokens.currentToken }

    let tokens: AgentToken

    init(tokens: AgentToken = AgentToken()) { self.tokens = tokens }

    // Settings UI: a new token invalidates the old one at once and drops every open session.
    @discardableResult
    func regenerateToken() -> String {
        let fresh = tokens.regenerate()
        queue.sync { closeSessions() }
        return fresh
    }

    // Test hook and accept() share this; must run on `queue`.
    func register(_ session: AgentSession, id: ObjectIdentifier) { sessions[id] = session }
    func openSessionCount() -> Int { queue.sync { sessions.count } }
    private func closeSessions() {
        let open = sessions
        sessions = [:]
        lanConnections = []
        open.values.forEach { $0.cancel() }
    }

    static func tokenMatches(_ given: String?, expected: String) -> Bool {
        let a = Array((given ?? "").utf8), b = Array(expected.utf8)
        guard a.count == b.count else { return false }
        return zip(a, b).reduce(0) { $0 | ($1.0 ^ $1.1) } == 0
    }

    private struct Probe: Decodable { let cmd: String?; let token: String? }
    private let queue = DispatchQueue(label: "app.wave.music.agent.server")
    private var listener: NWListener?
    private var lanListener: NWListener?
    private var lanConnections: Set<ObjectIdentifier> = []
    private var sessions: [ObjectIdentifier: AgentSession] = [:]
    private var retryDelay: TimeInterval = 0.5
    private var retryScheduled = false
    @MainActor private var playerErrors: AnyCancellable?

    // Called when the scene becomes active; a suspended app usually comes back with a dead listener.
    func start() {
        queue.async { self.retryDelay = 0.5; self.listen(); self.listenLAN() }
        Task { @MainActor in self.subscribeOnce() }
    }

    // One subscription for the life of the process; start() runs on every scene activation.
    @MainActor private func subscribeOnce() {
        guard playerErrors == nil else { return }
        playerErrors = WavePlayer.shared.$error.removeDuplicates().sink { error in
            if let error { AgentLog.shared.append("error", "player", AgentLog.sanitize(error)) }
        }
    }

    private func listen() {
        guard listener == nil else { return }
        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: Self.port)
        parameters.allowLocalEndpointReuse = true
        guard let listener = try? NWListener(using: parameters) else { AgentLog.shared.append("error", "server", "listener_create_failed"); return retry() }
        listener.stateUpdateHandler = { [weak self, weak listener] state in
            guard let self, let listener else { return }
            switch state {
            case .ready: self.retryDelay = 0.5; AgentLog.shared.append("info", "server", "listening")
            case .failed, .cancelled:
                guard self.listener === listener else { return }
                AgentLog.shared.append("error", "server", "listener_\(state)")
                self.listener = nil
                listener.cancel()
                self.retry()
            default: break
            }
        }
        listener.newConnectionHandler = { [weak self] connection in self?.accept(connection, lan: false) }
        self.listener = listener
        listener.start(queue: queue)
    }

    // Bonjour-announced listener on a system-chosen port; connections here start unauthenticated.
    private func listenLAN() {
        guard lanListener == nil, let listener = try? NWListener(using: .tcp) else { return }
        listener.service = NWListener.Service(type: Self.serviceType)
        listener.stateUpdateHandler = { [weak self, weak listener] state in
            guard let self, let listener else { return }
            switch state {
            case .ready: AgentLog.shared.append("info", "server", "lan_announced")
            case .failed, .cancelled:
                guard self.lanListener === listener else { return }
                AgentLog.shared.append("error", "server", "lan_\(state)")
                self.lanListener = nil
                listener.cancel()
            default: break
            }
        }
        listener.newConnectionHandler = { [weak self] connection in self?.accept(connection, lan: true) }
        lanListener = listener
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

    private func accept(_ connection: NWConnection, lan: Bool) {
        guard sessions.count < Self.maxConnections else { AgentLog.shared.append("error", "conn", "max_connections"); return connection.cancel() }
        let id = ObjectIdentifier(connection)
        sessions[id] = connection
        if lan { lanConnections.insert(id) }
        connection.stateUpdateHandler = { [weak self, weak connection] state in
            switch state {
            case .failed: AgentLog.shared.append("error", "conn", "failed"); connection?.cancel()
            case .cancelled: self?.sessions[id] = nil; self?.lanConnections.remove(id)
            default: break
            }
        }
        connection.start(queue: queue)
        receive(connection, buffer: Data(), lan: lan, authed: !lan)
    }

    private func receive(_ connection: NWConnection, buffer: Data, lan: Bool, authed: Bool) {
        let idle = DispatchWorkItem { AgentLog.shared.append("info", "conn", "idle_timeout"); connection.cancel() }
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
                AgentLog.shared.append("error", "cmd", "line_too_long")
                connection.send(content: Data(#"{"ok":false,"error":"line_too_long"}"#.utf8) + [10], completion: .contentProcessed { _ in connection.cancel() })
                return
            }
            Task {
                var authed = authed
                for line in lines {
                    let probe = try? JSONDecoder().decode(Probe.self, from: line)
                    // One attempt: a bad token or a command before auth closes the connection.
                    func refuse(_ code: String) {
                        AgentLog.shared.append("error", "conn", code)
                        connection.send(content: Data(#"{"ok":false,"error":"\#(code)"}"#.utf8) + [10], completion: .contentProcessed { _ in connection.cancel() })
                    }
                    if probe?.cmd == "auth" {
                        guard lan, !authed else { connection.send(content: Data(#"{"ok":true}"#.utf8) + [10], completion: .idempotent); continue }
                        guard AgentServer.tokenMatches(probe?.token, expected: AgentServer.shared.tokens.currentToken) else { return refuse("bad_token") }
                        authed = true
                        connection.send(content: Data(#"{"ok":true}"#.utf8) + [10], completion: .idempotent)
                        continue
                    }
                    if !authed { return refuse("auth_required") }
                    if probe?.cmd == "token" {
                        let body: [String: Any] = lan ? ["ok": false, "error": "unknown_cmd"] : ["ok": true, "token": AgentServer.shared.tokens.currentToken]
                        connection.send(content: ((try? JSONSerialization.data(withJSONObject: body)) ?? Data()) + [10], completion: .idempotent)
                        continue
                    }
                    let response = await AgentServer.handle(line)
                    connection.send(content: response + [10], completion: .idempotent)
                }
                if complete || error != nil {
                    connection.cancel()
                } else {
                    self.receive(connection, buffer: remaining, lan: lan, authed: authed)
                }
            }
        }
    }

    // JSONSerialization raises an ObjC exception on NaN/Inf (streaming items before they load).
    static func finite(_ v: Double) -> Double { v.isFinite ? v : 0 }

    // One request line in, one response line out (without the trailing newline).
    static func handle(_ line: Data, log: AgentLog = .shared) async -> Data {
        let response: [String: Any]
        if let request = try? JSONDecoder().decode(Request.self, from: line) {
            response = await respond(request, log: log)
            // Only fixed codes and known command names are logged, never the received text.
            let known = ["state", "act", "logs"].contains(request.cmd)
            let name = known ? request.cmd : "unknown_cmd"
            if let code = response["error"] as? String {
                // WavePlayer's free-text error from act/play becomes a fixed code.
                let fixed = Self.errorCodes.contains(code) ? code : "play_failed"
                log.append("error", "cmd", "\(name) \(fixed)")
            } else if known && request.cmd == "act" {
                log.append("info", "cmd", "act ok")
            }
        } else {
            response = ["ok": false, "error": "invalid_json"]
            log.append("error", "cmd", "? invalid_json")
        }
        return (try? JSONSerialization.data(withJSONObject: response)) ?? Data(#"{"ok":false,"error":"encoding"}"#.utf8)
    }

    @MainActor private static func respond(_ request: Request, log: AgentLog) async -> [String: Any] {
        switch request.cmd {
        case "state": return state(radius: min(max(request.queueLimit ?? 10, 0), 50))
        case "act":
            if let error = await act(request) { return ["ok": false, "error": error] }
            return ["ok": true]
        case "logs":
            let limit = request.limit ?? 100
            guard limit >= 1 else { return ["ok": false, "error": "invalid_limit"] }
            let page = log.page(since: request.since, limit: limit, boot: request.boot)
            let entries: [[String: Any]] = page.entries.map { ["seq": $0.seq, "t": $0.t, "level": $0.level, "source": $0.source, "msg": $0.msg] }
            return ["ok": true, "entries": entries, "next": page.next, "dropped": page.dropped, "boot": log.boot]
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
