import AVFoundation
import Observation

/// Reproduce los fragmentos del asistente con un reproductor aparte, así la canción
/// que sonaba, su posición y el historial no se mueven.
@MainActor
@Observable
final class EQAudition {
    private(set) var wizard = EQWizard()
    private(set) var side = EQWizard.Choice.a
    private(set) var trackName = ""
    /// Cargando, vacío o error; nil cuando se puede comparar.
    private(set) var message: String? = "Buscando canciones…"

    @ObservationIgnored private let player = AVPlayer()
    @ObservationIgnored private var fragments: [PlaybackSong] = []
    @ObservationIgnored private var loadedID: String?
    @ObservationIgnored private var loading: Task<Void, Never>?
    @ObservationIgnored private var start = CMTime.zero
    @ObservationIgnored private var loop: NSObjectProtocol?

    func begin(with songs: [PlaybackSong]) {
        guard !songs.isEmpty else {
            message = "No hay canciones para probar. Elige una carpeta de música o conecta el servidor."
            return
        }
        fragments = songs
        // Sin esto, con el interruptor de silencio no se oiría si aún no había sonado nada.
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
        try? AVAudioSession.sharedInstance().setActive(true)
        player.actionAtItemEnd = .none
        loop = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: nil, queue: .main) { [weak self] notification in
            let ended = (notification.object as? AVPlayerItem).map(ObjectIdentifier.init)
            MainActor.assumeIsolated {
                guard let self, let item = self.player.currentItem, ObjectIdentifier(item) == ended else { return }
                self.player.seek(to: self.start)
                self.player.play()
            }
        }
        showStep()
    }

    func listen(_ side: EQWizard.Choice) {
        guard let step = wizard.current else { return }
        self.side = side
        let option = side == .b ? step.b : step.a
        WaveEQ.preview(option.gains, trimDb: option.trimDb)
        if loading == nil { player.play() }
    }

    /// Devuelve las ganancias elegidas cuando ya no quedan comparaciones.
    func answer(_ choice: EQWizard.Choice) -> EQGains? {
        wizard.answer(choice)
        guard wizard.current != nil else { return wizard.gains }
        showStep()
        return nil
    }

    func end() {
        loading?.cancel()
        player.pause()
        player.replaceCurrentItem(with: nil)
        if let loop { NotificationCenter.default.removeObserver(loop) }
        loop = nil
        WaveEQ.endPreview()
    }

    private func showStep() {
        guard let step = wizard.current else { return }
        // Una canción por banda: la segunda vuelta repite la misma.
        let song = fragments[step.band.rawValue % fragments.count]
        message = nil
        if song.id != loadedID { load(song) }
        listen(.a)
    }

    private func load(_ song: PlaybackSong) {
        loadedID = song.id
        trackName = song.track.name
        loading?.cancel()
        player.pause()
        loading = Task {
            do {
                guard let url = song.url else { throw URLError(.badURL) }
                let item = WavePlayer.item(for: url)
                let duration = try await item.asset.load(.duration).seconds
                await WaveEQ.attach(to: item)
                try Task.checkCancellation()
                let from = EQWizard.fragmentStart(duration: duration)
                start = CMTime(seconds: from, preferredTimescale: 600)
                if duration > EQWizard.fragmentSeconds {
                    item.forwardPlaybackEndTime = CMTime(seconds: from + EQWizard.fragmentSeconds, preferredTimescale: 600)
                }
                player.replaceCurrentItem(with: item)
                _ = await player.seek(to: start)
                try Task.checkCancellation()
                loading = nil
                player.play()
            } catch {
                guard !Task.isCancelled else { return }
                // Si una canción no se puede abrir, se prueba con las demás.
                loading = nil
                loadedID = nil
                fragments.removeAll { $0.id == song.id }
                if fragments.isEmpty {
                    message = "No se pudo reproducir ninguna canción de prueba. Comprueba tus archivos o la conexión."
                } else { showStep() }
            }
        }
    }
}
