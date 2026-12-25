import Foundation

/// Enlaces que el servidor sabe descargar. Compartido con la extensión de compartir.
enum DownloadLink {
    static let rejection = "Solo se admiten enlaces de SoundCloud, o de una canción o playlist de Beatport o Spotify."

    private static let language = "^(/(intl-)?[a-z]{2})?"
    private static let beatport = language + "/(track/[a-z0-9-]+|playlists/share|library/playlists)/[0-9]+/?$"
    private static let spotify = language + "/(track|playlist)/[A-Za-z0-9]+/?$"

    /// El enlace listo para enviar, o nil si no se admite. Mismas reglas que el servidor (https, host y ruta).
    static func normalize(_ text: String) -> String? {
        var value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty, value.rangeOfCharacter(from: .whitespacesAndNewlines) == nil else { return nil }
        if !value.contains("://") { value = "https://" + value }
        guard let parts = URLComponents(string: value), parts.scheme?.lowercased() == "https",
              parts.user == nil, parts.password == nil, parts.port == nil || parts.port == 443,
              let host = parts.host?.lowercased() else { return nil }
        let path = parts.percentEncodedPath
        let accepted = switch host {
        case "beatport.com", "www.beatport.com": path.range(of: beatport, options: .regularExpression) != nil
        case "open.spotify.com": path.range(of: spotify, options: .regularExpression) != nil
        default: isSoundCloud(host) && path.count > 1
        }
        return accepted ? value : nil
    }

    /// Cuánto esperar al servidor: SoundCloud corta a los 10 minutos; Beatport y Spotify pueden tardar una hora.
    static func timeout(_ link: String) -> TimeInterval {
        isSoundCloud(URLComponents(string: link)?.host?.lowercased() ?? "") ? 12 * 60 : 65 * 60
    }

    private static func isSoundCloud(_ host: String) -> Bool {
        host == "soundcloud.com" || host.hasSuffix(".soundcloud.com")
    }

    /// La primera URL https del texto que se admite (la hoja de compartir de Spotify trae texto con el enlace).
    static func first(in text: String) -> String? {
        if let link = normalize(text) { return link }
        let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)
        let matches = detector?.matches(in: text, range: NSRange(text.startIndex..., in: text)) ?? []
        return matches.lazy.compactMap { $0.url }.filter { $0.scheme?.lowercased() == "https" }.compactMap { normalize($0.absoluteString) }.first
    }

    /// Identificador del trabajo que devuelve `POST /api/download`.
    static func job(_ data: Data, code: Int) throws -> String {
        struct Response: Decodable { var job_id: String?; var folder: String?; var error: String? }
        let response = try? JSONDecoder().decode(Response.self, from: data)
        if code == 200, let id = response?.job_id {
            // Un servidor sin actualizar ignora la carpeta y no devuelve `folder`: la música no llegaría ahí.
            guard response?.folder != nil else { throw Failure(message: "El servidor es antiguo y no puede guardar en una carpeta. Actualízalo.") }
            return id
        }
        throw Failure(message: response?.error ?? "El servidor no pudo iniciar la descarga (HTTP \(code)).")
    }

    struct Failure: LocalizedError { let message: String; var errorDescription: String? { message } }
}

/// Estado de un trabajo de descarga en el servidor (`GET /api/status/<id>`).
struct DownloadStatus: Decodable, Equatable {
    let status: String
    var error: String? = nil
    var newCount: Int? = nil
    var skipped: Int? = nil
    var total: Int? = nil
    var doneCount: Int? = nil
    var unmatched: [Missing]? = nil
    var partial: Bool? = nil
    /// Todas las canciones del enlace con su estado. Solo lo envían los servidores nuevos.
    var songs: [Song]? = nil
    enum CodingKeys: String, CodingKey {
        case status, error, skipped, total, unmatched, partial, songs, newCount = "new_count", doneCount = "done_count"
    }

    /// Una canción que el servidor no pudo descargar.
    struct Missing: Decodable, Equatable {
        let title: String
        var reason: String? = nil
        /// En una playlist seguida, el archivo que la precede en la lista de Spotify.
        var after: String? = nil
    }

    /// Una canción de la lista: `queued`, `loading`, `done`, `repeated` o `missing`.
    struct Song: Decodable, Equatable {
        let title: String
        var artist: String? = nil
        let state: String
        var source: String? = nil
        var reason: String? = nil
        /// Segundos. Falta si la fuente no la da.
        var duration: Double? = nil

        /// «3:25».
        var length: String? {
            guard let duration, duration > 0 else { return nil }
            let seconds = Int(duration.rounded())
            return String(format: "%d:%02d", seconds / 60, seconds % 60)
        }

        var sourceName: String? {
            switch source {
            case "beatport": "Beatport"
            case "soundcloud": "SoundCloud"
            case "youtube": "YouTube"
            default: source
            }
        }
    }

    struct SongGroup: Identifiable, Equatable {
        let id: String
        let title: String
        let songs: [Song]
    }

    /// Lo que suman las canciones que traen duración: «2 h 35 min» o «48 min».
    var totalDuration: String? {
        let minutes = Int(((songs ?? []).compactMap(\.duration).reduce(0, +) / 60).rounded())
        guard minutes > 0 else { return nil }
        let hours = minutes / 60, rest = minutes % 60
        if hours == 0 { return "\(minutes) min" }
        return rest == 0 ? "\(hours) h" : "\(hours) h \(rest) min"
    }

    /// Cabecera del desplegable: «50 canciones · 2 h 35 min · faltan 3».
    var songListTitle: String {
        let all = songs ?? []
        let missing = all.filter { $0.state == "missing" }.count
        let parts = ["\(all.count) canciones", totalDuration,
                     missing == 0 ? nil : missing == 1 ? "falta 1" : "faltan \(missing)"]
        return parts.compactMap { $0 }.joined(separator: " · ")
    }

    /// Los grupos en el orden en que se leen, sin los vacíos.
    var songGroups: [SongGroup] {
        let titles = [("loading", "Cargando"), ("queued", "Para importar"), ("missing", "No están"),
                      ("done", "Descargadas"), ("repeated", "Ya estaban")]
        return titles.compactMap { state, title in
            let group = (songs ?? []).filter { $0.state == state }
            return group.isEmpty ? nil : SongGroup(id: state, title: title, songs: group)
        }
    }

    /// La canción en curso: «Buscando: …» mientras no tiene fuente, «Cargando de Beatport: …» después.
    var nowLoading: String? {
        guard let song = songs?.first(where: { $0.state == "loading" }) else { return nil }
        let name = [song.title, song.artist].compactMap { $0 }.joined(separator: " · ")
        return song.sourceName.map { "Cargando de \($0): \(name)" } ?? "Buscando: \(name)"
    }

    var progress: String {
        guard let total, total > 1, let doneCount else { return "Descargando en el servidor…" }
        return "Descargando en el servidor: \(doneCount) de \(total)…"
    }

    /// Terminó sin añadir nada ni encontrarlo ya en la carpeta: para quien descarga es un fallo.
    var addedNothing: Bool { status == "done" && (newCount ?? 0) == 0 && (skipped ?? 0) == 0 }

    var summary: String {
        let added = newCount ?? 0, repeated = skipped ?? 0
        if added == 0 { return repeated > 0 ? "Ya estaba en esa carpeta." : "No se añadió ninguna canción." }
        let text = added == 1 ? "1 canción nueva" : "\(added) canciones nuevas"
        return repeated > 0 ? text + (repeated == 1 ? ", 1 ya estaba." : ", \(repeated) ya estaban.") : text + "."
    }
}
