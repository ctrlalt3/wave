import Foundation
import Security
import SwiftUI

/// Astral client: one small file per report, sent in series, never on the main actor.
/// Only the simulator can reach Astral (127.0.0.1). A device keeps the queue on disk and, if the build has a relay token, sends it to the Wave server relay.
/// It is not an ObservableObject: no view depends on it.
final class AstralReporter: @unchecked Sendable {
    static let shared = AstralReporter()
    static let enabledKey = "wave.astral.enabled"
    static let app = "Wave iOS"
    private static let endpoint = "http://127.0.0.1:47821"
    fileprivate static let maxStack = 16 * 1024, maxLog = 20, maxSession = 20, maxPerKey = 3, maxText = 4000
    private static let minGap: TimeInterval = 60, ttl: TimeInterval = 7 * 86400, purgeEvery: TimeInterval = 3600
    private static let baseWait: TimeInterval = 15, maxWait: TimeInterval = 30 * 60

    private let lock = NSLock()
    private var seen: [String: (at: Date, count: Int)] = [:]
    private var lines: [String] = []
    private var session = 0, failures = 0
    private var count: Int?
    private var lastPurge = Date.distantPast
    private var timer: Task<Void, Never>?
    private var flushing = false
    private var pendingIDs: [Any] = []

    struct Report: Codable {
        var app: String, project: String, kind: String, title: String, message: String, stack: String
        var section: String, version: String, device: String, logs: String?, at: String
    }

