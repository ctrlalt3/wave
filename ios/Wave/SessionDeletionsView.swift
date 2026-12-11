import SwiftUI

/// Borrados hechos en otro dispositivo: no se aplican aquí hasta confirmar la lista.
struct SessionDeletionsView: View {
    @EnvironmentObject private var sync: SyncCoordinator
    @State private var confirming: [String]?

    var body: some View {
        let paths = sync.session.deleted.keys.sorted()
        List {
            if paths.isEmpty {
                Section { Text("No hay nada que borrar.").foregroundStyle(WaveTheme.secondary) }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            } else {
                Section {
                    Text("Se borraron en otro dispositivo. Aquí siguen hasta que confirmes.")
                    Button("Borrar \(songsText(paths.count))", role: .destructive) { confirming = paths }.foregroundStyle(WaveTheme.danger)
                }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
                Section(header: Text("Se borrarán").listRowInsets(WaveTheme.flushInsets)) {
                    ForEach(paths, id: \.self) { path in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(SessionIndex.name(path))
                            Text((path as NSString).deletingLastPathComponent).font(.caption).foregroundStyle(WaveTheme.secondary)
                        }
                    }
                }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            }
        }
        .waveLibraryStyle().wavePage(title: "Borrados pendientes")
        .confirmationDialog("¿Borrar \(songsText(confirming?.count ?? 0))?",
                            isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } }),
                            titleVisibility: .visible, presenting: confirming) { shown in
            // Exactamente la lista que se vio, aunque lleguen más mientras tanto.
            Button("Borrar", role: .destructive) {
                do { try sync.confirmSessionDeletes(shown) }
                catch { sync.sessionNotice = error.localizedDescription }
            }
            Button("Cancelar", role: .cancel) {}
        } message: { _ in Text("Quedan 30 días en la papelera.") }
    }
}
