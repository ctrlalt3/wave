# MCP completo de wave con sesión de agente independiente de la interfaz

Tipo: Función · severidad 20 · ocurrencias 1
App: wave

## Descripción
Objetivo: que un agente (Claude Code u otro cliente MCP) pueda usar wave entero por MCP sin mover la interfaz de la persona.

1. Cobertura. Si wave no tiene servidor MCP, créalo. Si ya lo tiene, haz inventario de lo que la app sabe hacer (acciones de menú, vistas y comandos) y añade herramientas para lo que falte. Cada herramienta lleva nombre, descripción y esquema claros.
2. Sesión independiente (lo más importante). Cuando un agente usa el MCP, la ventana, la pestaña, la selección, el foco y el scroll de la persona no cambian. El agente trabaja en su propio estado: una ventana o un contexto aparte, fuera de pantalla o sin traer al frente, con su propia navegación. Nada de activar la app, enfocar ventanas ni cambiar la ruta o selección visibles. Las lecturas del estado de la persona son de solo lectura.
3. Los datos son los mismos: lo que el agente crea o modifica se ve en la interfaz de la persona como cualquier otro cambio, pero sin moverla.
4. Comprobación: test o guion que ejecuta varias herramientas mientras se mide que la ventana de la persona no cambia de ruta ni de foco.
Contexto: desktop/mcp ya tiene wave_snapshot, wave_click, wave_type, wave_eval y wave_wait, y actúan sobre la BrowserWindow real (focus y clics de la persona). Hace falta una ventana o webContents oculto propio del agente. iOS: solo si es razonable en el simulador; si no, apártalo a otro ticket.
Fuera de alcance: exponer el MCP fuera de la máquina (solo local) y tocar repos compartidos salvo que sea imprescindible (si lo es, apártalo a otro ticket).
