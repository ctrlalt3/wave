# Tasks

## 1. Protocolo y emparejamiento

- [ ] 1.1 Documentar la API local v1 y el formato de firma en `docs/iphone-sync-protocol.md` y verificar que cubre todos los endpoints del diseño
- [ ] 1.2 Implementar en Node el emparejamiento (X25519 + HKDF) y la firma HMAC en `device-client.cjs`, con un simulador de iPhone en `test/fake-iphone.cjs`, y verificar con tests de código correcto, incorrecto, caducado y petición sin firma
- [ ] 1.3 Implementar `SyncServer.swift` (NWListener + Bonjour), la vista «Sincronizar con Mac» con código, lista de Macs emparejados y claves en Llavero; añadir `NSLocalNetworkUsageDescription` y `NSBonjourServices`; verificar con XCTest del protocolo y `scripts/validate-xcode.py`
- [ ] 1.4 Descubrimiento con `dns-sd` en el Mac y verificar con el simulador que aparece en menos de 5 s y desaparece en menos de 10 s

## 2. Consulta de la biblioteca

- [ ] 2.1 Servir `/v1/library`, `/v1/music-library` y `/v1/files/<id>` con `Range` en iOS y verificar con XCTest que un dispositivo no emparejado no obtiene datos
- [ ] 2.2 Crear la sección iPhone en `ui/iphone.js` (carpetas, canciones, espacio libre, búsqueda y orden, Música en solo consulta) y verificar con el simulador y capturas en claro y oscuro
- [ ] 2.3 Reproducir canciones del iPhone en el reproductor de Wave por `wave-audio://iphone/<id>` y verificar que no se crea ningún archivo en el Mac

## 3. Reglas y motor de sincronización

- [ ] 3.1 Implementar `sync-engine.cjs` (plan, estado por regla, caché de hashes, conflictos) y verificar con tests de plan para cada combinación de sentido y modo
- [ ] 3.2 Añadir conversión AAC/ALAC con `afconvert` y verificar con un FLAC de prueba que el resultado se reproduce y no se reconvierte en la siguiente sincronización
- [ ] 3.3 Implementar `PUT`/`commit`/`DELETE` con hash y token de confirmación en iOS y verificar con XCTest que un fallo a mitad no sustituye el archivo original
- [ ] 3.4 Interfaz de reglas, vista previa con espacio necesario, confirmación de borrados, progreso, cancelación e historial; verificar con el simulador un caso de cada tipo
- [ ] 3.5 Disparo «al conectarse» solo para reglas «solo añadir» y verificar con el simulador que no ejecuta borrados sin confirmación
- [ ] 3.6 Alternativa por la nube del servidor Wave y verificar con el servidor de pruebas de `test/cloud-integration.cjs`

## 4. Documentación y verificación integrada

- [ ] 4.1 Documentar uso y limitaciones (Wave abierto, misma red, Música solo consulta) en `desktop/README.md` e `ios/README.md` y verificar que los pasos coinciden con la app
- [ ] 4.2 Prueba manual en un iPhone real compilado con Xcode: emparejar, ver biblioteca, reproducir, sincronizar 20 canciones Mac → iPhone en AAC y 5 iPhone → Mac; verificar hashes y espacio