    static var enabled: Bool {
        #if DEBUG
        return true
        #else
        return UserDefaults.standard.bool(forKey: enabledKey) || ReportingOptIn.enabled()
        #endif
    }
    private static var isSimulator: Bool {
        #if targetEnvironment(simulator)
        return true
        #else
        return false
        #endif
    }
    private var maxQueue: Int { Self.isSimulator ? 200 : 20 }
    /// The timer and the network are only used when sending can succeed: the simulator talks to Astral,
    /// a device only talks to the Wave server relay, and only if the build carries a relay token (Debug + Local.xcconfig).
    private var canSend: Bool { Self.enabled && (Self.isSimulator ? Self.hasToken : Self.relayToken != nil) }
    static var usesRelay: Bool { relayToken != nil }
    /// Token of the build (Debug + Local.xcconfig) or, in Release, the one the person pasted in Settings > Informes de errores (Keychain).
    private static var relayToken: String? {
        let value = (Bundle.main.object(forInfoDictionaryKey: "WaveRelayToken") as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if !value.isEmpty && !value.hasPrefix("$(") { return value }
        guard ReportingOptIn.enabled(), let host = relayURL?.host else { return nil }
        return ReportingOptIn.token(host: host)
    }
    private static var relayURL: URL? {
        let saved = UserDefaults.standard.string(forKey: "wave.server")?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let server = saved.isEmpty ? "https://tulopetas.duckdns.org/wave/" : saved
        return (try? WaveAPI(server: server))?.base.appendingPathComponent("api/relay/report")
    }

    private var directory: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("astral-queue", isDirectory: true)
    }
    private func names() -> [String] {
        ((try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []).filter { $0.hasSuffix(".json") }.sorted()
    }

    // MARK: Recording

    func note(_ line: String) {
        lock.lock(); defer { lock.unlock() }
        lines.append(String(line.prefix(300))); if lines.count > Self.maxLog { lines.removeFirst() }
    }

    /// Explicit failures only. The stack is taken on the caller's thread; the rest runs detached.
    func record(_ error: Error, section: String, kind: String = "bug") {
        guard Self.enabled else { return }
        let name = String(describing: type(of: error)), message = error.localizedDescription
        let stack = String(Thread.callStackSymbols.joined(separator: "\n").prefix(Self.maxStack))
        Task.detached(priority: .utility) { [self] in
            guard allow(key: Self.fingerprint(name, stack)) else { return }
            if store(Report.make(kind: kind, title: "\(name): \(message)", message: message, stack: stack, section: section, log: currentLog())) { countSession() }
        }
    }

    func suggest(_ text: String, section: String) async throws {
        guard Self.enabled else { throw AstralError.disabled }
        let message = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.maxText))
        guard !message.isEmpty else { throw AstralError.empty }
        let report = Report.make(kind: "suggestion", title: String(message.split(separator: "\n").first?.prefix(120) ?? ""), message: message, stack: "", section: section, log: [])
        let saved = await Task.detached(priority: .utility) { [self] in store(report) }.value
        guard saved else { throw AstralError.full }
        Task.detached(priority: .utility) { [self] in await flush() }
    }

    /// Name plus first frame without numbers or addresses, so variable data does not defeat the dedupe.
    static func fingerprint(_ name: String, _ stack: String) -> String {
        let frames = stack.split(separator: "\n")
        let frame = String(frames.first { !$0.contains("AstralReporter") } ?? frames.first ?? "")
        let clean = frame.replacingOccurrences(of: "0x[0-9a-fA-F]+", with: "#", options: .regularExpression)
            .replacingOccurrences(of: "[0-9]+", with: "#", options: .regularExpression)
        return String("\(name)|\(clean)".prefix(300))
    }
    private func allow(key: String) -> Bool {
        lock.lock(); defer { lock.unlock() }
        let now = Date()
        let previous = seen[key]
        if session >= Self.maxSession || (previous?.count ?? 0) >= Self.maxPerKey || now.timeIntervalSince(previous?.at ?? .distantPast) < Self.minGap { return false }
        seen[key] = (now, (previous?.count ?? 0) + 1)
        if seen.count > 50, let oldest = seen.min(by: { $0.value.at < $1.value.at })?.key { seen[oldest] = nil }
        return true
    }
    private func currentLog() -> [String] { lock.lock(); defer { lock.unlock() }; return lines }
    private func countSession() { lock.lock(); session += 1; lock.unlock() }

    // MARK: Queue

    private func store(_ report: Report) -> Bool {
        guard Self.enabled else { return false }
        let fm = FileManager.default
        try? fm.createDirectory(at: directory, withIntermediateDirectories: true)
        lock.lock()
        if count == nil || Date().timeIntervalSince(lastPurge) > Self.purgeEvery { purgeLocked() }
        if (count ?? 0) >= maxQueue { lock.unlock(); return false }
        lock.unlock()
        let name = String(format: "%015lld-%@.json", Int64(Date().timeIntervalSince1970 * 1000), String(UUID().uuidString.prefix(8)))
        guard let data = try? JSONEncoder().encode(report), (try? data.write(to: directory.appendingPathComponent(name), options: .atomic)) != nil else { return false }
        lock.lock(); count = (count ?? 0) + 1; lock.unlock()
        schedule()
        return true
    }
    private func purgeLocked() {
        lastPurge = Date(); let list = names(); count = list.count
        for name in list {
            let stamp = Double(name.split(separator: "-").first ?? "") ?? 0
            if Date().timeIntervalSince1970 * 1000 - stamp > Self.ttl * 1000 { dropLocked(name) }
        }
    }
    private func dropLocked(_ name: String) {
        try? FileManager.default.removeItem(at: directory.appendingPathComponent(name))
        if let current = count, current > 0 { count = current - 1 }
    }
    private func drop(_ name: String) { lock.lock(); dropLocked(name); lock.unlock() }

    /// Called at launch: purges old reports and arms the timer only if there is something to send.
    func start() {
        installCrashMarker()
        guard canSend else { return }
        Task.detached(priority: .utility) { [self] in purge(); schedule() }
    }
    private func purge() { lock.lock(); purgeLocked(); lock.unlock() }

    private func schedule(after delay: TimeInterval? = nil) {
        guard canSend else { return }
        lock.lock(); defer { lock.unlock() }
        if count == nil { count = names().count }
        guard timer == nil, !flushing, count! > 0 else { return }
        let wait = delay ?? min(Self.baseWait * pow(2, Double(min(failures, 10))), Self.maxWait)
        timer = Task.detached(priority: .utility) { [self] in
            try? await Task.sleep(for: .seconds(wait))
            guard !Task.isCancelled else { return }
            // Detach first: flush() cancels `timer`, and that must not be this task.
            lock.lock(); timer = nil; lock.unlock()
            await flush()
        }
    }

    // MARK: Crash marker

    private static var markerURL: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("astral-crash.json")
    }
    /// An uncaught NSException writes a marker (synchronously, no locks, no network); the next launch queues it as a crash.
    /// Signals and Swift traps are not covered: that needs a crash reporter.
    private func installCrashMarker() {
        guard Self.enabled else { return }
        Task.detached(priority: .utility) { [self] in
            if let data = try? Data(contentsOf: Self.markerURL) {
                try? FileManager.default.removeItem(at: Self.markerURL)
                if let report = try? JSONDecoder().decode(Report.self, from: data), store(report) { countSession() }
            }
        }
        NSSetUncaughtExceptionHandler { exception in
            let report = Report.make(kind: "crash", title: "\(exception.name.rawValue): \(exception.reason ?? "")", message: exception.reason ?? "",
                                     stack: String(exception.callStackSymbols.joined(separator: "\n").prefix(AstralReporter.maxStack)), section: "", log: [])
            if let data = try? JSONEncoder().encode(report) { try? data.write(to: AstralReporter.markerURL, options: .atomic) }
        }
    }

    // MARK: Sending

    private func request(_ route: String, body: Data? = nil) async throws -> (Data, HTTPURLResponse) {
        var request: URLRequest
        if Self.isSimulator {
            guard let token = Self.token, let url = URL(string: Self.endpoint + route) else { throw AstralError.disabled }
            request = URLRequest(url: url, timeoutInterval: 5)
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        } else {
            guard route == "/v1/report", let token = Self.relayToken, let url = Self.relayURL else { throw AstralError.disabled }
            request = URLRequest(url: url, timeoutInterval: 15)
            request.setValue(token, forHTTPHeaderField: "X-Relay-Token")
            request = WaveAPI.configured(for: url)?.authorized(request) ?? request
        }
        if let body { request.httpMethod = "POST"; request.httpBody = body; request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        let (data, response) = try await URLSession.shared.data(for: request)
        return (data, response as! HTTPURLResponse)
    }

    /// In series; the cycle stops at the first retryable failure. 400 and 413 are discarded.
    func flush() async {
        guard canSend, beginFlush() else { return }
        var wait: TimeInterval?
        defer { endFlush(); schedule(after: wait) }
        for name in names() {
            guard let body = try? Data(contentsOf: directory.appendingPathComponent(name)), (try? JSONDecoder().decode(Report.self, from: body)) != nil else { drop(name); continue }
            guard let (_, response) = try? await request("/v1/report", body: body) else { bump(); return }
            switch response.statusCode {
            case 200..<300: drop(name); reset()
            case 400, 413: drop(name)
            default:
                bump()
                if response.statusCode == 429, let after = TimeInterval(response.value(forHTTPHeaderField: "Retry-After") ?? ""), after > 0 { wait = min(after, Self.maxWait) }
                return
            }
        }
    }
    private func beginFlush() -> Bool {
        lock.lock(); defer { lock.unlock() }
        if flushing { return false }
        flushing = true; timer?.cancel(); timer = nil; purgeLocked(); return true
    }
    private func endFlush() { lock.lock(); flushing = false; lock.unlock() }
    private func bump() { lock.lock(); failures += 1; lock.unlock() }
    private func reset() { lock.lock(); failures = 0; lock.unlock() }

    // MARK: Improvements

    /// Number of finished improvements waiting to be shown. Call `ack()` after showing them.
    func updates() async -> Int {
        guard Self.isSimulator, canSend, let (data, response) = try? await request("/v1/updates?app=" + (Self.app.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")),
              (200..<300).contains(response.statusCode), let json = try? JSONSerialization.jsonObject(with: data) else { return 0 }
        let list = (json as? [[String: Any]]) ?? ((json as? [String: Any])?["updates"] as? [[String: Any]]) ?? ((json as? [String: Any])?["items"] as? [[String: Any]]) ?? []
        let ids = list.compactMap { $0["id"] }
        lock.lock(); pendingIDs = ids; lock.unlock()
        return ids.count
    }
    func ack() async {
        lock.lock(); let ids = pendingIDs; pendingIDs = []; lock.unlock()
        guard Self.isSimulator, canSend, !ids.isEmpty, let body = try? JSONSerialization.data(withJSONObject: ["app": Self.app, "ids": ids]) else { return }
        _ = try? await request("/v1/updates/ack", body: body)
    }

    /// Drops every pending report (used when the opt-in is turned off).
    func clearQueue() {
        lock.lock(); defer { lock.unlock() }
        for name in names() { dropLocked(name) }
        count = 0
    }

    // MARK: Token (Keychain, never in the binary)

    private static func query(_ extra: [String: Any] = [:]) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "app.wave.astral", kSecAttrAccount as String: "token"].merging(extra) { $1 }
    }
    static var hasToken: Bool { SecItemCopyMatching(query() as CFDictionary, nil) == errSecSuccess }
    private static var token: String? {
        var item: CFTypeRef?
        guard SecItemCopyMatching(query([kSecReturnData as String: true]) as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
    static func setToken(_ value: String) throws {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        SecItemDelete(query() as CFDictionary)
        guard !trimmed.isEmpty else { return }
        guard SecItemAdd(query([kSecValueData as String: Data(trimmed.utf8)]) as CFDictionary, nil) == errSecSuccess else { throw AstralError.keychain }
        shared.reset(); shared.schedule(after: 0)
    }
}

enum AstralError: LocalizedError {
    case disabled, empty, full, keychain
    var errorDescription: String? {
        switch self {
        case .disabled: return "Activa el envío a Astral en Ajustes."
        case .empty: return "Escribe tu sugerencia."
        case .full: return "Hay demasiados informes pendientes."
        case .keychain: return "No se pudo guardar el token en el llavero."
        }
    }
}

private extension AstralReporter.Report {
    static func make(kind: String, title: String, message: String, stack: String, section: String, log: [String]) -> Self {
        let info = Bundle.main.infoDictionary
        let version = "\(info?["CFBundleShortVersionString"] as? String ?? "?") (\(info?["CFBundleVersion"] as? String ?? "?"))"
        return Self(app: AstralReporter.app, project: "wave", kind: kind, title: String(title.prefix(200)), message: String(message.prefix(2000)), stack: stack,
                    section: section, version: version, device: "iOS " + ProcessInfo.processInfo.operatingSystemVersionString, logs: log.suffix(20).joined(separator: "\n"),
                    at: ISO8601DateFormatter().string(from: Date()))
    }
}

/// Suggestion box. The section is the one the person was on when the sheet was opened.
struct AstralSuggestionView: View {
    let section: WaveSection
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var sending = false
    @State private var notice: String?
    var body: some View {
        NavigationStack {
            Form {
                Section("Cuéntanos qué mejorar o qué falla") { TextEditor(text: $text).frame(minHeight: 140) }
                if let notice { Text(notice).font(.caption).foregroundStyle(.red) }
            }
            .navigationTitle("Enviar sugerencia").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Enviar") {
                        sending = true
                        Task {
                            do { try await AstralReporter.shared.suggest(text, section: section.rawValue); dismiss() }
                            catch { notice = error.localizedDescription }
                            sending = false
                        }
                    }.disabled(sending || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
    }
}
