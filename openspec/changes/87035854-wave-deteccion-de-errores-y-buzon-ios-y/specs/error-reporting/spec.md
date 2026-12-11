# Spec Delta

## Purpose

Enviar a Astral los errores de Wave (desktop e iOS) de forma segura, con cola local acotada, y mostrar en desktop el aviso de mejoras de `/v1/updates`.

## ADDED Requirements

### Requirement: Desktop error reporter
The desktop app SHALL capture errors from the main and renderer processes, SHALL pass each one through `redact()` before writing it to a local queue under `userData`, and SHALL send it to `127.0.0.1:47821` only when `ASTRAL_TOKEN` is available.

#### Scenario: Error with a bearer token
- **WHEN** a main-process error message contains `Authorization: Bearer xyz`
- **THEN** the queued entry contains `[oculto]` in place of the value and never the raw token

#### Scenario: No channel configured
- **WHEN** the desktop app runs without `ASTRAL_TOKEN`
- **THEN** no error is captured or queued

#### Scenario: Isolated debug session
- **WHEN** a session is started by `wave-debug` without `WAVE_MCP_REAL_SERVICES=1`
- **THEN** `ASTRAL_TOKEN`, `RELAY_TOKEN` and `WAVE_RELAY_URL` are removed from the app environment and the error stays in the queue without being sent

### Requirement: iOS error reporter
The iOS app SHALL keep errors in an on-disk queue, SHALL redact them with the same rules as the desktop before enqueueing, and SHALL send directly to Astral only in `#if DEBUG` builds.

#### Scenario: Release build
- **WHEN** the app runs a Release configuration
- **THEN** the app SHALL NOT capture errors into the queue unless it has a relay channel, and SHALL NOT send them to Astral

#### Scenario: Queue limit
- **WHEN** the queue holds 100 items or 1 MB
- **THEN** the oldest items are dropped and the entries older than 7 days are purged

### Requirement: Relay endpoint
The Wave server SHALL expose a relay for error payloads that requires both an `Authorization: Bearer` device token and an `X-Relay-Token` header, compared with `hmac.compare_digest`, on POST, GET and ack routes. The relay MUST NOT be exempt from `register_auth`.

#### Scenario: Missing device token
- **WHEN** a request carries only `X-Relay-Token` and enforcement is on
- **THEN** the server responds `401`

#### Scenario: Relay not configured
- **WHEN** `RELAY_TOKEN` is not defined
- **THEN** every relay route responds `404`, even when the Bearer token is valid

#### Scenario: Oversized item
- **WHEN** an item is larger than 256 KB
- **THEN** the server responds `413` and stores nothing

#### Scenario: Missing required fields
- **WHEN** a POST has no `message` or no `title`
- **THEN** the server responds `400` and stores nothing

#### Scenario: Capacity reached
- **WHEN** the relay holds 200 items or 8 MB
- **THEN** the server responds `429`

#### Scenario: Expired items
- **WHEN** an item is older than 7 days
- **THEN** the next write purges it

### Requirement: Peek and ack cycle
The poller SHALL read pending items with GET (peek), SHALL forward each one to `127.0.0.1:47821`, and SHALL ack by id only the items Astral answered with `2xx`, `400` or `413`. Items that fail to forward SHALL remain on the relay for retry.

#### Scenario: Lost ack
- **WHEN** an ack request fails after items were forwarded
- **THEN** the desktop keeps their ids in its local queue and does not forward them again

#### Scenario: Rate limit from Astral
- **WHEN** Astral answers `401` or `429` during a batch
- **THEN** the poller stops the batch and retries later

### Requirement: Desktop poller schedule
The desktop SHALL start the relay poller only when `ASTRAL_TOKEN`, `RELAY_TOKEN` and `WAVE_RELAY_URL` are all set. It SHALL poll once at startup and then every 5 minutes, SHALL back off exponentially up to 30 minutes on `404` or errors without noisy logs, and SHALL stop its timer on `before-quit`.

#### Scenario: Missing variable
- **WHEN** any of the three variables is missing
- **THEN** the poller does not start and makes no request

#### Scenario: Relay returns 404
- **WHEN** the relay answers `404`
- **THEN** the poller backs off and the interval grows up to 30 minutes

### Requirement: Secrets only in Debug or local
Relay and Astral tokens SHALL come from local configuration or the environment, never from the repository or from a Release bundle. The iOS `RELAY_TOKEN` SHALL be injected into `Info.plist` only in Debug, from a local, untracked xcconfig; in Release it SHALL be empty and relay sending SHALL be disabled.

#### Scenario: Release bundle
- **WHEN** the Release `Info.plist` is inspected
- **THEN** it contains no value for `RELAY_TOKEN` or `ASTRAL_TOKEN`

#### Scenario: Repository scan
- **WHEN** a grep runs over the tracked files
- **THEN** no `ASTRAL_TOKEN` or `RELAY_TOKEN` value is found
