import Foundation

/// Llamadas de sesión que no pasan por el sync: carpetas, historial y restaurar.

struct SessionEvent: Decodable, Identifiable, Equatable {
    let id: Int
    let ts: Double
    let device: String?
    let action: String
    let path: String
    let sha256: String

    var removed: Bool { action == "removed" }
}

extension WaveAPI {
    static let outdatedServer = "Hay que actualizar el servidor de Wave para usar esta función."

    /// Un servidor sin estas rutas responde 404.
    static func sessionError(status: Int, data: Data) -> String {
        struct Reply: Decodable { let error: String }
        switch (try? JSONDecoder().decode(Reply.self, from: data))?.error {
        case "not_found": return "Ese cambio ya no está en el historial."
        case "not_available": return "El servidor ya no tiene una copia de esa canción."
        case "content_changed": return "La copia del servidor ha cambiado y no se puede restaurar."
        case "path_exists": return "Ya hay un archivo con ese nombre."
        case "bad_path": return "Ese nombre no es válido."
        default: return status == 404 ? outdatedServer : "El servidor respondió \(status)."
        }
    }

    private func sessionRequest<T: Decodable>(_ components: [String], query: [URLQueryItem] = [], body: [String: Any]? = nil) async throws -> T {
        guard WaveConnectivity.connected else { throw Failure(message: WaveConnectivity.offlineMessage) }
        var parts = URLComponents(url: url(["api", "session"] + components), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { parts.queryItems = query }
        var request = authorizedRequest(parts.url!)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        if let body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 { throw Self.unauthorized }
        guard (200..<300).contains(status) else { throw Failure(message: Self.sessionError(status: status, data: data)) }
        return try JSONDecoder().decode(T.self, from: data)
    }

    func sessionFolders() async throws -> [String] {
        struct Reply: Decodable { let folders: [String] }
        let reply: Reply = try await sessionRequest([])
        return reply.folders
    }

    func createSessionFolder(_ path: String) async throws -> String {
        struct Reply: Decodable { let path: String }
        let reply: Reply = try await sessionRequest(["folders"], body: ["path": path])
        return reply.path
    }

    func sessionHistory(before: Int?, limit: Int) async throws -> [SessionEvent] {
        struct Reply: Decodable { let events: [SessionEvent] }
        var query = [URLQueryItem(name: "limit", value: String(limit))]
        if let before { query.append(URLQueryItem(name: "before", value: String(before))) }
        let reply: Reply = try await sessionRequest(["history"], query: query)
        return reply.events
    }

    func restoreSessionEvent(_ id: Int) async throws -> String {
        struct Reply: Decodable { let path: String }
        let reply: Reply = try await sessionRequest(["restore"], body: ["id": id])
        return reply.path
    }
}

extension SyncCoordinator {
    func refreshSessionFolders() async {
        guard let api else { return }
        do {
            let folders = Set(try await api.sessionFolders().map(\.precomposedStringWithCanonicalMapping).filter(SessionIndex.contains))
            if sessionNotice == WaveAPI.outdatedServer { sessionNotice = nil }
            if folders != session.folders { session.folders = folders; saveSession() }
        } catch let error as WaveAPI.Failure {
            sessionNotice = error.message
        } catch {
            // Sin red: se queda la última lista; el estado de la conexión ya se muestra arriba.
        }
    }

    func createSessionFolder(_ name: String, in folder: String) async throws {
        let clean = name.trimmingCharacters(in: .whitespacesAndNewlines).precomposedStringWithCanonicalMapping
        guard !clean.isEmpty, !clean.contains("/"), !clean.hasPrefix("."), SessionIndex.contains(folder + "/" + clean) else {
            throw WaveAPI.Failure(message: "Ese nombre no es válido.")
        }
        guard let api else { throw WaveAPI.Failure(message: WaveConnectivity.offlineMessage) }
        let path = try await api.createSessionFolder(folder + "/" + clean)
        session.folders = (session.folders ?? []).union([path])
        saveSession()
    }
}
