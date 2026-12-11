import Foundation

/// Opt-in del envío de informes en el iPhone (Release): ajuste apagado por defecto; el token del relay vive en el Keychain, nunca en el bundle.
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
        reporter.clearQueue()
    }
}
