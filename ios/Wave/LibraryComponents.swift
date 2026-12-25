import SwiftUI
import MediaPlayer

struct PlaylistRow: View {
    let name: String
    var count: Int? = nil
    var subtitle: String? = nil
    var artwork: MPMediaItemArtwork? = nil
    var remoteCover: URL? = nil
    var audioURL: URL? = nil
    @Environment(\.dynamicTypeSize) private var typeSize
    var body: some View {
        HStack(spacing: 14) {
            WaveArtwork(size: 64, artwork: artwork, remoteURL: remoteCover, audioURL: audioURL, monogram: name)
            VStack(alignment: .leading, spacing: 4) {
                Text(name).font(WaveTheme.rowFont).foregroundStyle(WaveTheme.ink).lineLimit(typeSize.isAccessibilitySize ? nil : 1)
                if let count { Text(songsText(count)).font(.caption).foregroundStyle(WaveTheme.secondary) }
                if let subtitle { Text(subtitle).font(.caption2).foregroundStyle(WaveTheme.secondary).lineLimit(1) }
            }
            Spacer(minLength: 0)
        }.frame(minHeight: 64)
    }
}
struct FolderRow: View {
    let name: String
    let count: Int
    var body: some View { PlaylistRow(name: name, count: count) }
}

struct TrackRow: View {
    let track: WaveTrack
    let active: Bool
    var advanced = false
    var artwork: MPMediaItemArtwork? = nil
    var remoteCover: URL? = nil
    var audioURL: URL? = nil
    // Carpeta real de la canción (LocalSong.folder). Solo se pasa desde listas
    // locales con carpeta; sirve para diagnosticar por qué una canción con Me
    // gusta no aparece en la playlist de su propia carpeta.
    var folder: String? = nil
    @Environment(\.dynamicTypeSize) private var typeSize
    var body: some View {
        HStack(spacing: 12) {
            WaveArtwork(size: 52, artwork: artwork, remoteURL: remoteCover, audioURL: audioURL)
            VStack(alignment: .leading, spacing: 5) {
                Text(track.name).font(.subheadline.weight(active ? .bold : .medium)).foregroundStyle(active ? WaveTheme.accent : WaveTheme.ink).lineLimit(typeSize.isAccessibilitySize ? nil : 1)
                Text(track.artist).font(.caption).foregroundStyle(WaveTheme.secondary).lineLimit(typeSize.isAccessibilitySize ? 2 : 1)
                if ["wav", "flac"].contains((track.filename as NSString).pathExtension.lowercased()) {
                    Text("Audio Fidelity").font(.caption2.weight(.semibold)).foregroundStyle(WaveTheme.accent)
                        .padding(.horizontal, 6).padding(.vertical, 2)
                        .background(WaveTheme.accent.opacity(0.15), in: RoundedRectangle(cornerRadius: 4))
                }
                // Con texto de accesibilidad la duración baja para dejar sitio al título.
                if typeSize.isAccessibilitySize { duration }
                if advanced { Text(track.filename).font(.caption2.monospaced()).foregroundStyle(WaveTheme.secondary).lineLimit(1) }
                if advanced, let folder { Text("Carpeta: \(folder)").font(.caption2.monospaced()).foregroundStyle(WaveTheme.secondary).lineLimit(1) }
            }
            Spacer(minLength: 8)
            if active { Image(systemName: "speaker.wave.2").foregroundStyle(WaveTheme.accent) }
            if !typeSize.isAccessibilitySize { duration }
        }.padding(.vertical, 2).padding(.leading, 12).frame(maxWidth: .infinity, minHeight: 64, alignment: .leading).contentShape(Rectangle())
            .accessibilityAddTraits(active ? .isSelected : [])
    }
    private var duration: some View {
        Text(WaveTheme.time(track.duration)).font(.caption.monospacedDigit()).foregroundStyle(WaveTheme.secondary)
    }
}

enum TrackSort: String, CaseIterable {
    case manual = "Personalizado", name = "Nombre A–Z", nameDescending = "Nombre Z–A", artist = "Artista", duration = "Duración"
    func sorted(_ tracks: [WaveTrack]) -> [WaveTrack] {
        switch self {
        case .manual: return tracks
        case .name: return tracks.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        case .nameDescending: return tracks.sorted { $0.name.localizedStandardCompare($1.name) == .orderedDescending }
        case .artist: return tracks.sorted { ($0.artist + " " + $0.name).localizedStandardCompare($1.artist + " " + $1.name) == .orderedAscending }
        case .duration: return tracks.sorted { $0.duration < $1.duration }
        }
    }
}

struct TrackSortMenu: View {
    @Binding var sort: TrackSort
    var body: some View {
        Menu {
            Picker("Ordenar por", selection: $sort) { ForEach(TrackSort.allCases, id: \.self) { Text($0.rawValue).tag($0) } }
        } label: { Label("Ordenar", systemImage: sort == .manual ? "arrow.up.arrow.down" : "arrow.up.arrow.down.circle.fill").labelStyle(.iconOnly).font(.caption).padding(10).modifier(WaveGlassPanel(radius: 18)) }
        .accessibilityLabel("Ordenar: \(sort.rawValue)")
    }
}

/// Qué canciones se ven en una carpeta. Cada pantalla ofrece solo los que le sirven.
enum TrackFilter: String, CaseIterable {
    case all = "Todas las canciones", downloaded = "En este iPhone", liked = "Me gusta"
}

