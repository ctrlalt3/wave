# Spec Delta

## Purpose

Desplegar el relay de reportes de Wave en `tulopetas.duckdns.org` con autenticación, límites de tamaño y frecuencia, y borrado de cada reporte tras su recogida.

## ADDED Requirements

### Requirement: Relay authentication
The relay SHALL require both a valid `Authorization: Bearer` device token and a matching `X-Relay-Token` header on `/api/relay/errors` and its ack route. The relay SHALL reject requests missing either credential before reading the body.

#### Scenario: Request without device token
- **WHEN** a client calls `POST /api/relay/errors` without `Authorization`
- **THEN** the server responds `401` and stores nothing

#### Scenario: Request with wrong relay token
- **WHEN** a client sends a valid device token but an incorrect `X-Relay-Token`
- **THEN** the server responds `401` and stores nothing

### Requirement: Body size limit
The relay SHALL reject any report body of 256 KB or more with `413`, enforced by nginx (`client_max_body_size 256k`) on both public routes and by the application as a second line.

#### Scenario: Oversized report
- **WHEN** a client posts a body of 256 KB or more to `/api/relay/errors`
- **THEN** nginx responds `413` and the application receives no body

### Requirement: Request rate limit
The relay SHALL limit each client IP to 30 requests per minute with a burst of 20, enforced by nginx `limit_req` with `limit_req_status 429`. Requests above the limit SHALL receive `429` without reaching the application.

#### Scenario: Burst above the limit
- **WHEN** a single IP sends more than 20 requests in quick succession beyond the 30 per minute rate
- **THEN** the excess requests receive `429` and are not stored

#### Scenario: Capacity limit
- **WHEN** the queue already holds 200 items or 8 MB
- **THEN** the application responds `429` on new posts

### Requirement: Delete on pickup
The relay MUST delete each report once the desktop client acknowledges it. A peek (`GET`) SHALL NOT remove the report; only the ack SHALL remove it.

#### Scenario: Peek then ack
- **WHEN** desktop peeks a report and then acks it
- **THEN** the next peek returns no report for that item

#### Scenario: Peek without ack
- **WHEN** desktop peeks a report and does not ack it
- **THEN** the report remains available for the next peek

### Requirement: Safe rollout
The deployment SHALL copy the current server configuration to `~/wave-backup-relay-<timestamp>` before changing anything, and SHALL restore that copy when rollback is requested. Relay secrets SHALL live only in `/etc/wave/relay.env` with mode `0600`, loaded through a systemd drop-in, and SHALL NOT appear in the repository.

#### Scenario: Dry run
- **WHEN** `deploy/relay/deploy.sh --dry-run` runs locally
- **THEN** it lists every step and performs no `sudo` call and no write

#### Scenario: Rollback
- **WHEN** rollback is requested after a failed deploy
- **THEN** the backup copy is restored and nginx and systemd are reloaded

### Requirement: Phone outside the LAN reaches Equipos
The end-to-end check SHALL verify that an iPhone outside the local network sends a suggestion through the public relay and that it appears in Equipos while the Mac is on. `/v1/updates` and its ack are local to the Mac on `127.0.0.1:47821` and are not deployed.

#### Scenario: Suggestion from outside the LAN
- **WHEN** an iPhone on cellular data sends a suggestion while the Mac is on
- **THEN** the suggestion appears in Equipos and is removed from the relay after pickup
