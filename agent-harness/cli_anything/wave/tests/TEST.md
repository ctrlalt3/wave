# TEST.md — cli-anything-wave

## Parte 1 — Plan (escrito antes del código de tests)

### Backend bajo prueba
El Flask real de Wave (`app.py`), arrancado en un **subproceso** con el Python de `.venv` del repo, en un puerto libre y con
`WAVE_BASE_DIR`, `WAVE_LIBRARY_DB`, `WAVE_AUTH_DB` temporales, `WAVE_AUTH_ENFORCE=1`, `WAVE_SYNC_BACKGROUND=0`, `REMOTE_TOKEN` de prueba y
`HOME` temporal. No se toca la biblioteca, `library.db`, `wave_auth.db` ni `remote_token.txt` reales. Sin red: nada de descargas reales.
La biblioteca de prueba se siembra con WAV mínimos generados con el módulo `wave` de la stdlib.

### Inventario previsto
- `test_core.py`: ~35 tests planificados (salieron 60: cada escritura se parametriza con `--dry-run`)
- `test_full_e2e.py`: ~25 tests planificados (salieron 39, incluye `TestCLISubprocess` con `_resolve_cli`)

### Plan de tests unitarios (`test_core.py`)
| Módulo | Qué se prueba | Casos borde | Nº |
|---|---|---|---|
| `core/config.py` | resolución de URL (flag > `WAVE_URL` > config > defecto) y token (`WAVE_TOKEN` > config); guardado 0600 y directorio 0700; borrado del token | config corrupta, sin config, token de entorno | 8 |
| `core/client.py` | cabecera `Authorization: Bearer`, mapeo de errores (401, 404, 400, 409, 429), `--dry-run` sin red, JSON y no-JSON | servidor caído → `ServerUnreachable` con la orden de arranque; el token nunca aparece en errores ni en el plan dry-run | 10 |
| `core/db.py` | lectura de SQLite en modo solo lectura | DB inexistente; intento de escritura falla | 4 |
| `utils/wave_backend.py` | localiza el repo y el comando de arranque | repo no encontrado | 3 |
| CLI (CliRunner) | `--help`, `--json`, `--dry-run` en todas las escrituras (no hacen petición), `auth status` sin token, error legible sin servidor | token jamás impreso | 10 |

### Plan E2E (`test_full_e2e.py`, servidor temporal real)
Workflows:
1. **Enrolamiento**: el código se genera con `AuthStore.new_code` sobre la DB temporal; `auth enroll` lo canjea, guarda el token (0600), `auth status` autenticado, código reutilizado → error `invalid_code`, token inválido → 401 y pista de enrolar.
2. **Explorar biblioteca**: `folders list`, `folders tracks`, `library all`, `library index`, `library changes`, `metadata get/batch`, `library db-stats` (SQLite solo lectura) con 2 carpetas y 3 WAV sembrados. Se verifica que el JSON refleja los archivos reales.
3. **Playlists**: crear con pistas → listar → mostrar → añadir/quitar → renombrar → borrar → comprobar que desaparece y que `--dry-run` no cambia nada.
4. **Likes y reproducciones**: like/unlike con verificación en `library likes`, `library played` incrementa `stats`.
5. **Fuentes**: `sources add` con URL de SoundCloud ficticia (solo se guarda, no se descarga), `sources set --interval`, `sources list`, `sources remove`; URL no SoundCloud → error 400.
6. **Descargas sin red**: `download start` con URL no válida → error claro; `download info`; `jobs status` de un id inexistente → 404; `--dry-run` de `download start`.
7. **Sesión**: `sessions mkdir sesion/prueba`, `sessions list`, `sessions history`.
8. **Party y remote**: crear sala, announce, poll, set-mode, active, leave; `remote poll`; `remote play` con `X-Remote-Token` de prueba.
9. **Server**: `server status` OK; con URL a puerto cerrado → exit 1 y orden de arranque en la salida.
10. **Subproceso instalado** (`TestCLISubprocess`, `_resolve_cli("cli-anything-wave")`, sin `cwd`): `--help`, `--json server status`, flujo enroll → playlist create/delete → JSON parseable; el token nunca aparece en stdout/stderr.

