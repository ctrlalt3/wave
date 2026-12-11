# Configura mi Claude

> **Cómo usarlo:** abre Claude Code, arrastra este archivo al chat y escribe: `Sigue estas instrucciones`.

---

## Instrucciones para Claude

Deja este ordenador configurado como se describe aquí. Háblale claro a la usuaria, sin dar por hecho que conoce términos técnicos.

Reglas:
- Antes de instalar, enséñale la lista de lo que vas a instalar y pide un sí.
- No sobrescribas nada que ya exista sin enseñárselo y preguntar.
- Las claves e inicios de sesión los pone ella.
- Si un comando falla, mira su `--help` o su repositorio oficial; no inventes alternativas. Anota lo que no se pueda instalar.

## 1. Guarda el CLAUDE.md

Escribe esto **tal cual** en `~/.claude/CLAUDE.md`:

````markdown
# Preferencias globales

- Responde en español, directo y conciso; sin resúmenes de lo ya hecho.
- Docs de librerías/APIs: usa el skill `find-docs` (ctx7), no búsqueda web ni memoria.
- Confirma antes de acciones difíciles de revertir (push, borrados, publicar).
- Convenciones de un proyecto van en su CLAUDE.md, no aquí.

## Diseño de UI / interfaces
- Para cualquier trabajo de UI (diseñar, rediseñar, auditar, pulir): invoca el skill `impeccable`.
- Para componentes nuevos o inspiración, usa el MCP `magic` (21st.dev).
- Complementa con `ui-ux-pro-max` (decisiones de UI/UX) y `emil-design-eng` (detalle, animación y feel).
- Todo texto visible de la interfaz (labels, avisos, vacíos, onboarding) pasa por `humanizer` antes de darlo por bueno.
- No leas archivos de referencia de skills ni listados completos de componentes salvo que sea 100% necesario o el usuario lo pida; carga solo lo que la tarea requiere.

## Escribir código
- Al escribir código aplica `ponytail` (cambio mínimo) y `unslop`.
- Al terminar, revisa el resultado con `egm-review` (elephant-goldfish).

## Contexto por proyecto
- Cada proyecto usa `openspec` para specs y cambios (skills `openspec-*`).
- Cada proyecto usa `graphify` como mapa del código: consulta `graphify-out/` (GRAPH_REPORT.md, `graphify query/explain/path`) antes de explorar archivos a ciegas.
- Hooks `Stop` y `SubagentStop` ejecutan `graphify update .` al terminar cada respuesta y cada subagente, solo en proyectos con `graphify-out/`. Para activarlo en uno nuevo: `graphify update .` una vez.

## Orquestación (siempre, en cualquier proyecto)
Ante cualquier plan o trabajo de varias fases, actúa como **orquestador de contexto mínimo** con el skill `/orquestar`: delega cada fase a un subagente de contexto limpio, verifica y avanza. El estado vive en disco: `openspec/changes/<cambio>/tasks.md` (qué falta), `handoff.md` (qué se hizo) y `graphify-out/` (mapa del código). No implementes ni leas mucho código tú mismo.

| Trabajo | Agente | Modelo |
|---|---|---|
| Buscar, leer, localizar código | `Explore` | `haiku` |
| Implementar, tests, refactor | `general-purpose` | `sonnet` |
| Plan de implementación | `Plan` | `sonnet` |
| Revisión final | `egm-review` o `code-review` | `sonnet` |
| Atascado tras 2 intentos | `codex:codex-rescue` | — |

- Consulta `graphify-out/` antes de delegar exploración.
- Lo que se resuelve en pocas llamadas se hace directo, sin agente.
- Cada agente devuelve ≤ 150 palabras y deja el detalle en `handoff.md`; nunca vuelca archivos.
- Cambio largo: tras ~4 fases propón continuar en sesión nueva con `/orquestar`; nada se pierde porque está en disco.
- Sin `Workflow` ni agentes masivos salvo petición expresa. Superpowers no se instala (inflaría el listado de skills).
- No hagas commits sin que el usuario lo pida.
````

## 2. Crea el skill `orquestar`

Escribe esto **tal cual** en `~/.claude/skills/orquestar/SKILL.md`:

````markdown
---
name: orquestar
description: Ejecuta un cambio de openspec fase por fase con subagentes de contexto limpio, dejando el estado en disco (tasks.md + handoff.md) para gastar el mínimo de tokens. Usar cuando el usuario pida "orquestar", "ejecutar el plan", "siguiente fase" o continuar un cambio de openspec.
---

# Orquestar un cambio (contexto mínimo)

Tú solo coordinas. El estado vive en disco, no en tu contexto.

## Proyecto sin openspec o sin graphify
Si falta `openspec/`, propón `openspec init`; si falta `graphify-out/`, propón `graphify update .` una vez. No los crees sin avisar.

## Al empezar (o al retomar en una sesión nueva)
Lee SOLO: `openspec/changes/<cambio>/tasks.md` y `handoff.md` (si existe). No leas código ni proposal salvo que haga falta.
Si el cambio no se indica: `openspec list` y pregunta cuál.

