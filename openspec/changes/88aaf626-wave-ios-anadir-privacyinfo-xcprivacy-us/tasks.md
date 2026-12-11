# Tareas — 88aaf626-wave-ios-anadir-privacyinfo-xcprivacy-us

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] UserDefaults|@AppStorage en ios/
- [ ] attributesOfItem|contentModificationDateKey|creationDateKey|modificationDate en ios/
- [ ] volumeAvailableCapacityForImportantUsageKey
- [ ] systemUptime|mach_absolute_time|activeInputModes
- [ ] PrivacyInfo.xcprivacy in Resources (project.pbxproj)
- [ ] ITMS-91053

## 3. Código
- [x] t1 Crear los dos PrivacyInfo.xcprivacy · ios/Wave/PrivacyInfo.xcprivacy + ios/WaveWidgets/PrivacyInfo.xcprivacy · verify: plutil -lint ios/Wave/PrivacyInfo.xcprivacy ios/WaveWidgets/PrivacyInfo.xcprivacy devuelve OK
- [ ] t2 Registrar en XcodeGen y regenerar el proyecto (dep: t1) · ios/project.yml + ios/Wave.xcodeproj/project.pbxproj · verify: grep -c 'PrivacyInfo.xcprivacy in Resources' ios/Wave.xcodeproj/project.pbxproj da 3 (Wave, WaveAgent, WaveWidgets)
- [ ] t3 Verificación final y cierre openspec (dep: t1, t2) · openspec/changes/88aaf626-wave-ios-anadir-privacyinfo-xcprivacy-us/tasks.md + openspec/changes/88aaf626-wave-ios-anadir-privacyinfo-xcprivacy-us/handoff.md · verify: xcodebuild -project ios/Wave.xcodeproj -scheme Wave -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build termina con BUILD SUCCEEDED y los dos .xcprivacy están en el producto

## 4. Revisión
- [x] Revisar los cambios