### Verificaciones de salida
- JSON parseable en cada comando con `--json`.
- Estado verificado contra el servidor (segunda consulta), no solo por el código de salida.
- El token de dispositivo no aparece en ninguna salida; `config.json` tiene modo `0600`.
- Los archivos de la biblioteca real y `~/.config/cli-anything-wave` del usuario no se tocan (`CLI_ANYTHING_WAVE_CONFIG_DIR` temporal).

## Parte 2 — Resultados

Comando: `CLI_ANYTHING_FORCE_INSTALLED=1 python3 -m pytest cli_anything/wave/tests/ -v --tb=no` (comando instalado: `~/.local/bin/cli-anything-wave`, instalado con `uv tool install --editable`).

```
collected 99 items

cli_anything/wave/tests/test_core.py::TestConfig::test_defaults PASSED   [  1%]
cli_anything/wave/tests/test_core.py::TestConfig::test_url_precedence PASSED [  2%]
cli_anything/wave/tests/test_core.py::TestConfig::test_token_precedence PASSED [  3%]
cli_anything/wave/tests/test_core.py::TestConfig::test_permissions PASSED [  4%]
cli_anything/wave/tests/test_core.py::TestConfig::test_clear_token_keeps_url PASSED [  5%]
cli_anything/wave/tests/test_core.py::TestConfig::test_corrupt_config_is_empty PASSED [  6%]
cli_anything/wave/tests/test_core.py::TestConfig::test_non_dict_config_is_empty PASSED [  7%]
cli_anything/wave/tests/test_core.py::TestConfig::test_save_leaves_no_tmp PASSED [  8%]
cli_anything/wave/tests/test_core.py::TestClient::test_headers_bearer_and_remote PASSED [  9%]
cli_anything/wave/tests/test_core.py::TestClient::test_dry_run_makes_no_request_and_hides_token PASSED [ 10%]
cli_anything/wave/tests/test_core.py::TestClient::test_unreachable_has_start_command PASSED [ 11%]
cli_anything/wave/tests/test_core.py::TestClient::test_error_dict_omits_none PASSED [ 12%]
cli_anything/wave/tests/test_core.py::TestClient::test_401_without_token PASSED [ 13%]
cli_anything/wave/tests/test_core.py::TestClient::test_bad_token_is_401_and_not_leaked PASSED [ 14%]
cli_anything/wave/tests/test_core.py::TestClient::test_404_maps_server_error PASSED [ 15%]
cli_anything/wave/tests/test_core.py::TestClient::test_400_enroll_invalid_code PASSED [ 16%]
cli_anything/wave/tests/test_core.py::TestClient::test_health_is_public PASSED [ 17%]
cli_anything/wave/tests/test_core.py::TestClient::test_non_json_body PASSED [ 18%]
cli_anything/wave/tests/test_core.py::TestDb::test_stats PASSED          [ 19%]
cli_anything/wave/tests/test_core.py::TestDb::test_missing_db PASSED     [ 20%]
cli_anything/wave/tests/test_core.py::TestDb::test_connection_is_read_only PASSED [ 21%]
cli_anything/wave/tests/test_core.py::TestDb::test_default_path_env PASSED [ 22%]
cli_anything/wave/tests/test_core.py::TestBackend::test_finds_repo PASSED [ 23%]
cli_anything/wave/tests/test_core.py::TestBackend::test_start_command_mentions_app PASSED [ 24%]
cli_anything/wave/tests/test_core.py::TestBackend::test_repo_env_override_invalid_falls_back PASSED [ 25%]
cli_anything/wave/tests/test_core.py::TestCLI::test_help_lists_groups PASSED [ 26%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[auth enroll] PASSED [ 27%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[auth logout] PASSED [ 28%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[auth new-code] PASSED [ 29%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[auth revoke] PASSED [ 30%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[library like] PASSED [ 31%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[library played] PASSED [ 32%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[sources add] PASSED [ 33%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[sources set] PASSED [ 34%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[sources remove] PASSED [ 35%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[sources sync] PASSED [ 36%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[playlists create] PASSED [ 37%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[playlists rename] PASSED [ 38%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[playlists set-tracks] PASSED [ 39%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[playlists add] PASSED [ 40%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[playlists remove] PASSED [ 41%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[playlists delete] PASSED [ 42%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[download start] PASSED [ 43%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[sessions mkdir] PASSED [ 44%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[sessions restore] PASSED [ 45%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[remote play] PASSED [ 46%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[party create] PASSED [ 47%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[party sync] PASSED [ 48%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[party request] PASSED [ 49%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[party set-mode] PASSED [ 50%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[party announce] PASSED [ 51%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_sends_nothing[party leave] PASSED [ 52%]
cli_anything/wave/tests/test_core.py::TestCLI::test_unreachable_json_error PASSED [ 53%]
cli_anything/wave/tests/test_core.py::TestCLI::test_unreachable_human_error PASSED [ 54%]
cli_anything/wave/tests/test_core.py::TestCLI::test_auth_status_without_token PASSED [ 55%]
cli_anything/wave/tests/test_core.py::TestCLI::test_remote_play_requires_remote_token PASSED [ 56%]
cli_anything/wave/tests/test_core.py::TestCLI::test_sources_set_needs_option PASSED [ 57%]
cli_anything/wave/tests/test_core.py::TestCLI::test_db_stats_missing_json_error PASSED [ 58%]
cli_anything/wave/tests/test_core.py::TestCLI::test_dry_run_output_never_has_token PASSED [ 59%]
cli_anything/wave/tests/test_core.py::TestCLI::test_version PASSED       [ 60%]
cli_anything/wave/tests/test_full_e2e.py::TestEnroll::test_enroll_flow PASSED [ 61%]
cli_anything/wave/tests/test_full_e2e.py::TestEnroll::test_code_is_single_use_and_dry_run_keeps_it PASSED [ 62%]
cli_anything/wave/tests/test_full_e2e.py::TestEnroll::test_commands_need_token PASSED [ 63%]
cli_anything/wave/tests/test_full_e2e.py::TestEnroll::test_revoked_device_is_rejected PASSED [ 64%]
cli_anything/wave/tests/test_full_e2e.py::TestEnroll::test_logout_removes_token PASSED [ 65%]
cli_anything/wave/tests/test_full_e2e.py::TestEnroll::test_wave_token_env_overrides_config PASSED [ 66%]
cli_anything/wave/tests/test_full_e2e.py::TestLibrary::test_folders_and_tracks PASSED [ 67%]
cli_anything/wave/tests/test_full_e2e.py::TestLibrary::test_unknown_folder PASSED [ 68%]
cli_anything/wave/tests/test_full_e2e.py::TestLibrary::test_library_all_and_sizes_match_disk PASSED [ 69%]
cli_anything/wave/tests/test_full_e2e.py::TestLibrary::test_index_by_hash_and_type_filter PASSED [ 70%]
cli_anything/wave/tests/test_full_e2e.py::TestLibrary::test_changes_cursor PASSED [ 71%]
cli_anything/wave/tests/test_full_e2e.py::TestLibrary::test_metadata_get_and_batch PASSED [ 72%]
cli_anything/wave/tests/test_full_e2e.py::TestLibrary::test_db_stats_reads_sqlite_read_only PASSED [ 73%]
cli_anything/wave/tests/test_full_e2e.py::TestLibrary::test_likes_and_plays PASSED [ 74%]
cli_anything/wave/tests/test_full_e2e.py::TestPlaylists::test_full_lifecycle PASSED [ 75%]
cli_anything/wave/tests/test_full_e2e.py::TestPlaylists::test_dry_run_create_leaves_nothing PASSED [ 76%]
cli_anything/wave/tests/test_full_e2e.py::TestPlaylists::test_create_requires_name PASSED [ 77%]
cli_anything/wave/tests/test_full_e2e.py::TestSourcesAndDownloads::test_source_lifecycle PASSED [ 78%]
cli_anything/wave/tests/test_full_e2e.py::TestSourcesAndDownloads::test_source_rejects_non_soundcloud PASSED [ 79%]
cli_anything/wave/tests/test_full_e2e.py::TestSourcesAndDownloads::test_source_unknown_folder PASSED [ 80%]
cli_anything/wave/tests/test_full_e2e.py::TestSourcesAndDownloads::test_invalid_interval PASSED [ 81%]
cli_anything/wave/tests/test_full_e2e.py::TestSourcesAndDownloads::test_download_rejects_bad_url_without_network PASSED [ 82%]
cli_anything/wave/tests/test_full_e2e.py::TestSourcesAndDownloads::test_download_info_counts_existing PASSED [ 83%]
cli_anything/wave/tests/test_full_e2e.py::TestSourcesAndDownloads::test_unknown_job PASSED [ 84%]
cli_anything/wave/tests/test_full_e2e.py::TestSourcesAndDownloads::test_download_dry_run PASSED [ 85%]
cli_anything/wave/tests/test_full_e2e.py::TestSessionRemoteParty::test_session_folder_listing_history PASSED [ 86%]
cli_anything/wave/tests/test_full_e2e.py::TestSessionRemoteParty::test_session_restore_unknown_event PASSED [ 87%]
cli_anything/wave/tests/test_full_e2e.py::TestSessionRemoteParty::test_remote_play_and_poll PASSED [ 88%]
cli_anything/wave/tests/test_full_e2e.py::TestSessionRemoteParty::test_remote_play_wrong_token PASSED [ 89%]
cli_anything/wave/tests/test_full_e2e.py::TestSessionRemoteParty::test_party_roundtrip PASSED [ 90%]
cli_anything/wave/tests/test_full_e2e.py::TestSessionRemoteParty::test_events_disabled PASSED [ 91%]
cli_anything/wave/tests/test_full_e2e.py::TestServer::test_status_ok PASSED [ 92%]
cli_anything/wave/tests/test_full_e2e.py::TestServer::test_status_without_token PASSED [ 93%]
cli_anything/wave/tests/test_full_e2e.py::TestServer::test_down_server_gives_start_command PASSED [ 94%]
cli_anything/wave/tests/test_full_e2e.py::TestCLISubprocess::test_help PASSED [ 95%]
cli_anything/wave/tests/test_full_e2e.py::TestCLISubprocess::test_server_status_json PASSED [ 96%]
cli_anything/wave/tests/test_full_e2e.py::TestCLISubprocess::test_down_server_exit_code_and_hint PASSED [ 97%]
cli_anything/wave/tests/test_full_e2e.py::TestCLISubprocess::test_workflow_enroll_playlist_never_prints_token PASSED [ 98%]
cli_anything/wave/tests/test_full_e2e.py::TestCLISubprocess::test_repl_is_default_and_quits PASSED [100%]

============================== 99 passed in 2.74s ==============================
```

