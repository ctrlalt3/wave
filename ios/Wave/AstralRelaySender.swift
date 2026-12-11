import Foundation

/// Opt-in del envío de informes en el iPhone: ajuste apagado por defecto; el token del relay vive en el Keychain, nunca en el bundle.
enum ReportingOptIn {
    static let key = "wave.reporting.enabled"

    static func enabled(defaults: UserDefaults = .standard) -> Bool { defaults.bool(forKey: key) }

    private static func account(_ host: String) -> String { "relay|" + host.lowercased() }

    static func token(host: String) -> String? { WaveKeychain.token(host: account(host)) }

    /// Activa el envío guardando el token en el Keychain para el servidor configurado.
    static func enable(token: String, defaults: UserDefaults = .standard) -> Bool {
        let token = token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty, let host = URL(string: WaveServer.address(defaults: defaults))?.host,
              WaveKeychain.save(token, host: account(host)) else { return false }
        defaults.set(true, forKey: key)
        return true
    }

    /// Desactiva el envío: borra el token y vacía la cola.
    static func disable(reporter: AstralReporter = .shared, defaults: UserDefaults = .standard) {
        if let host = URL(string: WaveServer.address(defaults: defaults))?.host { WaveKeychain.delete(host: account(host)) }
        defaults.set(false, forKey: key)
        reporter.remove(reporter.pending().map(\.id))
    }
}

/// Envío de la cola de AstralReporter al relay del servidor de Wave. Canal: RELAY_TOKEN y WAVE_RELAY_URL de Config/Local.xcconfig (solo Debug),
/// o el opt-in de la persona (token en el Keychain, servidor configurado), que vale también en Release.
struct AstralRelaySender {
    let token: String
    let endpoint: URL
    var session: URLSession = .shared

    static var configured: AstralRelaySender? { configured() }

    static func configured(defaults: UserDefaults = .standard, info: [String: Any] = Bundle.main.infoDictionary ?? [:]) -> AstralRelaySender? {
        #if DEBUG
        if let token = info["RELAY_TOKEN"] as? String, !token.isEmpty,
           let raw = info["WAVE_RELAY_URL"] as? String, let base = URL(string: raw), base.host != nil {
            return AstralRelaySender(token: token, endpoint: base.appendingPathComponent("api/relay/errors"))
        }
        #endif
        guard ReportingOptIn.enabled(defaults: defaults), let base = URL(string: WaveServer.address(defaults: defaults)), let host = base.host,
              base.scheme == "https" || WaveServer.allowsInsecure(host: host),
              let token = ReportingOptIn.token(host: host) else { return nil }
        return AstralRelaySender(token: token, endpoint: base.appendingPathComponent("api/relay/errors"))
    }

    /// Publica los errores pendientes y borra de la cola solo los que el relay acepta con 2xx; cualquier otra respuesta corta el lote.
    func flush(_ reporter: AstralReporter) async {
        var sent: [String] = []
        for report in reporter.pending() {
            guard let body = try? AstralReporter.payload(report) else { continue }
            var request = URLRequest(url: endpoint)
            request.httpMethod = "POST"
            request.httpBody = body
            request.timeoutInterval = 10
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue(token, forHTTPHeaderField: "X-Relay-Token")
            request = WaveAPI.configured(for: endpoint)?.authorized(request) ?? request
            guard let (_, response) = try? await session.data(for: request), let status = (response as? HTTPURLResponse)?.statusCode,
                  (200..<300).contains(status) else { break }
            sent.append(report.id)
        }
        if !sent.isEmpty { reporter.remove(sent) }
    }

    private var updatesURL: URL { endpoint.deletingLastPathComponent().appendingPathComponent("updates") }

    private func authorized(_ url: URL, method: String = "GET", body: Data? = nil) -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.httpBody = body
        request.timeoutInterval = 10
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(token, forHTTPHeaderField: "X-Relay-Token")
        return WaveAPI.configured(for: url)?.authorized(request) ?? request
    }

    /// Avisos de mejoras publicados por el desktop (solo id, title, message, date: son texto no confiable). Hace ack de lo recibido;
    /// el desktop lo reenvía a Astral. Un fallo del ack no pierde los avisos: se devuelven igualmente.
    func updates() async -> [[String: String]] {
        guard let (data, response) = try? await session.data(for: authorized(updatesURL)), (response as? HTTPURLResponse)?.statusCode == 200,
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let raw = object["updates"] as? [[String: Any]] else { return [] }
        let items = raw.compactMap { item -> [String: String]? in
            guard let id = item["id"] as? String, let title = item["title"] as? String, let message = item["message"] as? String else { return nil }
            var out = ["id": id, "title": title, "message": message]
            if let date = item["date"] as? String { out["date"] = date }
            return out
        }
        guard !items.isEmpty, let body = try? JSONSerialization.data(withJSONObject: ["ids": items.prefix(50).compactMap { $0["id"] }]) else { return items }
        _ = try? await session.data(for: authorized(updatesURL.appendingPathComponent("ack"), method: "POST", body: body))
        return items
    }
}
