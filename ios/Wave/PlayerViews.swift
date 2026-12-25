import SwiftUI

struct PlayerBar: View {
    @Environment(\.waveLayout) private var layout
    @Binding var expanded: Bool
    @EnvironmentObject private var player: WavePlayer
    var body: some View {
        if let song = player.current {
            VStack(spacing: layout.compactHeader ? 4 : 8) {
                if let error = player.error { Text(error).font(.caption).foregroundStyle(WaveTheme.danger) }
                HStack(spacing: 14) {
                    Button { expanded = true } label: {
                        HStack(spacing: 10) {
                            WaveArtwork(size: 34, artwork: song.mediaItem?.artwork, remoteURL: song.coverURL, audioURL: song.source == "local" ? song.url : nil)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(song.track.name).font(.subheadline.weight(.medium)).lineLimit(1).truncationMode(.tail).foregroundStyle(WaveTheme.ink)
                                Text(song.track.artist).font(.caption).foregroundStyle(WaveTheme.secondary).lineLimit(1)
                            }.frame(minWidth: 0, maxWidth: .infinity, alignment: .leading).clipped()
                        }.frame(minWidth: 0, maxWidth: .infinity, alignment: .leading).clipped()
                    }.frame(minWidth: 0, maxWidth: .infinity, alignment: .leading).clipped().accessibilityLabel("Abrir reproductor: \(song.track.name)")
                    LikeButton(song: song, compact: layout.compactHeader)
                    Button { player.toggle() } label: {
                        Image(systemName: player.playing ? "pause" : "play").frame(width: 44, height: 44)
                    }.accessibilityLabel(player.playing ? "Pausar" : "Reproducir")
                    Button { player.next() } label: { Image(systemName: "forward.end").frame(width: 44, height: 44) }.accessibilityLabel("Siguiente")
                }.buttonStyle(.plain).fontWeight(.light)
                PlayerProgressBar()
            }.padding(.horizontal, 16).padding(.vertical, layout.compactHeader ? 6 : 10)
                // La barra flota sobre la lista: se limita el texto para que no la tape.
                .dynamicTypeSize(...DynamicTypeSize.accessibility1)
                .background(WaveTheme.panel, in: RoundedRectangle(cornerRadius: 14))
                .overlay { RoundedRectangle(cornerRadius: 14).stroke(WaveTheme.border.opacity(0.4), lineWidth: 0.5) }
                .modifier(WaveSongMenu(song: song, queue: player.queue))
                .padding(.horizontal, 12).padding(.bottom, layout.compactHeader ? 4 : 8).padding(.top, layout.compactHeader ? 2 : 6)
        } else if let error = player.error { Text(error).font(.caption).foregroundStyle(WaveTheme.danger).padding() }
    }
}

private struct PlayerProgressBar: View {
    @EnvironmentObject private var progress: WavePlaybackProgress
    var body: some View {
        ProgressView(value: min(progress.elapsed, max(progress.duration, 1)), total: max(progress.duration, 1))
            .tint(WaveTheme.accent)
    }
}