## Bucle por fase (una fase = una sección `## N.` de tasks.md)
1. **Delegar** con `Agent` (contexto nuevo, `model` según tabla de CLAUDE.md). Brief máximo 10 líneas:
   - Cambio y fase (p. ej. `<cambio>`, fase 2).
   - "Lee `tasks.md` (solo tu fase), `handoff.md` y consulta `graphify-out/` antes de abrir archivos."
   - Criterio de hecho = lo que dice cada tarea.
   - Al terminar, el agente DEBE: marcar `[x]` en tasks.md, añadir a `handoff.md` una entrada de ≤ 150 palabras (qué hizo, archivos tocados, decisiones, pendientes) y devolverte solo "hecho/bloqueado + 3 líneas".
2. **Verificar** tú mismo, barato: `git diff --stat` y los comandos de test que indique el CLAUDE.md del proyecto. Si falla: un segundo intento con otro agente nuevo y el error exacto; si falla otra vez, `codex:codex-rescue` o avisar al usuario.
3. **Refrescar mapa**: lo hace un hook al terminar cada subagente (`graphify update .`, solo si el proyecto tiene `graphify-out/`).
4. **Siguiente fase**, sin releer nada de la anterior: el agente siguiente se entera por `handoff.md`.

## Control de contexto
- Nunca pegues salidas largas ni diffs completos en tu contexto.
- Tras ~4 fases o si el contexto se infla, propón al usuario continuar en una sesión nueva: "continúa `<cambio>` con /orquestar". Todo lo necesario ya está en disco.
- Fases independientes (sin archivos compartidos) pueden ir en paralelo; si no, en serie.

## Al terminar todas las fases
Revisión final con `egm-review` (sonnet), luego `/openspec-archive-change`. No hagas commit sin que el usuario lo pida.

## Formato de handoff.md
```
## Fase N — <título> (<fecha>)
Hecho: ...
Archivos: ...
Decisiones: ...
Pendiente/riesgos: ...
```
````

## 3. Instala los skills

Necesitas Node.js. Instálalos de forma global para Claude Code:

```bash
npx skills add pbakaus/impeccable --skill impeccable -g -a claude-code
npx skills add nextlevelbuilder/ui-ux-pro-max-skill --skill ui-ux-pro-max -g -a claude-code
npx skills add emilkowalski/skills --skill emil-design-eng -g -a claude-code
npx skills add blader/humanizer --skill humanizer -g -a claude-code
npx skills add DietrichGebert/ponytail --skill ponytail -g -a claude-code
npx skills add cursor/plugins --skill unslop -g -a claude-code
npx skills add google/elephant-goldfish-model --skill egm-review -g -a claude-code
npx skills add upstash/context7 --skill find-docs -g -a claude-code
npx skills add vercel-labs/skills --skill find-skills -g -a claude-code
```

`egm-review` usa archivos del resto de su repositorio. Si al instalarlo suelto le faltan, instálalo como plugin siguiendo el README de `google/elephant-goldfish-model`.

## 4. Instala openspec y graphify

```bash
npm install -g @fission-ai/openspec@latest
```

```bash
uv tool install graphifyy
```

```bash
graphify install
```

Si falta `uv`: `brew install uv`.

En cada proyecto de código, una sola vez: `openspec init` y `graphify update .`

## 5. Añade el hook de graphify

Fusiona esto en `~/.claude/settings.json` sin borrar lo que ya haya:

```json
{
  "hooks": {
    "Stop": [
      { "hooks": [ { "type": "command", "timeout": 10, "command": "d=\"${CLAUDE_PROJECT_DIR:-$PWD}\"; [ -d \"$d/graphify-out\" ] && (cd \"$d\" && nohup \"$HOME/.local/bin/graphify\" update . >/dev/null 2>&1 &); exit 0" } ] }
    ],
    "SubagentStop": [
      { "hooks": [ { "type": "command", "timeout": 10, "command": "d=\"${CLAUDE_PROJECT_DIR:-$PWD}\"; [ -d \"$d/graphify-out\" ] && (cd \"$d\" && nohup \"$HOME/.local/bin/graphify\" update . >/dev/null 2>&1 &); exit 0" } ] }
    ]
  }
}
```

## 6. Opcionales (pregunta primero)

- **MCP `magic`** (componentes de interfaz): necesita una clave propia de https://21st.dev/mcp
- **Plugin Codex** (segunda opinión cuando algo se atasca): necesita cuenta de OpenAI. `/plugin marketplace add openai/codex-plugin-cc` y luego `/plugin install codex@openai-codex`. Si no lo quiere, quita su fila de la tabla del CLAUDE.md.

## 7. Adáptalo a ella

Pregúntale, de una en una: cómo quiere que la llames, a qué se dedica, y qué tres tareas quiere que le facilites. Añade al final del CLAUDE.md una sección `## Sobre mí` con las respuestas, sin tocar el resto. Recomiéndale como mucho tres herramientas más para esas tareas.

## 8. Comprueba

Verifica que los skills aparecen, que `openspec --version` y `graphify --help` responden y que el JSON de `settings.json` es válido. Dile en pocas líneas qué quedó instalado y qué falta, y pídele que reinicie Claude Code.
