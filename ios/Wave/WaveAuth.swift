import AVFoundation
import Foundation

extension WaveAPI {
    /// Cabeceras de autenticación solo para URLs del propio servidor.
    func authHeaders(for url: URL) -> [String: String] {
        guard let token, !token.isEmpty, url.host?.lowercased() == base.host?.lowercased(), url.scheme == base.scheme else { return [:] }
        return ["Authorization": "Bearer " + token]
    }
    func authorized(_ request: URLRequest) -> URLRequest {
        var request = request
        if let url = request.url { for (name, value) in authHeaders(for: url) { request.setValue(value, forHTTPHeaderField: name) } }
        return request
    }
    func authorizedRequest(_ url: URL) -> URLRequest { authorized(URLRequest(url: url)) }
    /// Audio en streaming: AVFoundation no usa `URLRequest`, las cabeceras van en las opciones.
    func asset(_ url: URL) -> AVURLAsset {
        let headers = authHeaders(for: url)
        return AVURLAsset(url: url, options: headers.isEmpty ? nil : ["AVURLAssetHTTPHeaderFieldsKey": headers])
    }
    /// El cliente del servidor configurado si `url` pertenece a él; sirve a código que solo tiene una URL (reproductor, carátulas).
    static func configured(for url: URL) -> WaveAPI? {
        guard let server = UserDefaults.standard.string(forKey: WaveServer.key), let api = try? WaveAPI(server: server),
              api.base.host?.lowercased() == url.host?.lowercased() else { return nil }
        return api
    }
    static let unauthorized = Failure(message: "Este dispositivo no tiene permiso en el servidor. Introduce un código de alta en Ajustes.")

    /// Canjea un código de un solo uso por el token del dispositivo y lo guarda en el Keychain.
    func enroll(code: String, name: String) async throws {
        var request = URLRequest(url: url(["api", "auth", "enroll"]))
        request.httpMethod = "POST"; request.timeoutInterval = 25
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["code": code.trimmingCharacters(in: .whitespacesAndNewlines), "name": name])
        let (data, response) = try await session.data(for: request)
        struct Result: Decodable { let token: String }
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
              let token = try? JSONDecoder().decode(Result.self, from: data).token, !token.isEmpty else {
            throw Failure(message: "El código no es válido o ha caducado. Pide uno nuevo.")
        }
        guard let host = base.host, WaveKeychain.save(token, host: host) else { throw Failure(message: "No se pudo guardar el acceso en este dispositivo.") }
    }
}
