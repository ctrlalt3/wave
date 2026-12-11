import SwiftUI

struct SoundSettingsSection: View {
    @AppStorage(WaveEQ.key) private var stored = ""
    @AppStorage("wave.settings.expanded.sonido") private var expanded = true
    @EnvironmentObject private var player: WavePlayer
    @State private var showsWizard = false
    @State private var confirmingDelete = false
    @State private var result: String?

    private var profile: EQProfile? { EQProfile(json: stored) }

    var body: some View {
        WaveCollapsibleSection(title: "Sonido", expanded: $expanded) {
            if profile == nil {
                Text("Escucha dos versiones de tus canciones y elige la que te guste más. Tarda un par de minutos y tus archivos no cambian.")
                    .font(.caption).foregroundStyle(WaveTheme.secondary)
            } else {
                Toggle("Usar mi ajuste de sonido", isOn: Binding(get: { profile?.enabled == true }, set: { enabled in
                    guard var updated = profile else { return }
                    updated.enabled = enabled
                    WaveEQ.save(updated)
                    player.applyEQ()
                    result = nil
                }))
                Text("No se aplica a las canciones de la app Música.").font(.caption).foregroundStyle(WaveTheme.secondary)
            }
            Button(profile == nil ? "Ajustar mi sonido" : "Repetir ajuste") {
                result = nil
                confirmingDelete = false
                showsWizard = true
            }
            .sheet(isPresented: $showsWizard) { EQWizardView { result = $0 } }
            if profile != nil {
                Button(confirmingDelete ? "Confirmar borrado" : "Borrar ajuste", role: .destructive) {
                    guard confirmingDelete else { confirmingDelete = true; return }
                    confirmingDelete = false
                    WaveEQ.save(nil)
                    result = "Ajuste borrado."
                }
            }
            if let result { Text(result).font(.caption) }
        }
        .listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
    }
}