struct ExpandedPlayer: View {
    @EnvironmentObject private var player: WavePlayer
    let onClose: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.waveLayout) private var layout
    @GestureState(resetTransaction: Transaction(animation: .spring(response: 0.3, dampingFraction: 0.7))) private var artworkDrag = CGSize.zero
    @State private var songDirection: CGFloat = 1
    @State private var sessionSong: PlaybackSong?
    /// La lista está arriba del todo: solo entonces deslizar hacia abajo cierra.
    @State private var atTop = true
    @State private var dragStart: (location: CGPoint, atTop: Bool)?
    @GestureState(resetTransaction: Transaction(animation: .easeOut(duration: 0.18))) private var backDrag: CGFloat = 0
    @GestureState(resetTransaction: Transaction(animation: .easeOut(duration: 0.18))) private var headerDrag: CGFloat = 0
    var body: some View {
        NavigationStack {
            GeometryReader { geometry in
                if let song = player.current, geometry.size.width > geometry.size.height, geometry.size.width >= 440 {
                    // En horizontal la cabecera reserva su hueco para no tapar carátula, controles ni cola.
                    landscapePlayer(song, size: geometry.size).safeAreaInset(edge: .top, spacing: 0) { playerHeader }
                } else { portraitPlayer(size: geometry.size, bottomInset: geometry.safeAreaInsets.bottom).overlay(alignment: .top) { playerHeader.padding(.top, geometry.safeAreaInsets.top) } }
            }.navigationTitle("").toolbar(.hidden, for: .navigationBar)
        }
            .background(Color.black.ignoresSafeArea())
            .environment(\.colorScheme, .dark)
            .overlay(alignment: .leading) {
                // Reserve only the edge; artwork swipes and waveform seeking keep their gestures.
                Color.clear.frame(width: 24).contentShape(Rectangle())
                    .gesture(backGesture).accessibilityHidden(true)
            }
            .offset(x: reduceMotion ? 0 : backDrag, y: reduceMotion ? 0 : max(artworkDrag.height, headerDrag))
            .transaction { if reduceMotion { $0.animation = nil } }
            .sheet(item: $sessionSong) { AddToSessionView(addition: .song($0)) }
    }
    private var playerHeader: some View {
        HStack {
            // Material oscuro propio: sobre carátulas claras el texto blanco sigue leyéndose.
            Button(action: onClose) { Label("Volver", systemImage: "chevron.down").padding(.horizontal, 12).frame(minHeight: 36).background(.ultraThinMaterial, in: Capsule()) }
                .frame(minHeight: 44)
            Spacer()
            Button(action: onClose) { Image(systemName: "xmark").frame(width: 36, height: 36).background(.ultraThinMaterial, in: Circle()).frame(width: 44, height: 44) }.accessibilityLabel("Cerrar reproductor")
        }.environment(\.colorScheme, .dark).padding(.horizontal, 16).foregroundStyle(.white).shadow(color: .black.opacity(0.6), radius: 4)
            .buttonStyle(.plain).fontWeight(.light)
            .contentShape(Rectangle()).simultaneousGesture(headerDismissGesture)
    }
    private func portraitPlayer(size: CGSize, bottomInset: CGFloat) -> some View {
        List {
                if let song = player.current {
                    // La carátula llega por detrás de la barra de pestañas para que la cola no asome.
                    artworkCard(song, width: size.width, height: max(420, size.height + bottomInset), bottomInset: bottomInset)
                        .onGeometryChange(for: Bool.self) { $0.frame(in: .named("player")).minY >= -1 } action: { atTop = $0 }
                        .listRowInsets(EdgeInsets()).listRowSeparator(.hidden).listRowBackground(Color.black)
                    Section {
                        ForEach(player.queue) { queued in
                            HStack(spacing: 0) {
                                Button { player.play(queued, queue: player.queue) } label: {
                                    TrackRow(track: queued.track, active: player.current?.id == queued.id, artwork: queued.mediaItem?.artwork, remoteCover: queued.coverURL, audioURL: queued.source == "local" ? queued.url : nil)
                                }.buttonStyle(.plain)
                                LikeButton(song: queued)
                            }.modifier(WaveSongMenu(song: queued, queue: player.queue))
                                .listRowInsets(EdgeInsets()).listRowBackground(player.current?.id == queued.id ? Color.white.opacity(0.16) : Color.black)
                        }
                    } header: {
                        // La cabecera de sección pinta su propio material (~#111): se fuerza negro puro.
                        Text("Cola de reproducción · \(player.queue.count)").textCase(nil)
                            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.vertical, 8)
                            .background(Color.black).listRowInsets(EdgeInsets())
                    }
                }
            }.contentMargins(.horizontal, 0, for: .scrollContent).contentMargins(.top, 0, for: .scrollContent).frame(maxWidth: .infinity, maxHeight: .infinity).listStyle(.plain).listSectionSpacing(0).listRowSpacing(0).environment(\.defaultMinListRowHeight, 0)
            .scrollContentBackground(.hidden).background(Color.black)
            .coordinateSpace(name: "player").ignoresSafeArea(edges: .top)
    }
    /// Carátula a sangre con los controles dentro. Solo la imagen se mueve al deslizar.
    private func artworkCard(_ song: PlaybackSong, width: CGFloat, height: CGFloat, bottomInset: CGFloat) -> some View {
        let drag = artworkDrag.width
        let progress = min(1, abs(drag) / swipeThreshold)
        return ZStack(alignment: .bottom) {
            ZStack {
                WaveArtwork(size: width, artwork: song.mediaItem?.artwork, remoteURL: song.coverURL, audioURL: song.source == "local" ? song.url : nil, fillsSpace: true)
                    .frame(width: width, height: height).clipped()
                    .id(song.id)
                    .transition(reduceMotion ? .opacity : .asymmetric(
                        insertion: .move(edge: songDirection > 0 ? .trailing : .leading),
                        removal: .move(edge: songDirection > 0 ? .leading : .trailing).combined(with: .opacity)))
            }
            .offset(x: reduceMotion ? 0 : drag)
            .rotationEffect(.degrees(reduceMotion ? 0 : Double(drag / 30)), anchor: .bottom)
            .contentShape(Rectangle()).simultaneousGesture(artworkGesture)
            .overlay(alignment: .top) {
                // Se llena al deslizar; en color de acento significa que al soltar cambia.
                Image(systemName: drag < 0 ? "forward.end.fill" : "backward.end.fill")
                    .font(.title).foregroundStyle(progress >= 1 ? WaveTheme.onAccent : .white)
                    .frame(width: 72, height: 72)
                    .background(progress >= 1 ? WaveTheme.accent : Color.black.opacity(0.6), in: Circle())
                    .scaleEffect(0.6 + 0.4 * progress).opacity(Double(progress))
                    .padding(.top, 48).allowsHitTesting(false).accessibilityHidden(true)
            }
            VStack(spacing: 10) {
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(song.track.name).font(WaveTheme.titleFont).lineLimit(2)
                        Text(song.track.artist).font(.subheadline).foregroundStyle(.white.opacity(0.75)).lineLimit(1)
                    }.frame(maxWidth: .infinity, alignment: .leading)
                    songActions(song)
                }
                WaveformSeekBar(song: song, onArtwork: true, height: 80)
                transport
                if let error = player.error { Text(error).font(.caption).foregroundStyle(WaveTheme.danger) }
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 16).padding(.bottom, 8 + bottomInset).padding(.top, 64)
            .background(LinearGradient(stops: [.init(color: .clear, location: 0), .init(color: .black.opacity(0.7), location: 0.25), .init(color: .black.opacity(0.9), location: 0.85), .init(color: .black, location: 1)], startPoint: .top, endPoint: .bottom).allowsHitTesting(false))
            .environment(\.colorScheme, .dark)
        }
        .frame(width: width, height: height).clipped()
        .animation(reduceMotion ? nil : .spring(response: 0.35, dampingFraction: 0.85), value: player.current?.id)
    }
    private var swipeThreshold: CGFloat { 80 }
    private func songActions(_ song: PlaybackSong, compact: Bool = false) -> some View {
        VStack(spacing: 0) {
            // La música de la app Música no se puede copiar.
            if song.mediaItem == nil && song.url != nil {
                Button { sessionSong = song } label: {
                    Image(systemName: "folder.badge.plus").font(.body.weight(.light)).frame(width: 44, height: 44).contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityLabel("Añadir a Sesión")
            }
            ShareSongButton(song: song, iconOnly: true).buttonStyle(.plain)
            LikeButton(song: song, compact: compact)
        }
    }
    private func landscapePlayer(_ song: PlaybackSong, size: CGSize) -> some View {
        let artworkSize = max(100, min(size.width * 0.26, size.height - 24, 220))
        return HStack(spacing: 20) {
            VStack {
                Spacer(minLength: 0)
                WaveArtwork(size: artworkSize, artwork: song.mediaItem?.artwork, remoteURL: song.coverURL, audioURL: song.source == "local" ? song.url : nil)
                    .contentShape(Rectangle()).gesture(artworkGesture)
                    .overlay(alignment: .bottom) { artworkWave(song, height: 48) }
                    .clipShape(RoundedRectangle(cornerRadius: 20))
                    .offset(x: reduceMotion ? 0 : artworkDrag.width)
                    .modifier(WaveSongMenu(song: song, queue: player.queue))
                Spacer(minLength: 0)
            }.frame(width: artworkSize)
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(song.track.name).font(WaveTheme.titleFont).lineLimit(3)
                            Text(song.track.artist).font(.subheadline).foregroundStyle(WaveTheme.secondary)
                        }.frame(maxWidth: .infinity, alignment: .leading)
                        songActions(song, compact: true)
                    }
                    transport
                    if let error = player.error { Text(error).font(.caption).foregroundStyle(WaveTheme.danger) }
                    Text("Cola de reproducción · \(player.queue.count)").font(.subheadline.weight(.semibold)).padding(.top, 8)
                    LazyVStack(spacing: 2) {
                        ForEach(player.queue) { queued in
                            HStack(spacing: 0) {
                                Button { player.play(queued, queue: player.queue) } label: {
                                    TrackRow(track: queued.track, active: player.current?.id == queued.id, artwork: queued.mediaItem?.artwork, remoteCover: queued.coverURL, audioURL: queued.source == "local" ? queued.url : nil)
                                }.buttonStyle(.plain)
                                LikeButton(song: queued, compact: true)
                            }.modifier(WaveSongMenu(song: queued, queue: player.queue))
                                .background(player.current?.id == queued.id ? Color.white.opacity(0.16) : .clear, in: RoundedRectangle(cornerRadius: 12))
                        }
                    }
                }.padding(.vertical, 12)
            }.frame(maxWidth: .infinity)
        }.padding(.horizontal, 16).background(Color.black).onAppear { atTop = true }
    }
    private var backGesture: some Gesture {
        DragGesture(minimumDistance: 18)
            .updating($backDrag) { value, drag, transaction in
                if reduceMotion { transaction.animation = nil }
                guard value.translation.width > abs(value.translation.height) * 1.3 else { return }
                drag = min(80, max(0, value.translation.width * 0.4))
            }
            .onEnded { value in
                if value.translation.width >= 70,
                   value.translation.width > abs(value.translation.height) * 1.3 { onClose() }
            }
    }

    private var headerDismissGesture: some Gesture {
        DragGesture(minimumDistance: 18)
            .updating($headerDrag) { value, drag, transaction in
                if reduceMotion { transaction.animation = nil }
                guard value.translation.height > abs(value.translation.width) * 1.3 else { return }
                drag = min(220, max(0, value.translation.height))
            }
            .onEnded { value in
                if value.translation.height > 100,
                   value.translation.height > abs(value.translation.width) * 1.3 { onClose() }
            }
    }

    private var artworkGesture: some Gesture {
        DragGesture(minimumDistance: 18, coordinateSpace: .global)
            .onChanged { value in
                if dragStart?.location != value.startLocation { dragStart = (value.startLocation, atTop) }
            }
            .updating($artworkDrag) { value, drag, transaction in
                if reduceMotion { transaction.animation = nil }
                if abs(value.translation.width) > abs(value.translation.height) * 1.3 {
                    drag = CGSize(width: value.translation.width, height: 0)
                } else if dragStart?.location == value.startLocation ? dragStart?.atTop == true : atTop, value.translation.height > 0, abs(value.translation.height) > abs(value.translation.width) * 1.3 {
                    drag = CGSize(width: 0, height: min(220, value.translation.height))
                }
            }
            .onEnded { value in
                if abs(value.translation.width) >= swipeThreshold, abs(value.translation.width) > abs(value.translation.height) * 1.3 {
                    if value.translation.width < 0 { skipForward() } else { skipBack() }
                } else if dragStart?.atTop ?? atTop, value.translation.height > 100, value.translation.height > abs(value.translation.width) * 1.3 {
                    onClose()
                }
            }
    }
    /// Onda sobre la carátula; el degradado mantiene el contraste con portadas claras.
    private func artworkWave(_ song: PlaybackSong, height: CGFloat) -> some View {
        WaveformSeekBar(song: song, onArtwork: true, height: height)
            .padding(.horizontal, 16).padding(.bottom, 10).padding(.top, 32)
            .background(LinearGradient(colors: [.clear, .black.opacity(0.8)], startPoint: .top, endPoint: .bottom).allowsHitTesting(false))
    }
    private var transport: some View {
        ViewThatFits(in: .horizontal) {
            transportRow(spacing: 20)
            transportRow(spacing: 4)
        }.frame(maxWidth: .infinity, alignment: .center).font(.title3.weight(.light)).buttonStyle(.plain)
    }
    private func transportRow(spacing: CGFloat) -> some View {
        HStack(spacing: spacing) { previousButton; skipButton(-15); playButton; skipButton(15); nextButton }
    }
    private func skipButton(_ seconds: Int) -> some View {
        Button { player.seek(max(0, player.elapsed + Double(seconds))) } label: {
            Image(systemName: seconds < 0 ? "gobackward.15" : "goforward.15").frame(width: 44, height: 44)
        }.accessibilityLabel(seconds < 0 ? "Retroceder 15 segundos" : "Adelantar 15 segundos")
    }
    private var previousButton: some View {
        Button { skipBack() } label: { Image(systemName: "backward.end").frame(width: 44, height: 44) }.accessibilityLabel("Anterior")
    }
    private var playButton: some View {
        Button { player.toggle() } label: { Image(systemName: player.playing ? "pause" : "play").frame(width: 48, height: 48).overlay { Circle().stroke(.primary.opacity(0.45), lineWidth: 1) }.contentShape(Circle()) }.accessibilityLabel(player.playing ? "Pausar" : "Reproducir")
    }
    private func skipForward() { songDirection = 1; player.next() }
    private func skipBack() { songDirection = -1; player.previous() }
    private var nextButton: some View {
        Button { skipForward() } label: { Image(systemName: "forward.end").frame(width: 44, height: 44) }.accessibilityLabel("Siguiente")
    }

}