struct TrackFilterMenu: View {
    @Binding var filter: TrackFilter
    var options: [TrackFilter] = TrackFilter.allCases
    var body: some View {
        Menu {
            Picker("Filtrar", selection: $filter) { ForEach(options, id: \.self) { Text($0.rawValue).tag($0) } }
        } label: {
            Label("Filtrar", systemImage: filter == .all ? "line.3.horizontal.decrease" : "line.3.horizontal.decrease.circle.fill")
                .labelStyle(.iconOnly).font(.caption).padding(10).modifier(WaveGlassPanel(radius: 18))
        }.accessibilityLabel("Filtrar: \(filter.rawValue)")
    }
}

struct TrackTools: View {
    @Binding var sort: TrackSort
    @Binding var advanced: Bool
    var filter: Binding<TrackFilter>? = nil
    var filterOptions: [TrackFilter] = TrackFilter.allCases
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack { order; Spacer(); mode }
            VStack(alignment: .leading, spacing: 10) { order; mode }
        }.padding(.vertical, 4)
    }
    private var order: some View {
        HStack(spacing: 8) {
            TrackSortMenu(sort: $sort)
            if let filter { TrackFilterMenu(filter: filter, options: filterOptions) }
        }
    }
    private var mode: some View {
        Picker("Vista", selection: $advanced) { Text("Normal").tag(false); Text("Avanzada").tag(true) }
            .pickerStyle(.segmented).frame(width: 180)
    }
}

struct LocalPlaylistRow: View {
    let folder: String
    @EnvironmentObject private var local: LocalLibrary
    private var summary: LocalFolderSummary? { local.folderSummaries[folder] }
    var body: some View {
        PlaylistRow(name: folder.split(separator: "/").last.map(String.init) ?? folder, count: summary?.count ?? 0,
                    subtitle: folder.contains("/") ? folder : nil, audioURL: summary.flatMap { local.playable($0.first).url })
    }
}

struct WaveCollapsibleSection<Content: View>: View {
    let title: String
    @Binding var expanded: Bool
    @ViewBuilder var content: () -> Content
    var body: some View {
        Section {
            DisclosureGroup(isExpanded: $expanded) { content() } label: { Text(title).font(WaveTheme.headingFont) }
        }
    }
}

private struct WavePageNavigation: ViewModifier {
    let title: String
    let search: Binding<String>?
    let prompt: String
    let root: Bool
    @ViewBuilder func body(content: Content) -> some View {
        if let search {
            navigation(content)
                // Siempre a la vista: escondido hasta deslizar, parecía que no había buscador.
                .searchable(text: search, placement: .navigationBarDrawer(displayMode: .always), prompt: Text(prompt))
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
        } else {
            navigation(content)
        }
    }
    private func navigation(_ content: Content) -> some View {
        // El título dice dónde estás: grande en cada sección, pequeño al entrar en una carpeta.
        content.navigationTitle(title).toolbarTitleDisplayMode(root ? .inlineLarge : .inline)
    }
}

private struct WaveLibraryStyle: ViewModifier {
    @Environment(\.waveLayout) private var layout
    func body(content: Content) -> some View {
        content.frame(maxWidth: .infinity, maxHeight: .infinity).listStyle(.plain).listSectionSpacing(0).listRowSpacing(0).environment(\.defaultMinListRowHeight, 0).scrollContentBackground(.hidden)
            .contentMargins(.horizontal, 0, for: .scrollContent) // Las filas ya traen su margen: así empiezan donde el título.
            .contentMargins(.top, 0, for: .scrollContent)
            .contentMargins(.bottom, 8, for: .scrollContent).background(WaveTheme.background)
    }
}
extension View {
    func waveLibraryStyle() -> some View { modifier(WaveLibraryStyle()) }
    func wavePage(title: String, search: Binding<String>? = nil, prompt: String = "Buscar", root: Bool = false) -> some View {
        modifier(WavePageNavigation(title: title, search: search, prompt: prompt, root: root))
    }
}

struct WaveHeartLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack {
            configuration.icon.foregroundStyle(.red)
            configuration.title
        }
    }
}

func waveSelectionRow(title: String, detail: String, selected: Bool, trailing: String? = nil, action: @escaping () -> Void) -> some View {
    Button(action: action) {
        HStack(spacing: 10) {
            Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                .foregroundStyle(selected ? WaveTheme.accent : WaveTheme.secondary)
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.subheadline).lineLimit(1).foregroundStyle(WaveTheme.ink)
                Text(detail).font(.caption2).lineLimit(1).foregroundStyle(WaveTheme.secondary)
            }
            Spacer(minLength: 4)
            if let trailing { Text(trailing).font(.caption2).foregroundStyle(WaveTheme.secondary) }
        }.frame(minHeight: 44).contentShape(Rectangle())
    }.buttonStyle(.plain).accessibilityAddTraits(selected ? .isSelected : [])
}

struct WaveSectionHeader: View {
    @Environment(\.waveLayout) private var layout
    let title: String
    var body: some View {
        Text(title).font(WaveTheme.headingFont).foregroundStyle(WaveTheme.ink).textCase(.uppercase)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 2).background(WaveTheme.background)
            .accessibilityAddTraits(.isHeader)
    }
}