### Resumen
- 99 tests, 99 pasan (100 %), ~3 s.
- Contra el Flask real del repo en subproceso, con `WAVE_BASE_DIR`, `WAVE_LIBRARY_DB`, `WAVE_AUTH_DB` y `HOME` temporales; el código de enrolamiento sale de `python3 auth.py new-code`, como en uso real.

### Notas de cobertura y huecos
- El servidor limita `/api/auth/enroll` a 10 intentos por minuto: los tests comparten un único dispositivo enrolado por sesión y solo enrolan aparte donde hace falta (revocación, flujo, subproceso).
- La biblioteca de prueba son WAV generados: `/api/folder/<n>/tracks` y `/api/metadata` solo leen ID3 de MP3, así que `duration` sale 0 y no hay carátula. No se prueban carátulas ni MP3.
- El índice (`/api/library/index`) se rellena ejecutando `library_db.run_cycle` antes de arrancar el servidor (el worker de fondo está desactivado en los tests).
- Sin cobertura (requieren red o cuentas reales): `download start` válido, `jobs status --wait` con descarga real, `sources sync`, enlaces Spotify/Beatport.
- Sin cobertura (fuera de alcance): `/api/uploads`, `/api/sync/push`, `/api/relay/*`, `folder/<n>/zip`.
