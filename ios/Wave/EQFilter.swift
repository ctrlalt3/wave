import Foundation

/// Un biquad RBJ ya normalizado (a0 = 1).
struct Biquad {
    var b0 = 1.0, b1 = 0.0, b2 = 0.0, a1 = 0.0, a2 = 0.0

    /// Graves y agudos son shelves con S = 1; las dos bandas centrales, campanas con Q = 1 (como WebAudio).
    init(band: EQBand, gainDb: Double, sampleRate: Double) {
        // A 8 o 16 kHz la banda alta quedaría por encima de Nyquist y el filtro sería inestable.
        guard sampleRate > 0, band.frequency < sampleRate / 2 else { return }
        let a = pow(10, gainDb / 40)
        let w0 = 2 * Double.pi * band.frequency / sampleRate
        let cosine = cos(w0)
        let b: (Double, Double, Double), den: (Double, Double, Double)
        switch band {
        case .lowMid, .presence:
            let alpha = sin(w0) / 2
            b = (1 + alpha * a, -2 * cosine, 1 - alpha * a)
            den = (1 + alpha / a, -2 * cosine, 1 - alpha / a)
        case .bass, .treble:
            let sign: Double = band == .bass ? 1 : -1
            let k = 2 * a.squareRoot() * sin(w0) / 2 * 2.0.squareRoot()
            b = (a * ((a + 1) - sign * (a - 1) * cosine + k),
                 sign * 2 * a * ((a - 1) - sign * (a + 1) * cosine),
                 a * ((a + 1) - sign * (a - 1) * cosine - k))
            den = ((a + 1) + sign * (a - 1) * cosine + k,
                   sign * -2 * ((a - 1) + sign * (a + 1) * cosine),
                   (a + 1) + sign * (a - 1) * cosine - k)
        }
        b0 = b.0 / den.0; b1 = b.1 / den.0; b2 = b.2 / den.0
        a1 = den.1 / den.0; a2 = den.2 / den.0
    }
}

/// Los 4 biquads en cadena más la ganancia previa, con estado por canal.
struct EQFilter {
    private let sampleRate: Double
    private var coefficients: [Biquad]
    private var state: [(Double, Double)]
    private var gain = 1.0
    private let channels: Int

    init(sampleRate: Double, channels: Int) {
        self.sampleRate = sampleRate
        self.channels = max(1, channels)
        coefficients = EQBand.allCases.map { Biquad(band: $0, gainDb: 0, sampleRate: sampleRate) }
        state = Array(repeating: (0, 0), count: self.channels * EQBand.allCases.count)
    }

    /// No reserva memoria: se llama desde el hilo de audio.
    mutating func configure(gains: EQGains, totalGainDb: Double) {
        for band in EQBand.allCases {
            coefficients[band.rawValue] = Biquad(band: band, gainDb: gains[band.rawValue], sampleRate: sampleRate)
        }
        gain = pow(10, totalGainDb / 20)
    }

    mutating func reset() {
        for index in state.indices { state[index] = (0, 0) }
    }

    /// `stride` > 1 para audio intercalado.
    mutating func process(_ samples: UnsafeMutablePointer<Float>, frames: Int, channel: Int, stride: Int = 1) {
        guard channel < channels else { return }
        for frame in 0..<frames {
            var value = Double(samples[frame * stride]) * gain
            for band in 0..<coefficients.count {
                let c = coefficients[band], slot = channel * coefficients.count + band
                // Forma directa II transpuesta.
                let output = c.b0 * value + state[slot].0
                state[slot] = (c.b1 * value - c.a1 * output + state[slot].1, c.b2 * value - c.a2 * output)
                value = output
            }
            samples[frame * stride] = Float(value)
        }
    }
}
