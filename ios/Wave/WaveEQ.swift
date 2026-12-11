import AVFoundation
import MediaToolbox
import os

/// Estado del ecualizador y su enganche a un `AVPlayerItem`. Los archivos no se tocan.
enum WaveEQ {
    static let key = "wave_eq"

    struct Setting: Equatable {
        var gains: EQGains
        var totalGainDb: Double
    }

    private struct Live {
        var setting: Setting?
        var version = 0
        var processedFrames = 0
    }

    // El hilo de audio lee de aquí; así A/B y el interruptor cambian sin cortar la canción.
    private static let live = OSAllocatedUnfairLock(initialState: Live(setting: saved(in: .standard)))

    /// Lo que debe sonar según el perfil guardado; nil = sin procesar.
    private static func saved(in defaults: UserDefaults) -> Setting? {
        guard let profile = profile(in: defaults), profile.enabled else { return nil }
        return Setting(gains: profile.gains, totalGainDb: EQProfile.preampDb(profile.gains))
    }

    static func profile(in defaults: UserDefaults = .standard) -> EQProfile? {
        defaults.string(forKey: key).flatMap { EQProfile(json: $0) }
    }

    /// Guarda y aplica. nil borra.
    static func save(_ profile: EQProfile?, in defaults: UserDefaults = .standard) {
        if let profile { defaults.set(profile.json, forKey: key) } else { defaults.removeObject(forKey: key) }
        apply(saved(in: defaults))
    }

    /// Escucha una opción sin guardar, aunque el ecualizador esté apagado.
    static func preview(_ gains: EQGains, trimDb: Double) {
        apply(Setting(gains: gains, totalGainDb: EQProfile.preampDb(gains) + trimDb))
    }

    static func endPreview() { apply(saved(in: .standard)) }

    static var current: Setting? { live.withLock { $0.setting } }
    /// Muestras que han pasado por el ecualizador; las pruebas comprueban así que el tap está enganchado.
    static var processedFrames: Int { live.withLock { $0.processedFrames } }

    private static func apply(_ setting: Setting?) {
        live.withLock { $0.setting = setting; $0.version += 1 }
    }

    // MARK: - Tap

    private final class Context {
        var filter: EQFilter?
        var version = -1
        var active = false
    }

    /// Engancha el filtro al elemento. Si no tiene pista de audio (HLS, por ejemplo), suena sin ecualizar.
    @MainActor static func attach(to item: AVPlayerItem) async {
        guard item.audioMix == nil,
              let track = try? await item.asset.loadTracks(withMediaType: .audio).first,
              item.audioMix == nil, let mix = audioMix(for: track) else { return }
        item.audioMix = mix
    }

    static func audioMix(for track: AVAssetTrack) -> AVAudioMix? {
        var callbacks = MTAudioProcessingTapCallbacks(
            version: kMTAudioProcessingTapCallbacksVersion_0,
            clientInfo: nil,
            init: { _, _, storage in storage.pointee = Unmanaged.passRetained(Context()).toOpaque() },
            finalize: { tap in Unmanaged<Context>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).release() },
            prepare: { tap, _, format in WaveEQ.prepare(tap, format.pointee) },
            unprepare: { tap in WaveEQ.context(tap).filter = nil },
            process: { tap, frames, _, buffers, framesOut, flagsOut in
                guard MTAudioProcessingTapGetSourceAudio(tap, frames, buffers, flagsOut, nil, framesOut) == noErr else { return }
                WaveEQ.process(tap, frames: framesOut.pointee, buffers: buffers)
            })
        var tap: MTAudioProcessingTap?
        guard MTAudioProcessingTapCreate(kCFAllocatorDefault, &callbacks, kMTAudioProcessingTapCreationFlag_PostEffects, &tap) == noErr,
              let tap else { return nil }
        let parameters = AVMutableAudioMixInputParameters(track: track)
        parameters.audioTapProcessor = tap
        let mix = AVMutableAudioMix()
        mix.inputParameters = [parameters]
        return mix
    }

    private static func context(_ tap: MTAudioProcessingTap) -> Context {
        Unmanaged<Context>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).takeUnretainedValue()
    }

    private static func prepare(_ tap: MTAudioProcessingTap, _ format: AudioStreamBasicDescription) {
        let context = context(tap)
        context.version = -1
        // Solo Float32, que es lo que entrega AVFoundation; con otro formato el audio pasa intacto.
        guard format.mFormatID == kAudioFormatLinearPCM, format.mFormatFlags & kAudioFormatFlagIsFloat != 0,
              format.mBitsPerChannel == 32 else { context.filter = nil; return }
        context.filter = EQFilter(sampleRate: format.mSampleRate, channels: Int(format.mChannelsPerFrame))
    }

    private static func process(_ tap: MTAudioProcessingTap, frames: CMItemCount, buffers: UnsafeMutablePointer<AudioBufferList>) {
        let context = context(tap)
        guard context.filter != nil else { return }
        // Sin esperar: si el hilo principal está escribiendo, se usa el ajuste anterior.
        let update = live.withLockIfAvailable { state -> (Setting?, Int) in
            if state.setting != nil { state.processedFrames &+= frames }
            return (state.setting, state.version)
        }
        if let (setting, version) = update, version != context.version {
            context.version = version
            if let setting { context.filter?.configure(gains: setting.gains, totalGainDb: setting.totalGainDb) }
            else { context.filter?.reset() }
            context.active = setting != nil
        }
        guard context.active else { return }
        var channel = 0
        for buffer in UnsafeMutableAudioBufferListPointer(buffers) {
            guard let data = buffer.mData?.assumingMemoryBound(to: Float.self) else { continue }
            let count = Int(buffer.mNumberChannels)
            for offset in 0..<count {
                context.filter?.process(data + offset, frames: frames, channel: channel, stride: count)
                channel += 1
            }
        }
    }
}
