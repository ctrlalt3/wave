# Tareas — 0f41af68-cliente-que-descubra-waveagent-tcp-por-b

## 1. Análisis
- [x] Analizar el ticket y dejar el plan

## 2. Búsqueda
- [ ] _waveagent._tcp
- [ ] AgentServer
- [ ] "cmd":"auth"
- [ ] NWListener
- [ ] NWBrowser
- [ ] bonjour-service
- [ ] dns-sd
- [ ] b462fbf8
- [ ] 81013503
- [ ] net.createServer
- [ ] createConnection

## 3. Crítica del plan
- [ ] Criticar el plan

## 4. Código
- [ ] t1 Confirmar dependencias y protocolo del AgentServer · openspec/changes/0f41af68-cliente-que-descubra-waveagent-tcp-por-b/handoff.md · verify: handoff.md recoge las rutas del servidor y del cliente y el formato de auth, o deja constancia del bloqueo
- [ ] t2 Descubrimiento de _waveagent._tcp por DNS-SD (dep: t1) · desktop/agent-client/discover.cjs · verify: Un test con el resolver simulado devuelve host y puerto; si no hay ningún servicio, error claro tras el timeout
- [ ] t3 Auth por token y reutilización de comandos (dep: t1) · desktop/agent-client/client.cjs · verify: Un test con servidor TCP falso: con token válido el comando llega; con token inválido se rechaza
- [ ] t4 CLI y tests de integración (dep: t2, t3) · desktop/test/agent-client.test.cjs + desktop/package.json · verify: cd desktop && npm test pasa
- [ ] t5 Verificación final y spec (dep: t1, t2, t3, t4) · openspec/changes/0f41af68-cliente-que-descubra-waveagent-tcp-por-b/tasks.md · verify: npm test en verde; la CLI descubre el servicio, se autentica y ejecuta un comando real

## 5. Revisión
- [ ] Revisar los cambios
