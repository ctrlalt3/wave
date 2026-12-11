# Cliente que descubra _waveagent._tcp por Bonjour y se autentique con token

Tipo: Función · severidad 20 · ocurrencias 1

## Descripción
Ampliar el cliente/tooling del AgentServer (el de b462fbf8, si existe) para que encuentre el servicio `_waveagent._tcp` en la LAN, envíe `{"cmd":"auth","token":…}` y reutilice los comandos actuales. Depende de 81013503.
