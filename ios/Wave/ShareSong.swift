import SwiftUI

/// Texto para compartir una canción: «Título – Artista» y enlaces de búsqueda en las plataformas habituales.
/// No se envía el audio: quien lo recibe la abre en la suya.
enum ShareSong {
    /// Lo que se busca: sin número de pista, sin etiquetas entre corchetes y sin «(Original/Extended Mix)»,
    /// que en Spotify o YouTube suelen estorbar.
    static func query(_ track: WaveTrack) -> String {
        var name = track.name
        for pattern in [#"^\s*\d{1,3}\s*[.\-_)]\s*"#, #"\[[^\]]*\]"#, #"\((original|extended|radio|club)( mix| edit)?\)"#] {
            name = name.replacingOccurrences(of: pattern, with: " ", options: [.regularExpression, .caseInsensitive])
        }
        name = name.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        let artist = track.artist.trimmingCharacters(in: .whitespaces)
        let filler = artist.isEmpty || artist == "Música local" || name.localizedCaseInsensitiveContains(artist)
        return filler ? name : artist + " " + name
    }

    static func links(_ track: WaveTrack) -> [(platform: String, url: URL)] {
        let q = query(track)
        func search(_ base: String, _ item: String) -> URL? {
            var parts = URLComponents(string: base)
            parts?.queryItems = [URLQueryItem(name: item, value: q)]
            return parts?.url
        }
        let spotify = q.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/")))
            .flatMap { URL(string: "https://open.spotify.com/search/" + $0) }
        let found: [(String, URL?)] = [
            ("Spotify", spotify),
            ("Apple Music", search("https://music.apple.com/search", "term")),
            ("YouTube", search("https://www.youtube.com/results", "search_query")),
            ("SoundCloud", search("https://soundcloud.com/search", "q")),
            ("Beatport", search("https://www.beatport.com/search", "q")),
        ]
        return found.compactMap { platform, url in url.map { (platform, $0) } }
    }

    static func text(_ track: WaveTrack) -> String {
        let artist = track.artist.trimmingCharacters(in: .whitespaces)
        let title = artist.isEmpty || artist == "Música local" ? track.name : track.name + " – " + artist
        return ([title, ""] + links(track).map { "\($0.platform): \($0.url.absoluteString)" }).joined(separator: "\n")
    }
}

/// Botón o fila de menú que abre la hoja de compartir del sistema.
struct ShareSongButton: View {
    let song: PlaybackSong
    var iconOnly = false
    var body: some View {
        ShareLink(item: ShareSong.text(song.track), subject: Text(song.track.name), preview: SharePreview(song.track.name)) {
            if iconOnly {
                Image(systemName: "square.and.arrow.up").font(.body.weight(.light)).frame(width: 44, height: 44).contentShape(Rectangle())
            } else {
                Label("Compartir", systemImage: "square.and.arrow.up")
            }
        }.accessibilityLabel("Compartir")
    }
}
