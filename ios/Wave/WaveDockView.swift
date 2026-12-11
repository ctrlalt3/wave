import SwiftUI
import UIKit

struct WaveDockView: View {
    var protectedInsets = EdgeInsets()
    let onClose: () -> Void
    @EnvironmentObject private var player: WavePlayer
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage("wave.dock.dimWhenIdle") private var dimWhenIdle = true
    @State private var idle = WaveDockIdlePolicy()
    @State private var dimmed = false
    @State private var liveWindowInsets = EdgeInsets()
    var body: some View {
        GeometryReader { geometry in
            let horizontal = geometry.size.width > geometry.size.height
            let hasLiveSideInset = liveWindowInsets.leading > 0 || liveWindowInsets.trailing > 0
            let effectiveInsets = hasLiveSideInset ? liveWindowInsets : protectedInsets
            let safeWidth = max(0, geometry.size.width - effectiveInsets.leading - effectiveInsets.trailing)
            let recoveredWidth = max(0, geometry.size.width - safeWidth)
            let defaultPlayerWidth = max(212 + effectiveInsets.trailing, max(176, min(280, safeWidth * 0.31)) + 54 + recoveredWidth * 0.5)
            let playerOnLeadingEdge = WaveDockPlacement.playerOnLeadingEdge(leading: effectiveInsets.leading, trailing: effectiveInsets.trailing)
            let playerEdgeInset = playerOnLeadingEdge ? effectiveInsets.leading : effectiveInsets.trailing
            let playerWidth = max(176 + playerEdgeInset, defaultPlayerWidth)
            let height = max(0, geometry.size.height - effectiveInsets.top - effectiveInsets.bottom - 8)
            Group {
                if horizontal || geometry.size.width >= 760 {
                    landscapePanes(height: height, playerWidth: playerWidth, playerOnLeadingEdge: playerOnLeadingEdge, playerEdgeInset: playerEdgeInset)
                } else {
                    VStack(spacing: 12) {
                        WaveDockLibraryView(onClose: onClose).padding(.leading, 10).padding(.top, 12)
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                        playerPane(height: min(height * 0.42, 300), width: geometry.size.width - 24)
                    }.padding(.horizontal, max(effectiveInsets.leading, effectiveInsets.trailing))
                }
            }.padding(.horizontal, 6).padding(.top, effectiveInsets.top).padding(.bottom, max(6, effectiveInsets.bottom))
                .frame(width: geometry.size.width, height: geometry.size.height, alignment: .topLeading)
        }.frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(WaveDockWindowInsetsProbe(insets: $liveWindowInsets).allowsHitTesting(false).accessibilityHidden(true))
            .background(Color(white: 0.035).ignoresSafeArea())
            .foregroundStyle(.white).buttonStyle(.plain).environment(\.colorScheme, .dark)
            .background(WaveDockActivityObserver { wake() })
            .overlay {
                if dimmed {
                    Color.black.opacity(0.78).ignoresSafeArea().contentShape(Rectangle())
                        .onTapGesture { wake() }.accessibilityLabel("Pantalla atenuada. Toca para iluminar")
                        .accessibilityAddTraits(.isButton)
                }
            }
            .task(id: dimWhenIdle && phase == .active) {
                guard dimWhenIdle && phase == .active else { dimmed = false; return }
                while !Task.isCancelled {
                    if idle.shouldDim(at: .now) && !dimmed && !UIAccessibility.isVoiceOverRunning {
                        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.25)) { dimmed = true }
                    }
                    do { try await Task.sleep(for: .seconds(1)) } catch { return }
                }
            }
            .onChange(of: phase) { _, _ in wake() }
            .onChange(of: dimWhenIdle) { _, _ in wake() }
            .onAppear { wake() }
            .accessibilityIdentifier("wave.dock")
    }
    @ViewBuilder private func landscapePanes(height: CGFloat, playerWidth: CGFloat, playerOnLeadingEdge: Bool, playerEdgeInset: CGFloat) -> some View {
        let library = WaveDockLibraryView(onClose: onClose)
            .padding(.leading, 10).padding(.top, 12)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        let player = playerPane(height: height, width: playerWidth - playerEdgeInset)
            .padding(playerOnLeadingEdge ? .leading : .trailing, playerEdgeInset)
            .frame(width: playerWidth, height: height, alignment: .top)
        HStack(spacing: 14) {
            if playerOnLeadingEdge {
                player
                Divider().overlay(Color.white.opacity(0.15))
                library
            } else {
                library
                Divider().overlay(Color.white.opacity(0.15))
                player
            }
        }
    }
    @ViewBuilder private func playerPane(height: CGFloat, width: CGFloat) -> some View {
        if let song = player.current {
            let artworkSize = max(64, min(240, width, height - 210))
            VStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(song.track.name).font(.headline).lineLimit(2).multilineTextAlignment(.leading)
                    Text(song.track.artist).font(.caption).foregroundStyle(.white.opacity(0.65)).lineLimit(1)
                }.frame(maxWidth: .infinity, alignment: .leading)
                if !typeSize.isAccessibilitySize {
                    WaveArtwork(size: artworkSize, artwork: song.mediaItem?.artwork, remoteURL: song.coverURL, audioURL: song.source == "local" ? song.url : nil)
                        .clipShape(RoundedRectangle(cornerRadius: 14)).frame(maxWidth: .infinity)
                }
                Spacer(minLength: 0)
                WavePlaybackSeekBar(song: song, onArtwork: true)
                HStack(spacing: 8) {
                    Button { wake(); player.previous() } label: { Image(systemName: "backward.end.fill").frame(width: 44, height: 44) }.accessibilityLabel("Anterior")
                    Button { wake(); player.toggle() } label: { Image(systemName: player.playing ? "pause.fill" : "play.fill").frame(width: 56, height: 56).background(Color.white.opacity(0.15), in: Circle()) }.accessibilityLabel(player.playing ? "Pausar" : "Reproducir")
                    Button { wake(); player.next() } label: { Image(systemName: "forward.end.fill").frame(width: 44, height: 44) }.accessibilityLabel("Siguiente")
                    LikeButton(song: song, compact: true)
                }.font(.title3).frame(maxWidth: .infinity, alignment: .center)
                if let error = player.error { Text(error).font(.caption).foregroundStyle(.orange).lineLimit(1) }
            }.padding(.vertical, 4).frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            VStack(spacing: 12) {
                Image(systemName: "music.note").font(.largeTitle)
                Text("Elige una canción").font(.headline)
                Text("Navega por Local o Servidor sin cerrar esta pantalla.").font(.subheadline).foregroundStyle(.white.opacity(0.65))
            }.multilineTextAlignment(.leading).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        }
    }
    private func wake() {
        idle.interacted(at: .now)
        if dimmed { withAnimation(reduceMotion ? nil : .easeOut(duration: 0.15)) { dimmed = false } }
    }
}

