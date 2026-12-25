import SwiftUI
import UniformTypeIdentifiers

/// Extensión de compartir: manda al servidor el enlace de SoundCloud, Beatport o Spotify para que lo descargue.
final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        let model = ShareModel { [weak self] in self?.extensionContext?.completeRequest(returningItems: nil) }
        let host = UIHostingController(rootView: ShareView(model: model))
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
        let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        Task { await model.load(providers) }
    }

    /// Al cerrar la hoja, Wave recoge lo que quede pendiente. Antes no: mientras está abierta, el resultado se ve aquí.
    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        ShareInbox.announce()
    }
}

@MainActor
final class ShareModel: ObservableObject {
    enum State: Equatable { case loading, unsupported, noServer, ready, sending, failed(String), following(String), saved(String)

        /// Aún se puede cambiar la carpeta y enviar.
        var editable: Bool { switch self { case .ready, .failed: true; default: false } }
    }

    @Published var state = State.loading
    @Published var folder = "Descargas"
    @Published private(set) var destinations = ShareInbox.destinations() ?? ShareDestinations(library: ["Descargas"], session: [], last: "Descargas")
    private(set) var link = ""
    /// La carpeta recordada aún no está en la lista: puede llegar con las del servidor.
    private var waitsForLast = false
    let close: () -> Void

    init(close: @escaping () -> Void) {
        self.close = close
        if contains(destinations.last) { folder = destinations.last } else { waitsForLast = true }
    }

    private func contains(_ path: String) -> Bool { (destinations.library + destinations.session.map(\.path)).contains(path) }

    func load(_ providers: [NSItemProvider]) async {
        for provider in providers {
            for type in [UTType.url, .plainText] where provider.hasItemConformingToTypeIdentifier(type.identifier) {
                let item = try? await provider.loadItem(forTypeIdentifier: type.identifier)
                let text = (item as? URL)?.absoluteString ?? (item as? String) ?? (item as? Data).flatMap { String(data: $0, encoding: .utf8) } ?? ""
                if let found = DownloadLink.first(in: text) { link = found; break }
            }
            if !link.isEmpty { break }
        }
        let server = ShareServer.request([]) != nil
        state = link.isEmpty ? .unsupported : (server ? .ready : .noServer)
        if state == .ready { await loadFolders() }
    }

    /// Las carpetas del servidor, por si la app aún no las publicó. Sin red se queda lo publicado.
    private func loadFolders() async {
        struct Folder: Decodable { let name: String }
        struct Session: Decodable { let folders: [String] }
        async let library = get([Folder].self, "folders")
        async let session = get(Session.self, "session")
        let (folders, sessions) = await (library, session)
        guard folders != nil || sessions != nil else { return }
        destinations = destinations.merged(folders: folders?.map(\.name) ?? [], sessionFolders: sessions?.folders ?? [])
        if waitsForLast, folder == "Descargas", contains(destinations.last) { folder = destinations.last }
    }

    private func get<T: Decodable>(_ type: T.Type, _ path: String) async -> T? {
        guard let request = ShareServer.request([path], timeout: 10),
              let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return try? JSONDecoder().decode(type, from: data)
    }

    func send() async {
        guard var request = ShareServer.request(["download"]) else { state = .noServer; return }
        state = .sending
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        do {
            request.httpBody = try JSONSerialization.data(withJSONObject: ["url": link, "folder": folder])
            let (data, response) = try await URLSession.shared.data(for: request)
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            if code == 401 { throw DownloadLink.Failure(message: ShareServer.unauthorized) }
            let job = try DownloadLink.job(data, code: code)
            // El servidor ya está descargando: si no se guarda el aviso, solo se pierde el progreso en la app.
            try? ShareInbox.add(SharedJob(job: job, url: link, folder: folder, date: Date()))
            var published = destinations
            published.last = folder
            ShareInbox.publish(published)
            state = .following("En cola en el servidor…")
            await follow(job)
        } catch let error as URLError {
            // El servidor en el mensaje ayuda a ver si la dirección compartida es la buena.
            let host = WaveWidgetBrowserStorage.serverURL()?.host ?? "sin servidor"
            state = .failed(error.code == .notConnectedToInternet ? "No hay conexión a internet." : "No se pudo conectar con \(host).")
        } catch {
            state = .failed(error.localizedDescription)
        }
    }

