import SwiftUI

struct DownloadsView: View {
    @EnvironmentObject private var sync: SyncCoordinator
    @AppStorage("wave.connected") private var connected = false
    @AppStorage(WaveServer.key) private var server = ""
    @AppStorage("wave.downloads.folder") private var folder = DownloadDestination.fallback
    @StateObject private var queue = DownloadQueue()
    @StateObject private var linked = LinkedPlaylists()
    @State private var link = ""

    private var url: String? { DownloadLink.normalize(link) }
    private var rejected: Bool { url == nil && !link.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    private var ready: Bool { connected && !server.isEmpty }

    var body: some View {
        let options = DownloadDestination.options(folders: sync.folders.map(\.name), sessionPaths: Array(sync.session.files.keys))
        // La carpeta recordada puede haber desaparecido del servidor.
        let destination = (options.library + options.session).contains(folder) ? folder : DownloadDestination.fallback
        List {
            if !ready {
                Section {
                    Text(server.isEmpty ? "Falta el servidor. Añádelo en Ajustes para poder descargar." : "Sin conexión con el servidor. Conéctate para descargar.")
                        .font(.subheadline).foregroundStyle(WaveTheme.secondary)
                    if !server.isEmpty { Button("Conectar") { connected = true } }
                }.listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
            } else if sync.status == .offline {
                Text("No hay red. La descarga necesita llegar al servidor.")
                    .font(.subheadline).foregroundStyle(WaveTheme.danger).listRowBackground(Color.clear).listRowInsets(WaveTheme.flushInsets)
            }
            Section {
                HStack {
                    TextField("SoundCloud, Beatport o Spotify", text: $link)
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                        .submitLabel(.done)
                    if link.isEmpty {
                        PasteButton(payloadType: String.self) { values in
                            Task { @MainActor in link = values.first ?? "" }
                        }.labelStyle(.iconOnly)
                    } else {
                        Button { link = "" } label: { Image(systemName: "xmark.circle.fill") }
                            .buttonStyle(.plain).foregroundStyle(WaveTheme.secondary).accessibilityLabel("Borrar enlace")
                    }
                }
                if rejected { Text(DownloadLink.rejection).font(.caption).foregroundStyle(WaveTheme.danger) }
                Picker("Guardar en", selection: Binding(get: { destination }, set: { folder = $0 })) {
                    Section(header: Text("Biblioteca").listRowInsets(WaveTheme.flushInsets)) {
                        ForEach(options.library, id: \.self) { Text($0).tag($0) }
                    }
                    if !options.session.isEmpty {
                        Section(header: Text("Sesión").listRowInsets(WaveTheme.flushInsets)) {
                            ForEach(options.session, id: \.self) { Text(DownloadDestination.label($0)).tag($0) }
                        }
                    }
                }.pickerStyle(.navigationLink)
                Button {
                    guard let url else { return }
                    queue.add(url: url, folder: destination, sync: sync)
                    link = ""
                } label: { Label("Descargar", systemImage: "arrow.down.circle") }
                    .disabled(url == nil || !ready)
            } header: { WaveSectionHeader(title: "Nueva descarga") }
                .listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            if !queue.items.isEmpty {
                Section {
                    ForEach(queue.items) { item in row(item) }
                } header: { WaveSectionHeader(title: "Descargas") }
                    .listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            }
            if ready { linkedSection }
        }
        // Se vuelve a leer al terminar una descarga: puede haber ligado una playlist nueva.
        .task(id: "\(ready) \(server) \(finished)") { if ready { await linked.load(sync: sync) } }
        .refreshable { if ready { await linked.load(sync: sync) } }
        .waveLibraryStyle()
        .wavePage(title: "Descargas", root: true)
    }

    private var finished: Int {
        queue.items.filter { if case .done = $0.state { true } else { false } }.count
    }

    private var linkedSection: some View {
        Section {
            if let error = linked.loadError {
                Text(error).font(.caption).foregroundStyle(WaveTheme.danger)
                Button("Reintentar") { Task { await linked.load(sync: sync) } }
            } else if !linked.loaded {
                progress("Cargando playlists…")
            } else if linked.items.isEmpty {
                Text("Todavía no sigues ninguna playlist. Pega arriba el enlace de una de Spotify o SoundCloud y guárdala en «Descargas».")
                    .font(.subheadline).foregroundStyle(WaveTheme.secondary)
            }
            ForEach(linked.items) { playlist in linkedRow(playlist) }
        } header: { WaveSectionHeader(title: "Playlists ligadas") }
            .listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
    }

    private func linkedRow(_ playlist: LinkedPlaylist) -> some View {
        let updating = linked.updating.contains(playlist.folder)
        return VStack(alignment: .leading, spacing: 4) {
            Text(playlist.folder).font(.subheadline).lineLimit(2)
            if updating {
                progress("Actualizando…")
            } else {
                Text(SyncSummary.lastSyncText(playlist.lastSync.map { Date(timeIntervalSince1970: $0) }) ?? "Aún sin actualizar")
                    .font(.caption).foregroundStyle(WaveTheme.secondary)
                if let error = linked.failures[playlist.folder] ?? playlist.lastError {
                    Text(error).font(.caption).foregroundStyle(WaveTheme.danger).textSelection(.enabled)
                }
            }
            if playlist.partial == true {
                Text("Puede que la lista esté incompleta.").font(.caption).foregroundStyle(WaveTheme.secondary)
            }
            missing(playlist.unmatched)
            Button("Actualizar ahora") { linked.refresh(playlist, sync: sync) }
                .buttonStyle(.bordered).disabled(updating)
                .accessibilityLabel("Actualizar ahora \(playlist.folder)")
        }.padding(.vertical, 4)
    }

    private func row(_ item: DownloadQueue.Item) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(item.url.replacingOccurrences(of: "https://", with: "")).font(.subheadline).lineLimit(2)
            Text(DownloadDestination.label(item.folder)).font(.caption).foregroundStyle(WaveTheme.secondary)
            switch item.state {
            case .sending: progress("Enviando al servidor…")
            case .queued: progress("En cola…")
            case .downloading: progress(item.status?.progress ?? "Descargando en el servidor…")
            case .unreachable: progress("Sin conexión con el servidor. Se volverá a consultar.")
            case .done(let summary):
                Label(summary, systemImage: "checkmark.circle.fill").font(.caption)
            case .failed(let message):
                Text(message).font(.caption).foregroundStyle(WaveTheme.danger).textSelection(.enabled)
                Button("Reintentar") { queue.retry(item, sync: sync) }
                    .buttonStyle(.bordered).disabled(!ready)
            }
            if item.status?.partial == true {
                Text("Puede que la lista esté incompleta.").font(.caption).foregroundStyle(WaveTheme.secondary)
            }
            if case .done = item.state { missing(item.status?.unmatched) }
            if case .failed = item.state { missing(item.status?.unmatched) }
        }.padding(.vertical, 4)
    }

    @ViewBuilder
    private func missing(_ songs: [DownloadStatus.Missing]?) -> some View {
        if let songs, !songs.isEmpty {
            DisclosureGroup(songs.count == 1 ? "Falta 1 canción" : "Faltan \(songs.count) canciones") {
                ForEach(Array(songs.enumerated()), id: \.offset) { _, song in
                    VStack(alignment: .leading) {
                        Text(song.title)
                        if let reason = song.reason { Text(reason).foregroundStyle(WaveTheme.secondary) }
                    }.frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
                }
            }.font(.caption)
        }
    }

    private func progress(_ text: String) -> some View {
        HStack(spacing: 8) {
            ProgressView()
            Text(text).font(.caption).foregroundStyle(WaveTheme.secondary)
        }.accessibilityElement(children: .combine)
    }
}
