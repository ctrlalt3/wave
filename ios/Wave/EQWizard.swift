import Foundation

/// Lógica del asistente A/B, sin interfaz. Mismos números que `eq-wizard.js` en desktop.
struct EQWizard {
    struct Option: Equatable { let gains: EQGains; var trimDb = 0.0 }
    struct Step {
        let band: EQBand
        let round: Int
        let number: Int
        let total: Int
        let a: Option
        let b: Option
    }
    enum Choice { case a, b, same }

    static let fragmentSeconds = 20.0
    // Salto en dB de cada ronda: ±4 para elegir dirección y ±2 alrededor de lo elegido para afinar.
    private static let steps = [4.0, 2.0]
    // Parte aproximada del espectro que mueve cada banda; el resto (0,44) no cambia.
    private static let weights = [0.18, 0.15, 0.15, 0.08]

    private(set) var gains = EQGains.zero
    private(set) var current: Step?
    private var queue = EQBand.allCases
    private var next: [EQBand] = []
    private var index = 0
    private var round = 0
    private let swapSides: () -> Bool

    init(swapSides: @escaping () -> Bool = { Bool.random() }) {
        self.swapSides = swapSides
        prepare()
    }

    /// Sin diferencia, la banda se queda como está y no se vuelve a preguntar.
    mutating func answer(_ choice: Choice) {
        guard let step = current else { return }
        if choice != .same {
            gains = choice == .a ? step.a.gains : step.b.gains
            next.append(step.band)
        }
        index += 1
        prepare()
    }

    private mutating func prepare() {
        if index >= queue.count { queue = next; next = []; index = 0; round += 1 }
        guard index < queue.count, round < Self.steps.count else { current = nil; return }
        let band = queue[index]
        var options = [Self.steps[round], -Self.steps[round]].map { delta -> EQGains in
            var shifted = gains
            shifted[band.rawValue] += delta
            return EQProfile.clamped(shifted)
        }
        if swapSides() { options.reverse() }
        // Baja la opción más fuerte hasta la otra. Nunca sube nada, así no recorta.
        let levels = options.map(Self.loudnessDb)
        let quiet = levels.min() ?? 0
        current = Step(band: band, round: round, number: index + 1, total: queue.count,
                       a: Option(gains: options[0], trimDb: quiet - levels[0]),
                       b: Option(gains: options[1], trimDb: quiet - levels[1]))
    }

    /// Volumen percibido estimado en dB, preamp incluido.
    static func loudnessDb(_ gains: EQGains) -> Double {
        let power = (0..<4).reduce(0.44) { $0 + weights[$1] * pow(10, gains[$1] / 10) }
        return EQProfile.preampDb(gains) + 10 * log10(power)
    }

    /// Favoritas primero, luego las ya escuchadas; los empates salen al azar. Sin repetidas.
    static func pickFragments<Song: Identifiable>(_ songs: [Song], liked: (Song) -> Bool, plays: (Song) -> Int) -> [Song] {
        var seen = Set<Song.ID>()
        return songs.filter { seen.insert($0.id).inserted }
            .map { (song: $0, liked: liked($0) ? 1 : 0, plays: plays($0), order: Double.random(in: 0..<1)) }
            .sorted { ($1.liked, $1.plays, $0.order) < ($0.liked, $0.plays, $1.order) }
            .prefix(EQBand.allCases.count).map(\.song)
    }

    /// El fragmento empieza al 40 % de la canción, donde suele estar ya todo el arreglo.
    static func fragmentStart(duration: Double) -> Double {
        duration.isFinite && duration > fragmentSeconds ? min(duration * 0.4, duration - fragmentSeconds) : 0
    }
}