    /// Consulta el estado cada 2 segundos hasta que termine o se cierre la hoja. Un corte de red no da la descarga por perdida.
    private func follow(_ job: String) async {
        let deadline = Date().addingTimeInterval(DownloadLink.timeout(link))
        while Date() < deadline {
            do { try await Task.sleep(for: .seconds(2)) } catch { return }
            let status: DownloadStatus?
            do { status = try await DownloadStatus.fetch(job) }
            catch is URLError { continue }
            catch { return finish(job, .failed(error.localizedDescription)) }
            guard let status else { return finish(job, .failed("El servidor ya no tiene esta descarga.")) }
            switch status.status {
            case "done" where status.addedNothing:
                return finish(job, .failed(status.unmatched?.first?.reason ?? "No se pudo descargar."))
            case "done": return finish(job, .saved(status.summary))
            case "error": return finish(job, .failed(status.error ?? "El servidor no pudo completar la descarga."))
            default:
                let progress = [status.progress, status.nowLoading].compactMap { $0 }.joined(separator: "\n")
                state = .following(status.status == "queued" ? "En cola en el servidor…" : progress)
            }
        }
        finish(job, .failed("La descarga no ha terminado a tiempo."))
    }

    /// El resultado ya se ve aquí: la app no tiene que avisar de este trabajo.
    private func finish(_ job: String, _ result: State) {
        ShareInbox.remove(job: job)
        state = result
    }
}

struct ShareView: View {
    @ObservedObject var model: ShareModel

    var body: some View {
        NavigationStack {
            Form {
                switch model.state {
                case .loading:
                    ProgressView()
                case .unsupported:
                    Text(DownloadLink.rejection).foregroundStyle(.secondary)
                case .noServer:
                    Text("No encuentro tu servidor. Abre Wave una vez; si sigue saliendo, revisa en Ajustes que la dirección empiece por https.").foregroundStyle(.secondary)
                case .ready, .sending, .failed, .following, .saved:
                    Section {
                        Text(model.link.replacingOccurrences(of: "https://", with: "")).lineLimit(1).truncationMode(.middle)
                        Picker("Guardar en", selection: $model.folder) {
                            Section("Biblioteca") {
                                ForEach(model.destinations.library, id: \.self) { Text($0).tag($0) }
                            }
                            if !model.destinations.session.isEmpty {
                                Section("Sesión") {
                                    ForEach(model.destinations.session, id: \.path) { Text($0.label).tag($0.path) }
                                }
                            }
                        }.disabled(!model.state.editable)
                    }
                    Section { footer }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Color.black)
            .navigationTitle("Guardar en Wave")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(model.state.editable || [.loading, .sending].contains(model.state) ? "Cancelar" : "Cerrar") { model.close() }
                }
            }
        }
        .preferredColorScheme(.dark)
    }

    @ViewBuilder private var footer: some View {
        switch model.state {
        case .sending:
            HStack(spacing: 8) { ProgressView(); Text("Enviando al servidor…").foregroundStyle(.secondary) }
        case .following(let progress):
            HStack(spacing: 8) { ProgressView(); Text(progress).foregroundStyle(.secondary) }
            Text("Puedes cerrar: Wave te avisará cuando termine.").font(.footnote).foregroundStyle(.secondary)
        case .saved(let summary):
            Label("Guardada en \(ShareDestinations.label(model.folder))", systemImage: "checkmark.circle.fill")
            Text(summary).foregroundStyle(.secondary)
        case .failed(let message):
            Text(message).foregroundStyle(.red)
            Button("Reintentar") { Task { await model.send() } }
        default:
            Button { Task { await model.send() } } label: { Label("Descargar en el servidor", systemImage: "arrow.down.circle") }
        }
    }
}
