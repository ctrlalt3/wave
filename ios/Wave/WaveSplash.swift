import SwiftUI

/// Entrada de la marca al abrir: unos 0,7 s, sin bloquear toques. Con Reducir movimiento no aparece.
struct WaveSplash: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown = true
    @State private var drawn = false
    private let heights: [CGFloat] = [0.27, 0.6, 1, 0.47, 0.67, 0.4]

    var body: some View {
        if shown && !reduceMotion {
            ZStack {
                WaveTheme.background.ignoresSafeArea()
                HStack(spacing: 10) {
                    ForEach(heights.indices, id: \.self) { i in
                        Capsule().fill(Color.accentColor)
                            .frame(width: 6, height: 54 * heights[i])
                            .scaleEffect(y: drawn ? 1 : 0.05)
                            .opacity(drawn ? 1 : 0)
                            .animation(.timingCurve(0.23, 1, 0.32, 1, duration: 0.36).delay(Double(i) * 0.04), value: drawn)
                    }
                }
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            .transition(.opacity)
            .task {
                drawn = true
                try? await Task.sleep(nanoseconds: 500_000_000)
                withAnimation(.easeOut(duration: 0.22)) { shown = false }
            }
        }
    }
}
