import Foundation

/// Envío de la cola de AstralReporter al relay del servidor de Wave (iPhone real, sin token de Astral).
/// Solo en Debug: RELAY_TOKEN y WAVE_RELAY_URL llegan desde Config/Local.xcconfig vía Info.plist; en Release no hay canal.
struct AstralRelaySender {
    let token: String
    let endpoint: URL
    var session: URLSession = .shared

    static var configured: AstralRelaySender? {
        #if DEBUG
        let info = Bundle.main.infoDictionary ?? [:]
        guard let token = info["RELAY_TOKEN"] as? String, !token.isEmpty,
              let raw = info["WAVE_RELAY_URL"] as? String, let base = URL(string: raw), base.host != nil else { return nil }
        return AstralRelaySender(token: token, endpoint: base.appendingPathComponent("api/relay/errors"))
        #else
        return nil
        #endif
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
