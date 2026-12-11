import CryptoKit
import Foundation
import SwiftUI

struct CloudTrack: Decodable, Identifiable { let path: String; let hash: String; let size: Int64; var id: String { path } }
struct CloudManifest: Decodable { let revision: String; let tracks: [CloudTrack]; let folders: [String] }
struct CloudOperation: Decodable, Identifiable { let id: String; let expires: Double; let changed: Int }
extension WaveAPI {
    func cloudUpload(path: String, file: URL, operation: String) async throws {
        guard WaveConnectivity.connected else { throw Failure(message: WaveConnectivity.offlineMessage) }
        guard Self.safePath(path) else { throw Failure(message: "Ruta no válida.") }
        var components = URLComponents(url: url(["api", "cloud", "upload", operation]), resolvingAgainstBaseURL: false)!
        components.queryItems = [URLQueryItem(name: "path", value: path)]
        var request = authorizedRequest(components.url!)
        request.httpMethod = "PUT"; request.timeoutInterval = 300
        request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        let (data, response) = try await session.upload(for: request, fromFile: file)
        guard let response = response as? HTTPURLResponse, (200..<300).contains(response.statusCode) else { throw cloudFailure(data, status: (response as? HTTPURLResponse)?.statusCode) }
    }
    func cloudRequest<T: Decodable>(_ components: [String], body: [String: Any] = [:]) async throws -> T {
        guard WaveConnectivity.connected else { throw Failure(message: WaveConnectivity.offlineMessage) }
        var request = authorizedRequest(url(components))
        request.httpMethod = "POST"; request.timeoutInterval = 300
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await session.data(for: request)
        guard let response = response as? HTTPURLResponse, (200..<300).contains(response.statusCode) else { throw cloudFailure(data, status: (response as? HTTPURLResponse)?.statusCode) }
        return try JSONDecoder().decode(T.self, from: data)
    }
    private func cloudFailure(_ data: Data, status: Int? = nil) -> Failure {
        if status == 401 { return Self.unauthorized }
        struct Message: Decodable { let error: String }
        return Failure(message: (try? JSONDecoder().decode(Message.self, from: data).error) ?? "No se pudo completar la actualización. Vuelve a intentarlo.")
    }
    func cloudDownload(_ track: CloudTrack) async throws -> URL {
        guard WaveConnectivity.connected else { throw Failure(message: WaveConnectivity.offlineMessage) }
        guard Self.safePath(track.path), track.hash.count == 64, track.hash.allSatisfy({ $0.isHexDigit }) else { throw Failure(message: "Manifiesto no válido.") }
        var request = authorizedRequest(url(["api", "cloud", "blob", track.hash])); request.timeoutInterval = 300
        let (file, response) = try await session.download(for: request)
        guard let response = response as? HTTPURLResponse, response.statusCode == 200 else { if (response as? HTTPURLResponse)?.statusCode == 401 { throw Self.unauthorized }; throw Failure(message: "No se pudo descargar \(track.path).") }
        return file
    }
}
struct CloudLibrarySection: View {
    @AppStorage(WaveServer.key) private var server = ""
    @AppStorage("wave.connected") private var connected = false
    @AppStorage("wave.cloud.syncMode") private var syncMode = "manual"
    @AppStorage("wave.cloud.uploadSelection") private var uploadSelectionData = "[]"
    @AppStorage("wave.cloud.downloadSelection") private var downloadSelectionData = "[]"
    @AppStorage("wave.settings.expanded.nube") private var expanded = true
    @EnvironmentObject private var local: LocalLibrary
    @EnvironmentObject private var preferences: LibraryPreferences
    @State private var busy = false
    @State private var operations: [CloudOperation] = []
    @State private var notice: String?
    @State private var remoteTracks: [CloudTrack] = []
    @State private var search = ""

    private var selectedUploads: Set<String> {
        Set((try? JSONDecoder().decode([String].self, from: Data(uploadSelectionData.utf8))) ?? [])
    }
    private var selectedDownloads: Set<String> {
        Set((try? JSONDecoder().decode([String].self, from: Data(downloadSelectionData.utf8))) ?? [])
    }
    private var filteredLocalSongs: [LocalSong] {
        local.songs.filter { search.isEmpty || ($0.name + " " + $0.artist + " " + $0.folder).localizedCaseInsensitiveContains(search) }
    }
    private var filteredRemoteTracks: [CloudTrack] {
        remoteTracks.filter { search.isEmpty || $0.path.localizedCaseInsensitiveContains(search) }
    }

