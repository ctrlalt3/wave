import SwiftUI

/// Lo que ha llegado a la sesión y lo que se ha ido, según el servidor.
struct SessionHistoryView: View {
    private static let page = 100
    @EnvironmentObject private var sync: SyncCoordinator
    @State private var events: [SessionEvent] = []
    @State private var hasMore = false
    @State private var busy = false
    @State private var notice: String?

    var body: some View {
        List {
            if let notice { Text(notice).font(.caption).textSelection(.enabled).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets) }
            if events.isEmpty && !busy && notice == nil {
                WaveMessage(title: "Sin cambios todavía.", detail: "Aquí verás las canciones que llegan y las que se van.").listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
            }
            ForEach(events) { event in
                HStack(spacing: 12) {
                    Image(systemName: event.removed ? "minus.circle" : "plus.circle")
                        .foregroundStyle(event.removed ? WaveTheme.danger : WaveTheme.secondary)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(SessionIndex.name(event.path)).lineLimit(2)
                        Text("\(event.removed ? "Se quitó" : "Llegó") · \(Date(timeIntervalSince1970: event.ts).formatted(date: .abbreviated, time: .shortened))")
                            .font(.caption).foregroundStyle(WaveTheme.secondary)
                        Text([(event.path as NSString).deletingLastPathComponent, event.device ?? ""].filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.caption).foregroundStyle(WaveTheme.secondary).lineLimit(1)
                    }
                    Spacer(minLength: 0)
                    if event.removed {
                        Button("Restaurar") { Task { await restore(event) } }.buttonStyle(.bordered).disabled(busy)
                    }
                }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            }
            if busy { ProgressView().listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets) }
            if hasMore { Button("Ver anteriores") { Task { await load(before: events.last?.id) } }.disabled(busy) }
        }
        .waveLibraryStyle()
        .wavePage(title: "Historial")
        .task { await load(before: nil) }
        .refreshable { await load(before: nil) }
    }

    private func load(before: Int?) async {
        guard let api = sync.api else { notice = "Conéctate para ver el historial."; return }
        busy = true
        defer { busy = false }
        do {
            let found = try await api.sessionHistory(before: before, limit: Self.page)
            events = before == nil ? found : events + found
            hasMore = found.count == Self.page
            notice = nil
        } catch { notice = error.localizedDescription }
    }

    private func restore(_ event: SessionEvent) async {
        guard let api = sync.api else { notice = "Conéctate para restaurar."; return }
        busy = true
        do {
            let path = try await api.restoreSessionEvent(event.id)
            await sync.run(.change)
            await load(before: nil)
            notice = "Restaurada: \(SessionIndex.name(path))"
        } catch { notice = error.localizedDescription }
        busy = false
    }
}
