import SwiftUI

/// Estado de sync, vista previa de borrados y carpetas sin conexión (tarea 3.8).

enum SyncSummary: Equatable {
    case disconnected, neverSynced, upToDate, syncing, pending(Int), offline, authRequired, failed(String)

    static func make(status: SyncStatus, connected: Bool, pending: Int, hasSynced: Bool) -> SyncSummary {
        guard connected else { return .disconnected }
        switch status {
        case .authRequired: return .authRequired
        case .offline: return .offline
        case .failed(let message): return .failed(message)
        case .syncing: return .syncing
        case .idle:
            if pending > 0 { return .pending(pending) }
            return hasSynced ? .upToDate : .neverSynced
        }
    }

    var title: String {
        switch self {
        case .disconnected: return "Sin conectar"
        case .neverSynced: return "Pendiente de la primera sincronización"
        case .upToDate: return "Todo al día"
        case .syncing: return "Sincronizando…"
        case .pending(let count): return count == 1 ? "1 cambio por enviar" : "\(count) cambios por enviar"
        case .offline: return "Sin conexión"
        case .authRequired: return "Falta dar de alta el dispositivo"
        case .failed: return "No se pudo sincronizar"
        }
    }

    var detail: String? {
        switch self {
        case .disconnected: return "Activa «Conectado al servidor» en Conexión."
        case .pending: return "Se enviarán cuando haya conexión."
        case .offline: return "Se reintentará solo al volver la conexión."
        case .authRequired: return "Usa un código de alta en Servidor Wave."
        case .failed(let message): return message
        default: return nil
        }
    }

    var icon: String {
        switch self {
        case .disconnected, .offline: return "icloud.slash"
        case .neverSynced: return "icloud"
        case .upToDate: return "checkmark.icloud"
        case .syncing: return "arrow.triangle.2.circlepath.icloud"
        case .pending: return "icloud.and.arrow.up"
        case .authRequired, .failed: return "exclamationmark.icloud"
        }
    }

    var isProblem: Bool {
        switch self { case .authRequired, .failed: return true; default: return false }
    }

    static func lastSyncText(_ date: Date?, now: Date = Date()) -> String? {
        guard let date else { return nil }
        if now.timeIntervalSince(date) < 60 { return "Última vez: hace un momento" }
        let formatter = RelativeDateTimeFormatter()
        formatter.locale = Locale(identifier: "es")
        formatter.unitsStyle = .full
        return "Última vez: " + formatter.localizedString(for: date, relativeTo: now)
    }
}

func bytesText(_ bytes: Int64) -> String { ByteCountFormatter.string(fromByteCount: bytes, countStyle: .file) }

func songsText(_ count: Int) -> String { count == 1 ? "1 canción" : "\(count) canciones" }

struct SyncSettingsSection: View {
    @EnvironmentObject private var sync: SyncCoordinator
    @AppStorage("wave.connected") private var connected = false
    @AppStorage("wave.settings.expanded.sync") private var expanded = true
    private var summary: SyncSummary {
        .make(status: sync.status, connected: connected, pending: sync.pendingOps, hasSynced: sync.lastSync != nil)
    }
    var body: some View {
        WaveCollapsibleSection(title: "Sincronización", expanded: $expanded) {
            HStack(spacing: 12) {
                Image(systemName: summary.icon).font(.title3).foregroundStyle(summary.isProblem ? Color.red : WaveTheme.accent).frame(width: 28)
                VStack(alignment: .leading, spacing: 2) {
                    Text(summary.title).font(.body.weight(.medium))
                    if let detail = summary.detail { Text(detail).font(.caption).foregroundStyle(WaveTheme.secondary) }
                    if let last = SyncSummary.lastSyncText(sync.lastSync) { Text(last).font(.caption).foregroundStyle(WaveTheme.secondary) }
                }
            }
            .accessibilityElement(children: .combine)
            if sync.deadOps > 0 {
                Label(sync.deadOps == 1 ? "1 cambio no se pudo enviar y se descartó." : "\(sync.deadOps) cambios no se pudieron enviar y se descartaron.", systemImage: "exclamationmark.triangle")
                    .font(.caption).foregroundStyle(WaveTheme.secondary)
            }
            if sync.downloading > 0 {
                Label(sync.downloading == 1 ? "Descargando 1 canción" : "Descargando \(sync.downloading) canciones", systemImage: "arrow.down.circle")
                    .font(.subheadline)
            }
            Button("Sincronizar ahora") { Task { await sync.run(.foreground) } }
                .disabled(!connected || sync.status == .syncing)
            NavigationLink {
                DeletionPreviewView()
            } label: {
                HStack {
                    Text("Borrados pendientes")
                    Spacer()
                    if !sync.pendingDeletes.isEmpty { Text("\(sync.pendingDeletes.count)").foregroundStyle(WaveTheme.secondary).monospacedDigit() }
                }
            }
            NavigationLink("Carpetas sin conexión") { OfflineFoldersView() }
        }
        .listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
        .task {
            while !Task.isCancelled {
                await sync.refreshCounts()
                do { try await Task.sleep(for: .seconds(2)) } catch { return }
            }
        }
    }
}

