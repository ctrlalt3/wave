import SwiftUI

struct ReportingSettingsSection: View {
    @AppStorage(ReportingOptIn.key) private var enabled = false
    @AppStorage("wave.settings.expanded.informes") private var expanded = true
    @State private var token = ""
    @State private var notice: String?

    var body: some View {
        WaveCollapsibleSection(title: "Informes de errores", expanded: $expanded) {
            Toggle("Enviar informes de errores", isOn: Binding(get: { enabled }, set: { on in
                notice = nil
                if !on { ReportingOptIn.disable(); token = "" }
                else if !enable() { enabled = false }
            }))
            if !enabled {
                SecureField("Código de informes", text: $token).textInputAutocapitalization(.never).autocorrectionDisabled()
                Text("Cópialo desde Wave en el Mac y pégalo aquí antes de activar el envío.").font(.caption).foregroundStyle(WaveTheme.secondary)
            }
            Text("Si lo activas, Wave manda a tu servidor los fallos de la app, sin contraseñas ni rutas personales. Al desactivarlo se borran el código y los informes pendientes.")
                .font(.caption).foregroundStyle(WaveTheme.secondary)
            if let notice { Text(notice).font(.caption) }
        }
        .listRowBackground(WaveTheme.surface).listRowInsets(WaveTheme.cardInsets)
    }

    private func enable() -> Bool {
        guard ReportingOptIn.enable(token: token) else {
            notice = WaveServer.address().isEmpty ? "Primero configura el servidor." : "Pega el código de informes para activarlo."
            return false
        }
        token = ""
        return true
    }
}