private struct WaveDockWindowInsetsProbe: UIViewRepresentable {
    @Binding var insets: EdgeInsets
    func makeUIView(context: Context) -> WaveDockWindowInsetView {
        let view = WaveDockWindowInsetView()
        view.onChange = update
        return view
    }
    func updateUIView(_ uiView: WaveDockWindowInsetView, context: Context) {
        uiView.onChange = update
        uiView.reportInsets()
    }
    private func update(_ value: EdgeInsets) {
        guard insets != value else { return }
        var transaction = Transaction(); transaction.disablesAnimations = true
        withTransaction(transaction) { insets = value }
    }
}

private final class WaveDockWindowInsetView: UIView {
    var onChange: ((EdgeInsets) -> Void)?
    private var lastReported: EdgeInsets?
    override func didMoveToWindow() { super.didMoveToWindow(); reportInsets() }
    override func safeAreaInsetsDidChange() { super.safeAreaInsetsDidChange(); reportInsets() }
    override func layoutSubviews() { super.layoutSubviews(); reportInsets() }
    func reportInsets() {
        guard let window else { return }
        let safe = window.safeAreaInsets
        let isRTL = effectiveUserInterfaceLayoutDirection == .rightToLeft
        let value = EdgeInsets(top: safe.top, leading: isRTL ? safe.right : safe.left,
                               bottom: safe.bottom, trailing: isRTL ? safe.left : safe.right)
        guard lastReported != value else { return }
        lastReported = value
        DispatchQueue.main.async { [weak self] in self?.onChange?(value) }
    }
}
