import SwiftUI

/// Lo que se puede mandar a Sesión desde la biblioteca.
enum SessionAddition {
    case song(PlaybackSong)
    case localFolder(String)
    case serverFolder(String, WaveAPI)

    var title: String {
        switch self {
        case .song(let song): song.track.name
        case .localFolder(let folder), .serverFolder(let folder, _): (folder as NSString).lastPathComponent
        }
    }

    /// Archivos que hay que copiar. Una carpeta conserva su nombre y subcarpetas.
    @MainActor func sources(local: LocalLibrary) async throws -> [SessionSource] {
        switch self {
        case .song(let song):
            return song.url.map { [SessionSource(url: $0, track: song.track)] } ?? []
        case .localFolder(let folder):
            let parent = (folder as NSString).deletingLastPathComponent
            return local.songs(in: folder, recursive: true).compactMap { song in
                local.playable(song).url.map {
                    SessionSource(url: $0, track: song.track, subfolder: String(song.folder.dropFirst(parent.isEmpty ? 0 : parent.count + 1)))
                }
            }
        case .serverFolder(let folder, let api):
            return try await api.tracks(folder: folder).map {
                SessionSource(url: try api.audioURL($0), track: $0, subfolder: (folder as NSString).lastPathComponent)
            }
        }
    }
}

struct SessionSource {
    let url: URL
    let name: String
    var subfolder: String?

    init(url: URL, track: WaveTrack, subfolder: String? = nil) {
        let name = (track.filename as NSString).lastPathComponent
        self.url = url
        self.name = (name as NSString).pathExtension.isEmpty ? name + "." + url.pathExtension : name
        self.subfolder = subfolder
    }
}

/// «Añadir a Sesión» al mantener pulsada una carpeta o playlist.
struct SessionAddMenu: ViewModifier {
    let addition: SessionAddition
    @State private var adding = false

    func body(content: Content) -> some View {
        content
            .contextMenu {
                Button("Añadir a Sesión", systemImage: "folder.badge.plus") { adding = true }
            }
            .sheet(isPresented: $adding) { AddToSessionView(addition: addition) }
    }
}

/// Elige la carpeta de Sesión de destino, o crea una.
struct AddToSessionView: View {
    let addition: SessionAddition
    @EnvironmentObject private var sync: SyncCoordinator
    @EnvironmentObject private var local: LocalLibrary
    @Environment(\.dismiss) private var dismiss
    @AppStorage("wave.connected") private var connected = false
    @State private var selected: String?
    @State private var naming = false
    @State private var newName = ""
    @State private var adding = false
    @State private var notice: String?

    var body: some View {
        let folders = sync.session.allFolders()
        NavigationStack {
            List {
                Section {
                    Button(selected.map { "Nueva carpeta en «\(SessionIndex.name($0))»" } ?? "Nueva carpeta",
                           systemImage: "plus.rectangle.on.folder") { newName = ""; naming = true }
                        .disabled(!connected || adding)
                    if !connected {
                        Button("Conectar para crear carpetas", systemImage: "wifi") { connected = true }
                    }
                    if adding { ProgressView("Copiando música…") }
                    if let notice { Text(notice).font(.caption).foregroundStyle(WaveTheme.danger).textSelection(.enabled) }
                }.listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
                Section {
                    if folders.isEmpty {
                        Text("Aún no hay carpetas en Sesión. Crea una.").foregroundStyle(WaveTheme.secondary)
                    }
                    ForEach(folders, id: \.self) { folder in
                        folderRow(folder)
                    }
                } header: { WaveSectionHeader(title: "¿Dónde la quieres?") }
                    .listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
            }
            .waveLibraryStyle()
            .navigationTitle("Añadir «\(addition.title)»")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() }.disabled(adding) }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Añadir") { Task { await add() } }.disabled(selected == nil || adding)
                }
            }
            .alert("Nueva carpeta", isPresented: $naming) {
                TextField("Nombre", text: $newName)
                Button("Crear") { Task { await createFolder() } }
                Button("Cancelar", role: .cancel) {}
            }
            .task(id: connected) { await sync.refreshSessionFolders() }
        }
        .interactiveDismissDisabled(adding)
    }

    private func folderRow(_ folder: String) -> some View {
        let depth = folder.split(separator: "/").count - 2
        return Button {
            selected = selected == folder ? nil : folder
        } label: {
            HStack {
                Label(SessionIndex.name(folder), systemImage: "folder")
                    .padding(.leading, CGFloat(depth) * 24)
                Spacer()
                if selected == folder { Image(systemName: "checkmark").foregroundStyle(WaveTheme.accent) }
            }
            .frame(minHeight: 44)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(adding)
        .accessibilityAddTraits(selected == folder ? .isSelected : [])
    }

    private func createFolder() async {
        notice = nil
        let parent = selected ?? SessionIndex.root
        do {
            try await sync.createSessionFolder(newName, in: parent)
            selected = parent + "/" + newName.trimmingCharacters(in: .whitespacesAndNewlines).precomposedStringWithCanonicalMapping
        } catch { notice = error.localizedDescription }
    }

    private func add() async {
        guard let selected else { return }
        adding = true
        notice = nil
        defer { adding = false }
        do {
            let sources = try await addition.sources(local: local)
            guard !sources.isEmpty else { notice = "No hay canciones que añadir."; return }
            let failures = await sync.addToSession(sources, into: selected)
            if failures.isEmpty { dismiss() } else { notice = failures.joined(separator: "\n") }
        } catch { notice = error.localizedDescription }
    }
}
