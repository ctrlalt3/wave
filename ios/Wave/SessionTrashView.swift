import SwiftUI

struct SessionTrashView: View {
    @EnvironmentObject private var sync: SyncCoordinator
    @State private var entries: [SessionTrashEntry] = []
    @State private var error: String?

    var body: some View {
        List {
            if let error { Text(error).font(.caption).foregroundStyle(WaveTheme.danger).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets) }
            if entries.isEmpty {
                Section { Text("La papelera está vacía.").foregroundStyle(WaveTheme.secondary) }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            } else {
                Section {
                    ForEach(entries) { entry in
                        HStack(spacing: 12) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(SessionIndex.name(entry.path))
                                Text((entry.path as NSString).deletingLastPathComponent).font(.caption).foregroundStyle(WaveTheme.secondary)
                                Text(entry.daysLeft() == 1 ? "Queda 1 día" : "Quedan \(entry.daysLeft()) días").font(.caption).foregroundStyle(WaveTheme.secondary)
                            }
                            Spacer(minLength: 0)
                            Button("Restaurar") { Task { await restore(entry) } }
                                .buttonStyle(.borderless)
                                .accessibilityLabel("Restaurar \(SessionIndex.name(entry.path))")
                        }
                    }
                } footer: {
                    Text("A los 30 días se borran para siempre.").font(.caption).foregroundStyle(WaveTheme.secondary)
                }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            }
        }
        .waveLibraryStyle().wavePage(title: "Papelera")
        .onAppear { reload() }
    }

    private func reload() {
        sync.sessionTrash.purge()
        entries = sync.sessionTrash.entries().sorted { $0.date > $1.date }
    }

    @MainActor private func restore(_ entry: SessionTrashEntry) async {
        error = nil
        do { try await sync.restoreFromSessionTrash(entry) }
        catch { self.error = error.localizedDescription }
        reload()
    }
}
