#if WAVE_AGENT
import CoreImage
import SwiftUI

struct AgentAccessSection: View {
    @AppStorage("wave.settings.expanded.agente") private var expanded = false
    @State private var token = AgentServer.shared.tokens.currentToken
    @State private var revealed = false
    @State private var showsQR = false
    @State private var confirming = false
    @State private var notice: String?

    var body: some View {
        WaveCollapsibleSection(title: "Acceso del agente por red local", expanded: $expanded) {
            LabeledContent("Servicio", value: AgentServer.serviceType)
            LabeledContent("Token") {
                Text(revealed ? token : String(repeating: "•", count: 12)).font(.footnote.monospaced()).textSelection(.enabled)
            }
            Button(revealed ? "Ocultar token" : "Mostrar token") { revealed.toggle(); if !revealed { showsQR = false } }
            Button("Copiar token") {
                UIPasteboard.general.setItems([["public.utf8-plain-text": token]], options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(120)])
                notice = "Token copiado. Se borra del portapapeles en 2 minutos."
            }
            Toggle("Mostrar código QR", isOn: $showsQR).onChange(of: showsQR) { _, on in if on { revealed = true } }
            if showsQR, let image = Self.qr(token) {
                Image(uiImage: image).interpolation(.none).resizable().scaledToFit().frame(maxWidth: 220).frame(maxWidth: .infinity)
                    .accessibilityLabel("Código QR del token")
            }
            Button("Regenerar token", role: .destructive) { confirming = true }
            Text("Tu Mac lo pide al conectarse por red local. Cualquiera que lo tenga puede controlar Wave en esta red, así que no lo compartas.")
                .font(.caption).foregroundStyle(WaveTheme.secondary)
            if let notice { Text(notice).font(.caption) }
        }
        .listRowBackground(WaveTheme.surface)
        .confirmationDialog("¿Regenerar el token?", isPresented: $confirming, titleVisibility: .visible) {
            Button("Regenerar", role: .destructive) {
                token = AgentServer.shared.regenerateToken()
                notice = "Token nuevo. Las conexiones abiertas se han cerrado."
            }
        } message: {
            Text("El token anterior deja de valer y se cierran las conexiones abiertas. Tendrás que usar el nuevo en tu Mac.")
        }
    }

    private static func qr(_ text: String) -> UIImage? {
        guard let filter = CIFilter(name: "CIQRCodeGenerator") else { return nil }
        filter.setValue(Data(text.utf8), forKey: "inputMessage")
        filter.setValue("M", forKey: "inputCorrectionLevel")
        guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)),
              let cg = CIContext().createCGImage(output, from: output.extent) else { return nil }
        return UIImage(cgImage: cg)
    }
}
#endif
