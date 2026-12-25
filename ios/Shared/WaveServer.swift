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
    /// Grupo compartido con el widget (`keychain-access-groups` en project.yml, sin el prefijo del equipo).
    static let sharedGroup = "app.wave.music.shared"
    private static var migrated: Set<String> = []
    private static let migratedLock = NSLock()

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

    /// Token del host, pasándolo al grupo compartido si se guardó antes en el grupo propio de la app
    /// (las altas antiguas no tenían grupo y el widget no podía leerlas). Copia primero y borra después:
    /// si el target no tiene el grupo (WaveAgent), el token se queda donde estaba.
    static func migratedToken(host: String) -> String? {
        var q = query(host)
        q[kSecReturnData as String] = true
        q[kSecReturnAttributes as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let item = out as? [String: Any],
              let data = item[kSecValueData as String] as? Data, let token = String(data: data, encoding: .utf8) else { return nil }
        let key = host.lowercased()
        guard let group = item[kSecAttrAccessGroup as String] as? String, !group.hasSuffix("." + sharedGroup),
              let dot = group.firstIndex(of: ".") else { return token }
        migratedLock.lock(); let first = migrated.insert(key).inserted; migratedLock.unlock()
        guard first else { return token }
        var add = query(host)
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        add[kSecAttrAccessGroup as String] = String(group[...dot]) + sharedGroup
        let status = SecItemAdd(add as CFDictionary, nil)
        if status == errSecSuccess || status == errSecDuplicateItem {
            var old = query(host)
            old[kSecAttrAccessGroup as String] = group
            SecItemDelete(old as CFDictionary)
        }
        return token
    }
}
