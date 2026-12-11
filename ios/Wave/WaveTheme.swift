import SwiftUI
import MediaPlayer
import AVFoundation
import UIKit
import ImageIO

enum WaveAppearance: String, CaseIterable {
    case system = "Sistema", light = "Claro", dark = "Oscuro"
    var scheme: ColorScheme? {
        switch self { case .system: return nil; case .light: return .light; case .dark: return .dark }
    }
}
// MARK: - Tokens de diseño (ver DESIGN.md)
// Todo el color y la tipografía propios salen de aquí. Contraste comprobado
// a 4.5:1 o más en claro y oscuro.

private func waveColor(_ light: UInt32, _ dark: UInt32) -> Color {
    Color(uiColor: UIColor { traits in
        let hex = traits.userInterfaceStyle == .dark ? dark : light
        return UIColor(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
                       blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    })
}

enum WaveAccent: String, CaseIterable {
    case wave = "Wave", system = "Sistema", green = "Verde", pink = "Rosa", orange = "Naranja", purple = "Morado"
    static let key = "wave.accent"
    var color: Color {
        switch self {
        case .wave: return waveColor(0x9E3000, 0xFF6B3D)
        case .system: return waveColor(0x0055B0, 0x4DA2FF)
        case .green: return waveColor(0x125C2B, 0x3DD267)
        case .pink: return waveColor(0xA31252, 0xFF74A0)
        case .orange: return waveColor(0x7E4500, 0xFFA726)
        case .purple: return waveColor(0x6529AD, 0xC395FF)
        }
    }
}

enum WaveTheme {
    // Hormigón en claro, hierro en oscuro. Neutros sin tinte azul.
    static let background = waveColor(0xE9E9E5, 0x131312)
    static let panel = waveColor(0xF7F7F4, 0x20201E)
    static let sidebar = background
    static let surface = background
    static let ink = waveColor(0x161614, 0xF1EFEA)
    static let secondary = waveColor(0x52524C, 0xA9A69D)
    static let danger = waveColor(0xA8001C, 0xFF8078)
    static let accent = Color.accentColor
    /// Texto o icono encima de un relleno del color de acento.
    static let onAccent = waveColor(0xFFFFFF, 0x131312)
    static let selected = Color.accentColor.opacity(0.12)
    static let border = Color(uiColor: .separator)

    static let radius: CGFloat = 8
    /// Margen lateral de toda la UI: el mismo que el título grande de la barra de navegación.
    /// 20 pt en pantallas anchas (iPad, Plus/Max, >= 414 pt) y 16 pt en el resto: lo que el sistema da al título grande.
    static var pageMargin: CGFloat {
        UIDevice.current.userInterfaceIdiom == .pad || UIScreen.main.bounds.width >= 414 ? 20 : 16
    }
    /// Filas con fondo de tarjeta: el borde cae en el margen y el contenido queda 12 pt dentro.
    static let cardInsets = EdgeInsets(top: 2, leading: 12, bottom: 2, trailing: 12)
    /// Filas sin fondo, textos y encabezados: el borde cae justo en el margen de página.
    static let flushInsets = EdgeInsets()

    // SF condensada para títulos; el resto, estilos de texto del sistema.
    static let titleFont = Font.title2.width(.condensed).weight(.heavy)
    static let headingFont = Font.headline.width(.condensed).weight(.bold)
    static let rowFont = Font.body.width(.condensed).weight(.semibold)

    @MainActor static func applyNavigationTypography() {
        func font(_ style: UIFont.TextStyle, _ size: CGFloat, _ weight: UIFont.Weight) -> UIFont {
            UIFontMetrics(forTextStyle: style).scaledFont(for: .systemFont(ofSize: size, weight: weight, width: .condensed))
        }
        UINavigationBar.appearance().largeTitleTextAttributes = [.font: font(.largeTitle, 38, .heavy)]
        UINavigationBar.appearance().titleTextAttributes = [.font: font(.headline, 18, .bold)]
    }

    static func time(_ seconds: Double) -> String {
        guard seconds.isFinite, seconds >= 0, seconds < Double(Int.max) else { return "0:00" }
        let value = Int(seconds)
        return "\(value / 60):" + String(format: "%02d", value % 60)
    }
}

@MainActor
final class ArtworkCache {
    static let shared = ArtworkCache()
    /// Miniatura para filas de lista; a 1024 px solo cabían unas 8 en la caché y el scroll las decodificaba otra vez.
    static let rowPixels = 192
    private let images = NSCache<NSString, UIImage>()
    private var pending: [String: Task<UIImage?, Never>] = [:]
    /// Archivos locales sin carátula: no se vuelven a leer en cada aparición.
    private var withoutArtwork = Set<URL>()
    private func cacheKey(_ url: URL, _ pixels: Int) -> String { "\(pixels) \(url.absoluteString)" }
    private init() { images.totalCostLimit = 32 * 1024 * 1024 }
    nonisolated private static func thumbnail(_ data: Data, _ pixels: Int) -> UIImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: pixels,
                kCGImageSourceShouldCacheImmediately: true
              ] as CFDictionary) else { return nil }
        return UIImage(cgImage: image)
    }
    // AVFoundation does not expose the FLAC PICTURE block (type 6), so read it from the header.
    nonisolated private static func flacPicture(_ url: URL) -> Data? {
        guard url.isFileURL, url.pathExtension.lowercased() == "flac",
              let file = try? FileHandle(forReadingFrom: url) else { return nil }
        defer { try? file.close() }
        func read(_ count: Int) -> Data? {
            guard let data = try? file.read(upToCount: count), data.count == count else { return nil }
            return data
        }
        func number(_ data: Data) -> Int { data.reduce(0) { $0 << 8 | Int($1) } }
        guard read(4) == Data("fLaC".utf8) else { return nil }
        while let header = read(4) {
            let length = number(header.dropFirst())
            if header[header.startIndex] & 0x7f == 6 {
                guard let block = read(length) else { return nil }
                var offset = 0
                func take(_ count: Int) -> Data? {
                    guard count <= block.count - offset else { return nil }
                    defer { offset += count }
                    return block.subdata(in: offset..<offset + count)
                }
                // type, MIME, description, 4 dimension fields, image
                guard take(4) != nil,
                      let mime = take(4), take(number(mime)) != nil,
                      let description = take(4), take(number(description)) != nil,
                      take(16) != nil, let size = take(4) else { return nil }
                return take(number(size))
            }
            guard header[header.startIndex] & 0x80 == 0,
                  let position = try? file.offset(), (try? file.seek(toOffset: position + UInt64(length))) != nil else { return nil }
        }
        return nil
    }
    func cached(_ url: URL?, pixels: Int = 1024) -> UIImage? { url.flatMap { images.object(forKey: cacheKey($0, pixels) as NSString) } }
    func image(remote: URL?, audio: URL?, pixels: Int = 1024) async -> UIImage? {
        guard let url = remote ?? audio, !withoutArtwork.contains(url) else { return nil }
        if let value = cached(url, pixels: pixels) { return value }
        let key = cacheKey(url, pixels)
        if let task = pending[key] { return await task.value }
        let task = Task.detached(priority: .utility) { () -> UIImage? in
            if let remote, let (data, response) = try? await URLSession.shared.data(for: WaveAPI.configured(for: remote)?.authorizedRequest(remote) ?? URLRequest(url: remote)),
               let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode), let image = Self.thumbnail(data, pixels) { return image }
            if let audio, let metadata = try? await (WaveAPI.configured(for: audio)?.asset(audio) ?? AVURLAsset(url: audio)).load(.commonMetadata) {
                for item in metadata where item.commonKey == .commonKeyArtwork {
                    if let data = try? await item.load(.dataValue), let image = Self.thumbnail(data, pixels) { return image }
                }
            }
            if let audio, let data = Self.flacPicture(audio) { return Self.thumbnail(data, pixels) }
            return nil
        }
        pending[key] = task
        let value = await task.value
        pending[key] = nil
        if let value { images.setObject(value, forKey: key as NSString, cost: value.cgImage.map { $0.bytesPerRow * $0.height } ?? Int(value.size.width * value.size.height * 4)) }
        else if remote == nil && url.isFileURL && FileManager.default.fileExists(atPath: url.path) { withoutArtwork.insert(url) }
        return value
    }
}

