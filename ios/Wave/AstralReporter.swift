import Foundation

/// Payload del contrato de ingesta de Astral. `logs` no viaja desde iOS.
struct AstralReport: Codable, Equatable {
    var id = UUID().uuidString
    var title: String
    var message: String
    var stack: String?
    var extra: [String: String]?
    var createdAt = Date()
}

/// Cola en disco de errores y envío directo a Astral (solo DEBUG) o al relay (DEBUG con xcconfig, o Release si la persona lo activa).
/// Sin canal habilitado no se captura nada (opt-in de ingest-contract.md:64).
final class AstralReporter {
    static let maxItems = 100
    static let maxBytes = 1_000_000
    static let ttl: TimeInterval = 7 * 24 * 3600
    static let endpoint = URL(string: "http://127.0.0.1:47821")!

    static let shared = AstralReporter(file: defaultFile, token: debugToken(), relay: { AstralRelaySender.configured != nil })

    private let file: URL
    private let token: String?
    private let relay: () -> Bool
    private let session: URLSession
    private let home: String
    private let lock = NSLock()

    init(file: URL, token: String?, relay: @escaping () -> Bool = { false }, session: URLSession = .shared, home: String = NSHomeDirectory()) {
        self.file = file
        self.token = token?.isEmpty == true ? nil : token
        self.relay = relay
        self.session = session
        self.home = home
    }

    static var defaultFile: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("astral-reports.json")
    }

    /// El token sale del entorno o de Info.plist y solo en DEBUG; en Release es siempre nil.
    static func debugToken() -> String? {
        #if DEBUG
        let value = ProcessInfo.processInfo.environment["ASTRAL_TOKEN"] ?? Bundle.main.object(forInfoDictionaryKey: "ASTRAL_TOKEN") as? String
        return value?.isEmpty == false ? value : nil
        #else
        return nil
        #endif
    }

    /// Hay canal si existe token de Astral (DEBUG) o relay configurado (xcconfig en Debug, opt-in del usuario).
    var enabled: Bool { token != nil || relay() }

    /// Quita secretos y rutas personales antes de encolar.
    func redact(_ text: String) -> String {
        var out = text.replacingOccurrences(of: home, with: "~")
        if let token { out = out.replacingOccurrences(of: token, with: "[oculto]") }
        let patterns = [
            "(?i)(authorization|x-relay-token)\\s*[:=]\\s*(bearer\\s+)?[^\\s,;\"']+",
            "(?i)bearer\\s+[A-Za-z0-9._~+/=-]+",
            "(?i)((?:access_|refresh_)?token|password)=[^&\\s\"']+",
            "/Users/[^/\\s]+"
        ]
        for pattern in patterns {
            guard let regex = try? NSRegularExpression(pattern: pattern) else { continue }
            let range = NSRange(out.startIndex..., in: out)
            out = regex.stringByReplacingMatches(in: out, range: range, withTemplate: pattern.hasPrefix("/Users") ? "~" : "[oculto]")
        }
        return out
    }

    /// Captura las excepciones no controladas (`record` solo guarda con canal habilitado) para enviarlas al volver a primer plano.
    static func installCrashCapture() {
        NSSetUncaughtExceptionHandler { exception in
            AstralReporter.shared.record(title: exception.name.rawValue, message: exception.reason ?? "", stack: exception.callStackSymbols.joined(separator: "\n"))
        }
    }

    func record(title: String, message: String, stack: String? = nil, extra: [String: String]? = nil) {
        guard enabled else { return }
        let report = AstralReport(title: redact(title), message: redact(message), stack: stack.map(redact), extra: extra?.mapValues(redact))
        lock.lock(); defer { lock.unlock() }
        var items = loadLocked()
        items.append(report)
        saveLocked(trim(items))
    }

    func pending() -> [AstralReport] {
        lock.lock(); defer { lock.unlock() }
        return loadLocked()
    }

    static func payload(_ report: AstralReport) throws -> Data {
        let encoder = JSONEncoder()
        encoder.keyEncodingStrategy = .convertToSnakeCase
        encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.sortedKeys]
        return try encoder.encode(report)
    }

    /// Vacía la cola. Solo en DEBUG; 400/413 son definitivos (se descartan), 401/429 cortan el lote.
    func flush() async {
        #if DEBUG
        guard let token else { return }
        for report in pending() {
            guard let body = try? Self.payload(report) else { remove([report.id]); continue }
            var request = URLRequest(url: Self.endpoint.appendingPathComponent("v1/errors"))
            request.httpMethod = "POST"
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
            request.timeoutInterval = 5
            guard let (_, response) = try? await session.data(for: request), let status = (response as? HTTPURLResponse)?.statusCode else { return }
            switch status {
            case 200..<300, 400, 413: remove([report.id])
            default: return
            }
        }
        #endif
    }

    /// Avisos de mejoras. Con token de Astral (DEBUG) van directos y se hace ack; si no, por el relay (con opt-in). Sin canal: nada.
    func updates() async -> [[String: Any]] {
        #if DEBUG
        if let token {
            var request = URLRequest(url: Self.endpoint.appendingPathComponent("v1/updates"))
            request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
            request.timeoutInterval = 5
            guard let (data, response) = try? await session.data(for: request), (response as? HTTPURLResponse)?.statusCode == 200,
                  let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let items = object["updates"] as? [[String: Any]], !items.isEmpty else { return [] }
            var ack = URLRequest(url: Self.endpoint.appendingPathComponent("v1/updates/ack"))
            ack.httpMethod = "POST"
            ack.setValue("application/json", forHTTPHeaderField: "Content-Type")
            ack.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
            ack.httpBody = try? JSONSerialization.data(withJSONObject: ["ids": items.compactMap { $0["id"] }])
            ack.timeoutInterval = 5
            _ = try? await session.data(for: ack)
            return items
        }
        #endif
        guard let relay = AstralRelaySender.configured else { return [] }
        return await relay.updates().map { $0 as [String: Any] }
    }

    func remove(_ ids: [String]) {
        lock.lock(); defer { lock.unlock() }
        saveLocked(loadLocked().filter { !ids.contains($0.id) })
    }

    private func trim(_ items: [AstralReport]) -> [AstralReport] {
        let cutoff = Date().addingTimeInterval(-Self.ttl)
        var kept = items.filter { $0.createdAt > cutoff }.suffix(Self.maxItems).map { $0 }
        while kept.count > 1, size(kept) > Self.maxBytes { kept.removeFirst() }
        return kept
    }

    private func size(_ items: [AstralReport]) -> Int { (try? Self.encoder.encode(items).count) ?? 0 }

    private static let encoder: JSONEncoder = { let e = JSONEncoder(); e.dateEncodingStrategy = .iso8601; return e }()
    private static let decoder: JSONDecoder = { let d = JSONDecoder(); d.dateDecodingStrategy = .iso8601; return d }()

    private func loadLocked() -> [AstralReport] {
        guard let data = try? Data(contentsOf: file) else { return [] }
        return (try? Self.decoder.decode([AstralReport].self, from: data)) ?? []
    }

    private func saveLocked(_ items: [AstralReport]) {
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        if let data = try? Self.encoder.encode(items) { try? data.write(to: file, options: .atomic) }
    }
}