#if compiler(>=6.2)
@available(iOS 26.0, *)
struct LiquidAccessoryModifier: ViewModifier {
    @Binding var expanded: Bool
    var enabled = true
    @EnvironmentObject private var player: WavePlayer
    @ViewBuilder func body(content: Content) -> some View {
        #if compiler(>=6.3)
        if #available(iOS 26.1, *) {
            content.tabViewBottomAccessory(isEnabled: enabled && player.current != nil && !expanded) {
                LiquidPlayerAccessory(expanded: $expanded)
            }
        } else {
            content.tabViewBottomAccessory {
                if enabled && !expanded { LiquidPlayerAccessory(expanded: $expanded) }
            }
        }
        #else
        content.tabViewBottomAccessory {
            if enabled && !expanded { LiquidPlayerAccessory(expanded: $expanded) }
        }
        #endif
    }
}

@available(iOS 26.0, *)
struct LiquidPlayerAccessory: View {
    @Binding var expanded: Bool
    @Environment(\.tabViewBottomAccessoryPlacement) private var placement
    @EnvironmentObject private var player: WavePlayer
    var body: some View {
        if let song = player.current {
            HStack(spacing: placement == .inline ? 8 : 12) {
                Button { expanded = true } label: {
                    HStack(spacing: 10) {
                        WaveArtwork(size: 32, artwork: song.mediaItem?.artwork, remoteURL: song.coverURL, audioURL: song.source == "local" ? song.url : nil)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(song.track.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                            if placement != .inline { Text(song.track.artist).font(.caption).foregroundStyle(WaveTheme.secondary).lineLimit(1) }
                        }
                    }.frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                }.accessibilityLabel("Abrir reproductor: \(song.track.name)")
                if placement != .inline { LikeButton(song: song) }
                Button { player.toggle() } label: { Image(systemName: player.playing ? "pause" : "play").frame(width: 44, height: 44) }
                    .accessibilityLabel(player.playing ? "Pausar" : "Reproducir")
                if placement != .inline {
                    Button { player.next() } label: { Image(systemName: "forward.end").frame(width: 44, height: 44) }.accessibilityLabel("Siguiente")
                }
            }.buttonStyle(.plain).fontWeight(.light).padding(.horizontal, 12).padding(.vertical, 4)
        }
    }
}
#endif
