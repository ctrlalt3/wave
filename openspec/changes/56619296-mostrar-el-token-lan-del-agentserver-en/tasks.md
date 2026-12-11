# Tareas — 56619296-mostrar-el-token-lan-del-agentserver-en

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] AgentServer
- [ ] WaveAgent
- [ ] cmd token
- [ ] 81013503
- [ ] regenerateToken|rotateToken
- [ ] loopback.*token
- [ ] usbmux|iproxy
- [ ] enroll (auth.py)
- [ ] safeStorage token (desktop)

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Localizar WaveAgent, AgentServer y el cambio 81013503 · verify: Se conocen la ruta y el repo de AgentServer y de WaveAgent, y se sabe si 81013503 está fusionado. Queda anotado en handoff.md.
- [ ] t2 Endpoint local para leer y regenerar el token en AgentServer (dep: t1) · verify: Un test comprueba que leer el token solo responde desde loopback o con autenticación y que regenerarlo invalida el token anterior (401 con el viejo).
- [ ] t3 Pantalla del token en WaveAgent (QR opcional, botón regenerar) (dep: t2) · verify: La pantalla muestra el token, el QR lo codifica y regenerar pide confirmación y actualiza el valor mostrado.
- [ ] t4 Verificación final (dep: t2, t3) · verify: Pasan las suites de test del repo afectado y un segundo dispositivo se empareja por LAN escaneando el QR.

## 5. Revisión
- [ ] Revisar los cambios
