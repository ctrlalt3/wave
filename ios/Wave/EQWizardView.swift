import SwiftUI

struct EQWizardView: View {
    /// Recibe el mensaje final tras guardar el ajuste. Cancelar no lo llama.
    let finished: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject private var player: WavePlayer
    @EnvironmentObject private var local: LocalLibrary
    @EnvironmentObject private var preferences: LibraryPreferences
    @EnvironmentObject private var history: PlaybackHistory
    @State private var audition = EQAudition()
    @State private var resumes = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 20) {
                    Text("¿Cuál suena mejor?").font(WaveTheme.titleFont).accessibilityAddTraits(.isHeader)
                    if let message = audition.message {
                        Text(message).foregroundStyle(WaveTheme.secondary)
                    } else if let step = audition.wizard.current {
                        Text("Cambia entre A y B las veces que quieras.").foregroundStyle(WaveTheme.secondary)
                        Text(step.round == 0 ? "Comparación \(step.number) de \(step.total)" : "Para afinar: \(step.number) de \(step.total)")
                            .font(WaveTheme.headingFont.monospacedDigit())
                        HStack(spacing: 16) {
                            pad("A", side: .a)
                            pad("B", side: .b)
                        }
                        Text("Sonando: \(audition.trackName)").font(.subheadline).foregroundStyle(WaveTheme.secondary)
                        VStack(spacing: 12) {
                            answer("Prefiero A", .a)
                            answer("Prefiero B", .b)
                            answer("No noto diferencia", .same)
                        }
                    }
                }
                .multilineTextAlignment(.center)
                .frame(maxWidth: 480)
                .frame(maxWidth: .infinity)
                .padding()
            }
            .background(WaveTheme.background)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } } }
        }
        .task {
            resumes = player.playing
            player.pause()
            let songs = await candidates()
            guard !Task.isCancelled else { return }
            audition.begin(with: songs)
        }
        .onDisappear {
            audition.end()
            player.applyEQ()
            if resumes { player.resume() }
        }
        // Si la música se reanuda desde la pantalla bloqueada o los auriculares, se abandona el asistente.
        .onChange(of: player.playing) { _, playing in
            if playing { resumes = false; dismiss() }
        }
    }

    private func pad(_ title: String, side: EQWizard.Choice) -> some View {
        let selected = audition.side == side
        return Button { audition.listen(side) } label: {
            Text(title).font(.largeTitle.width(.condensed).weight(.heavy))
                .frame(maxWidth: .infinity, minHeight: 112)
                .foregroundStyle(selected ? WaveTheme.onAccent : WaveTheme.ink)
                .background(selected ? WaveTheme.accent : WaveTheme.panel, in: .rect(cornerRadius: 14))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Escuchar \(title)")
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func answer(_ title: String, _ choice: EQWizard.Choice) -> some View {
        Button {
            guard let gains = audition.answer(choice) else { return }
            WaveEQ.save(EQProfile(gains: gains, enabled: true))
            finished(gains == .zero ? "No notaste diferencias, así que tu música suena igual que antes." : "Listo. Tu ajuste ya está activado.")
            dismiss()
        } label: { Text(title).frame(maxWidth: .infinity) }
        .buttonStyle(.bordered)
        .controlSize(.large)
    }

    /// La biblioteca del dispositivo; si está vacía y hay conexión, la del servidor.
    private func candidates() async -> [PlaybackSong] {
        await local.load()
        var songs = local.songs.filter { !$0.hidden }.map { local.playable($0) }
        if songs.isEmpty, WaveConnectivity.connected,
           let api = try? WaveAPI(server: UserDefaults.standard.string(forKey: WaveServer.key) ?? ""),
           let contents = try? await api.allContents() {
            let hidden = Set(contents.state.hidden)
            songs = contents.tracks.filter { !hidden.contains($0.relPath) }.compactMap { try? PlaybackSong.server($0, api: api) }
        }
        let heard = Set(history.entries.map(\.id))
        return EQWizard.pickFragments(songs, liked: { preferences.liked($0) }, plays: { heard.contains($0.id) ? 1 : 0 })
    }
}
