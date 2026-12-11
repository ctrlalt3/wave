import Foundation
import Security

/// Dirección del servidor: una sola clave y sin dominio por defecto.
enum WaveServer {
    static let key = "wave.server"

    /// Dirección guardada, sin espacios; vacía si el usuario aún no ha configurado ninguna.
    static func address(defaults: UserDefaults = .standard) -> String {
        defaults.string(forKey: key)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    /// `http:` solo para este Mac/iPhone, red local o `.local`; el resto exige HTTPS.
    static func allowsInsecure(host: String) -> Bool {
        let host = host.lowercased()
        if host == "localhost" || host.hasSuffix(".localhost") || host.hasSuffix(".local") || host == "::1" { return true }
        let parts = host.split(separator: ".").compactMap { Int($0) }
        guard parts.count == 4, host.split(separator: ".").count == 4, parts.allSatisfy({ (0...255).contains($0) }) else { return false }
        return parts[0] == 127 || parts[0] == 10 || (parts[0] == 192 && parts[1] == 168) || (parts[0] == 172 && (16...31).contains(parts[1]))
    }
}

/// Token de dispositivo en el Keychain, uno por host de servidor.
enum WaveKeychain {
    private static let service = "app.wave.music.device-token"

    private static func query(_ host: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: host.lowercased()]
    }
    static func token(host: String) -> String? {
        var q = query(host)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
    @discardableResult
    static func save(_ token: String, host: String) -> Bool {
        delete(host: host)
        var q = query(host)
        q[kSecValueData as String] = Data(token.utf8)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
    }
    static func delete(host: String) { SecItemDelete(query(host) as CFDictionary) }
}
