import Foundation

/// Las 4 bandas del perfil de sonido. Frecuencias, límites y JSON iguales que en desktop (`eq-profile.js`).
enum EQBand: Int, CaseIterable {
    case bass, lowMid, presence, treble

    var frequency: Double {
        switch self { case .bass: 90; case .lowMid: 400; case .presence: 3000; case .treble: 10000 }
    }
}

/// Ganancia en dB de cada banda, en el orden de `EQBand`.
typealias EQGains = SIMD4<Double>

struct EQProfile: Equatable {
    static let limit = 6.0
    var gains: EQGains
    var enabled: Bool

    init(gains: EQGains = .zero, enabled: Bool = false) {
        self.gains = Self.clamped(gains)
        self.enabled = enabled
    }

    static func clamped(_ gains: EQGains) -> EQGains {
        var result = gains
        for index in 0..<4 { result[index] = gains[index].isFinite ? min(max(gains[index], -limit), limit) : 0 }
        return result
    }

    /// Baja tanto como la mayor subida, para no recortar.
    static func preampDb(_ gains: EQGains) -> Double { -max(0, clamped(gains).max()) }

    private struct Stored: Codable {
        struct Gains: Codable { var bass, lowMid, presence, treble: Double }
        var version: Int
        var enabled: Bool
        var gains: Gains
    }

    /// nil si no hay perfil guardado o no se entiende.
    init?(json: String) {
        guard let stored = try? JSONDecoder().decode(Stored.self, from: Data(json.utf8)), stored.version == 1 else { return nil }
        let g = stored.gains
        self.init(gains: EQGains(g.bass, g.lowMid, g.presence, g.treble), enabled: stored.enabled)
    }

    var json: String {
        let stored = Stored(version: 1, enabled: enabled, gains: .init(bass: gains[0], lowMid: gains[1], presence: gains[2], treble: gains[3]))
        return (try? JSONEncoder().encode(stored)).map { String(decoding: $0, as: UTF8.self) } ?? ""
    }
}
