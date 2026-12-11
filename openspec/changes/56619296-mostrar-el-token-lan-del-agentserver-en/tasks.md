# Tareas — 56619296-mostrar-el-token-lan-del-agentserver-en

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] AgentServer
- [ ] WaveAgent
- [ ] _waveagent._tcp
- [ ] 81013503
- [ ] cmd token
- [ ] regenerateToken|rotateToken
- [ ] CIQRCodeGenerator
- [ ] Keychain|SecItemAdd (ios/)

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Anotar en handoff que t1 está resuelto y el ticket bloqueado por 81013503 · openspec/changes/56619296-mostrar-el-token-lan-del-agentserver-en/handoff.md + openspec/changes/56619296-mostrar-el-token-lan-del-agentserver-en/tasks.md · verify: handoff.md recoge que AgentServer y WaveAgent los crea 81013503 en iOS y que no está fusionado. t1 marcado [x]; t2, t3 y t4 siguen [ ]. t2 reescrito como API dentro del proceso, sin endpoint.
- [ ] t2 [BLOQUEADO por 81013503] API en proceso para leer y regenerar el token en el AgentServer de iOS (dep: t1) · verify: Test XCTest con almacén inyectado: regenerar cambia el token, el anterior da error de autenticación y las sesiones abiertas se cierran.
- [ ] t3 [BLOQUEADO por 81013503] Pantalla del token en WaveAgent (QR opcional, botón regenerar) (dep: t2) · verify: La pantalla muestra el token. El QR (si se hace) lo codifica con CIQRCodeGenerator. Regenerar pide confirmación y actualiza el valor.
- [ ] t4 Verificación final (dep: t2, t3) · verify: Pasan los tests de iOS (xcodebuild test) y un segundo dispositivo se empareja por LAN con el token o QR mostrado; con el token viejo, tras regenerar, falla.

## 5. Revisión
- [ ] Revisar los cambios