struct WaveArtwork: View {
    var size: CGFloat = 40
    var artwork: MPMediaItemArtwork? = nil
    var remoteURL: URL? = nil
    var audioURL: URL? = nil
    var fillsSpace = false
    /// Nombre de carpeta: sin carátula, se muestran sus dos primeras letras.
    var monogram: String? = nil
    @State private var loadedImage: UIImage?
    @State private var mediaImage: UIImage?
    @State private var loadedMediaKey: ObjectIdentifier?
    private var mediaKey: ObjectIdentifier? { artwork.map(ObjectIdentifier.init) }
    private var requestKey: String { key?.absoluteString ?? mediaKey.map { String(describing: $0) } ?? "empty" }
    @State private var loadedKey: URL?
    private var key: URL? { remoteURL ?? audioURL }
    private var pixels: Int { !fillsSpace && size <= 64 ? ArtworkCache.rowPixels : 1024 }
    private var image: UIImage? {
        (loadedMediaKey == mediaKey ? mediaImage : nil) ??
        (loadedKey == key ? loadedImage : nil) ?? ArtworkCache.shared.cached(key, pixels: pixels)
    }
    var body: some View {
        Group {
            if let image { Image(uiImage: image).resizable().scaledToFill() }
            else if let letters = monogram.map({ String($0.filter { $0.isLetter || $0.isNumber }.prefix(2)).uppercased() }), !letters.isEmpty {
                ZStack {
                    WaveTheme.ink
                    Text(verbatim: letters).font(.system(size: size * 0.46, weight: .black).width(.condensed)).foregroundStyle(WaveTheme.background)
                }
            } else {
                ZStack {
                    WaveTheme.selected
                    Image(systemName: "music.note").font(.system(size: fillsSpace ? 80 : size * 0.4)).foregroundStyle(WaveTheme.accent)
                }
            }
        }
        .frame(width: fillsSpace ? nil : size, height: fillsSpace ? nil : size)
        .frame(maxWidth: fillsSpace ? .infinity : nil, maxHeight: fillsSpace ? .infinity : nil)
        .clipped().clipShape(RoundedRectangle(cornerRadius: fillsSpace ? 0 : min(WaveTheme.radius, size * 0.1)))
        .accessibilityHidden(true)
        .task(id: requestKey) {
            let requestedKey = key
            let requestedMediaKey = mediaKey
            if let artwork {
                mediaImage = artwork.image(at: CGSize(width: 600, height: 600))
                loadedMediaKey = requestedMediaKey
                return
            }
            let value = await ArtworkCache.shared.image(remote: remoteURL, audio: audioURL, pixels: pixels)
            guard !Task.isCancelled, requestedKey == key else { return }
            loadedImage = value; loadedKey = requestedKey
        }
    }
}

struct WaveMessage: View {
    let title: String
    let detail: String
    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: "music.note.list").font(.system(size: 32)).foregroundStyle(WaveTheme.accent)
            Text(title).font(WaveTheme.titleFont).multilineTextAlignment(.center)
            Text(detail).font(.subheadline).foregroundStyle(WaveTheme.secondary).multilineTextAlignment(.center)
        }.frame(maxWidth: .infinity).padding(.vertical, 48).padding(.horizontal, 20)
    }
}