struct DeletionPreviewView: View {
    @EnvironmentObject private var sync: SyncCoordinator
    @EnvironmentObject private var local: LocalLibrary
    @State private var plan: DeletionPlan?
    @State private var confirming = false
    @State private var done: String?
    @State private var working = false
    var body: some View {
        List {
            if let plan {
                if plan.isEmpty {
                    Section { Text(done ?? "No hay nada que borrar.").foregroundStyle(WaveTheme.secondary) }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
                } else {
                    Section {
                        Text("Se borraron en el servidor. Aquí se borrarían \(songsText(plan.items.count)) y se liberarían \(bytesText(plan.bytes)).")
                        Button("Borrar de este iPhone", role: .destructive) { confirming = true }.foregroundStyle(.red).disabled(working)
                    } footer: {
                        Text("No se borra nada hasta que confirmes.").font(.caption).foregroundStyle(WaveTheme.secondary)
                    }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
                    Section(header: Text("Se borrarán").listRowInsets(WaveTheme.flushInsets)) {
                        ForEach(plan.items.prefix(100)) { item in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.name).lineLimit(1)
                                Text(item.folder.isEmpty ? bytesText(item.bytes) : "\(item.folder) · \(bytesText(item.bytes))").font(.caption).foregroundStyle(WaveTheme.secondary)
                            }
                        }
                        if plan.items.count > 100 { Text("y \(plan.items.count - 100) más").font(.caption).foregroundStyle(WaveTheme.secondary) }
                    }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
                }
                if !plan.keptModified.isEmpty {
                    Section {
                        Text(plan.keptModified.count == 1 ? "1 canción se conserva porque la cambiaste aquí." : "\(plan.keptModified.count) canciones se conservan porque las cambiaste aquí.")
                            .font(.subheadline).foregroundStyle(WaveTheme.secondary)
                    }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
                }
            } else {
                Section { ProgressView() }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            }
        }
        .waveLibraryStyle().wavePage(title: "Borrados pendientes")
        .task(id: sync.pendingDeletes) { await refresh() }
        .confirmationDialog(confirmTitle, isPresented: $confirming, titleVisibility: .visible) {
            Button("Borrar", role: .destructive) { Task { await execute() } }
            Button("Cancelar", role: .cancel) {}
        } message: { Text("No se puede deshacer en este iPhone. Las copias que cambiaste aquí se conservan.") }
    }
    private var confirmTitle: String {
        guard let plan else { return "" }
        return "¿Borrar \(songsText(plan.items.count)) (\(bytesText(plan.bytes)))?"
    }
    @MainActor private func refresh() async {
        guard !working else { return }
        let next = await local.previewDeletions(sync.pendingDeletes)
        // Los borrados sin copia local ni cambios propios no tienen nada que mostrar: se olvidan.
        if next.isEmpty && next.keptModified.isEmpty { sync.resolveDeletes(next.shas) }
        plan = next
    }
    /// Ejecuta exactamente el plan mostrado y solo retira de la lista esos borrados.
    @MainActor private func execute() async {
        guard let shown = plan, !working else { return }
        working = true; defer { working = false }
        let report = await local.applyDeletions(shown)
        sync.resolveDeletes(shown.shas)
        done = report.deleted.isEmpty ? nil : "Listo: \(songsText(report.deleted.count)) borradas de este iPhone."
        plan = await local.previewDeletions([])
    }
}

struct OfflineFoldersView: View {
    @EnvironmentObject private var sync: SyncCoordinator
    @EnvironmentObject private var local: LocalLibrary
    @State private var asking: SyncCoordinator.FolderInfo?
    private var present: Set<String> {
        Set(local.songs.flatMap { [$0.syncedHash, $0.cloudHash, $0.contentHash].compactMap { $0 } })
    }
    private func preview(_ folder: SyncCoordinator.FolderInfo) -> SpacePreview {
        StoragePlanner.preview(items: folder.items, present: present, free: StoragePlanner.freeSpace(at: local.root))
    }
    var body: some View {
        let folders = sync.folders
        List {
            Section {
                Text("Por defecto una carpeta se descarga al reproducirla. Sin conexión la deja guardada en este iPhone.")
                    .font(.subheadline).foregroundStyle(WaveTheme.secondary)
            }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            if folders.isEmpty {
                Section { Text("Aún no hay carpetas del servidor. Conéctate y sincroniza.").foregroundStyle(WaveTheme.secondary) }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            } else {
                Section {
                    ForEach(folders) { folder in
                        Toggle(isOn: Binding(
                            get: { sync.mode(folder.name) == .offline },
                            set: { on in
                                if on { asking = folder } else { sync.setMode(.onDemand, for: folder.name, present: present) }
                            })) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(folder.name).lineLimit(1)
                                Text("\(songsText(folder.items.count)) · \(bytesText(folder.bytes))").font(.caption).foregroundStyle(WaveTheme.secondary)
                            }
                        }
                    }
                } footer: {
                    Text("Si la desactivas, lo ya descargado no se borra.").font(.caption).foregroundStyle(WaveTheme.secondary)
                }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            }
        }
        .waveLibraryStyle().wavePage(title: "Carpetas sin conexión")
        .confirmationDialog(asking.map { "Guardar «\($0.name)» en este iPhone" } ?? "", isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), titleVisibility: .visible, presenting: asking) { folder in
            if preview(folder).fits {
                Button("Descargar") { sync.setMode(.offline, for: folder.name, present: present) }
            }
            Button("Cancelar", role: .cancel) {}
        } message: { folder in
            let space = preview(folder)
            if space.fits { Text("Hace falta \(bytesText(space.needed)). Hay \(bytesText(space.free)) libres.") }
            else { Text("No cabe: hace falta \(bytesText(space.needed)) y hay \(bytesText(space.free)) libres. Libera \(bytesText(space.shortfall)) para guardarla.") }
        }
    }
}
