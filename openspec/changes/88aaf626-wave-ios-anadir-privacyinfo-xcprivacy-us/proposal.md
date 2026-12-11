# Wave iOS: añadir PrivacyInfo.xcprivacy (UserDefaults y datos recogidos)

Tipo: Función · severidad 20 · ocurrencias 1

## Descripción
La app usa UserDefaults (ReportingOptIn, entre otros) y no tiene PrivacyInfo.xcprivacy, así que la subida puede recibir el aviso ITMS-91053. Hay que crear ios/…/PrivacyInfo.xcprivacy con: NSPrivacyAccessedAPICategoryUserDefaults, razón CA92.1; NSPrivacyTracking false; NSPrivacyCollectedDataTypes con CrashData, OtherDiagnosticData y OtherUserContent, sin vincular, sin rastreo y con la finalidad AppFunctionality, igual que la ficha de App Privacy del ticket 63965781. Se registra en ios/project.yml (XcodeGen) y no se edita el .xcodeproj a mano. Verificación: xcodegen y luego un build; el privacy report del archive muestra las categorías.