    var body: some View {
        WaveCollapsibleSection(title: "Nube · iOS y Mac", expanded: $expanded) {
        Text(connected
             ? "Wave puede sincronizar con el servidor mientras la conexión esté activada en Ajustes."
             : "Activa \"Conectado al servidor\" arriba para actualizar o descargar canciones. Me gusta se puede enviar aunque esté desactivada.")
            .font(.caption).foregroundStyle(WaveTheme.secondary)
        Text("Elige qué canciones locales subir y cuáles guardar en este dispositivo para escucharlas sin conexión.")
            .font(.caption).foregroundStyle(WaveTheme.secondary)
            Picker("Modo de sincronización", selection: $syncMode) {
                Text("Manual").tag("manual")
                Text("Automática").tag("automatic")
            }.pickerStyle(.segmented)
            Text(syncMode == "automatic"
                 ? "Wave sube tu selección al abrir la app y mientras está activa. Las descargas solo empiezan cuando las pides."
                 : "Wave solo sincroniza cuando pulsas el botón. Puedes seguir usando la música local sin conexión.")
                .font(.caption).foregroundStyle(WaveTheme.secondary)
            TextField("Buscar canciones", text: $search)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
            DisclosureGroup("Subir desde este iPhone · \(selectedUploads.count)") {
                if filteredLocalSongs.isEmpty {
                    Text(local.songs.isEmpty ? "Importa canciones en Mi iPhone para elegirlas aquí." : "No hay coincidencias.")
                        .font(.caption).foregroundStyle(WaveTheme.secondary)
                }
                ForEach(filteredLocalSongs) { song in
                    waveSelectionRow(title: song.name, detail: song.folder, selected: selectedUploads.contains(song.id)) {
                        toggleSelection(song.id, downloads: false)
                    }
                }
            }
            DisclosureGroup("Descargar para usar sin conexión · \(selectedDownloads.count)") {
                if filteredRemoteTracks.isEmpty {
                    Text(remoteTracks.isEmpty ? "No hay canciones en la nube. Sube canciones desde iOS o Mac." : "No hay coincidencias.")
                        .font(.caption).foregroundStyle(WaveTheme.secondary)
                }
                ForEach(filteredRemoteTracks) { track in
                    let localCopy = local.songs.first { $0.cloudServer == server && $0.cloudPath == track.path && $0.cloudHash == track.hash }
                    waveSelectionRow(title: (track.path as NSString).lastPathComponent, detail: track.path, selected: selectedDownloads.contains(track.path), trailing: localCopy == nil ? nil : "Descargada") {
                        toggleSelection(track.path, downloads: true)
                    }
                }
            }
            Button(busy ? "Descargando…" : "Añadir a mi biblioteca y descargar") {
                Task { await run { try await downloadSelectionToLibrary() } }
            }
            .disabled(busy || local.importing || !connected || selectedDownloads.isEmpty)
            Button(busy ? "Sincronizando…" : "Sincronizar ahora") { Task { await run { try await synchronizeSelection() } } }
                .disabled(busy || local.importing || !connected || (!preferences.ready) || (selectedUploads.isEmpty && selectedDownloads.isEmpty))
            Button("Actualizar lista de la nube") { Task { await loadCatalog() } }.disabled(busy || !connected)
            Button("Deshacer descarga (30 minutos)") { Task { await run { try await local.undoCloudDownload() } } }
            Button("Historial de actualizaciones") { Task { await history() } }.disabled(!connected)
            ForEach(operations) { operation in
                HStack {
                    Text("\(operation.changed) cambios · hasta \(Date(timeIntervalSince1970: operation.expires).formatted(date: .omitted, time: .shortened))").font(.caption)
                    Spacer()
                    Button("Deshacer") { Task { await run {
                        struct Result: Decodable { let ok: Bool }
                        let _: Result = try await WaveAPI(server: server).cloudRequest(["api", "cloud", "undo", operation.id])
                        await history()
                    } } }
                }
            }
            if busy { ProgressView("Actualizando canciones seleccionadas…") }
            if let notice { Text(notice).font(.caption).textSelection(.enabled) }
        }
        .disabled(busy || local.importing || server.isEmpty)
        .task(id: server) { if connected { await loadCatalog() } }
        .onChange(of: connected) { _, value in if value { Task { await loadCatalog() } } }
        .onChange(of: local.songs.map(\.id)) { _, ids in
            let valid = Set(ids)
            let cleaned = selectedUploads.intersection(valid)
            if cleaned != selectedUploads { uploadSelectionData = encode(cleaned) }
        }
    }

    private func toggleSelection(_ id: String, downloads: Bool) {
        var values = downloads ? selectedDownloads : selectedUploads
        if !values.insert(id).inserted { values.remove(id) }
        if downloads { downloadSelectionData = encode(values) } else { uploadSelectionData = encode(values) }
    }
    private func encode(_ values: Set<String>) -> String {
        let data = (try? JSONEncoder().encode(values.sorted())) ?? Data("[]".utf8)
        return String(decoding: data, as: UTF8.self)
    }
    @MainActor private func loadCatalog() async {
        do {
            let api = try WaveAPI(server: server)
            let manifest: CloudManifest = try await api.get(["api", "cloud", "manifest"])
            remoteTracks = manifest.tracks
            let allowed = Set(manifest.tracks.map(\.path))
            let cleaned = selectedDownloads.intersection(allowed)
            if cleaned != selectedDownloads { downloadSelectionData = encode(cleaned) }
            notice = nil
        } catch { notice = error.localizedDescription }
    }
    @MainActor private func synchronizeSelection() async throws {
        let uploads = selectedUploads
        let downloads = selectedDownloads
        guard !uploads.isEmpty || !downloads.isEmpty else { throw WaveAPI.Failure(message: "Selecciona canciones para sincronizar.") }
        let api = try WaveAPI(server: server)
        if !uploads.isEmpty { try await local.publishCloud(api, preferences: preferences, selectedIDs: uploads) }
        if !downloads.isEmpty { try await local.downloadCloud(api, selectedPaths: downloads) }
        await loadCatalog()
    }
    @MainActor private func downloadSelectionToLibrary() async throws {
        let paths = selectedDownloads
        guard !paths.isEmpty else { throw WaveAPI.Failure(message: "Selecciona primero las canciones que quieres añadir.") }
        let api = try WaveAPI(server: server)
        try await local.downloadCloud(api, selectedPaths: paths)
        await loadCatalog()
    }
    @MainActor private func run(_ action: () async throws -> Void) async {
        guard !busy else { return }; busy = true; defer { busy = false }
        do { try await action(); notice = "Sincronización completada." } catch { notice = error.localizedDescription }
    }
    @MainActor private func history() async {
        do { operations = try await WaveAPI(server: server).get(["api", "cloud", "history"]) } catch { notice = error.localizedDescription }
    }
}
