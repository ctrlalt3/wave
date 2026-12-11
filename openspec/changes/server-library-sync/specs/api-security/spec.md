# Spec Delta

## Purpose

Proteger la API del servidor Wave con identidad por dispositivo y rutas seguras antes de exponer la sincronización.

## ADDED Requirements

### Requirement: Per-device token authentication
The server SHALL require a valid `Authorization: Bearer` device token on every route except the health check and the static page, and SHALL store only a hash of each token, comparing it in constant time. Tokens SHALL NOT be accepted in the query string.

#### Scenario: Request without token
- **WHEN** a client calls `GET /api/sync/changes` with no token and enforcement is on
- **THEN** the server responds `401` and returns no data

#### Scenario: Revoked device
- **WHEN** a device token is revoked
- **THEN** its next request fails with `401` while other devices keep working

### Requirement: One-time enrollment code
The server SHALL enroll a new device only with a single-use code valid for at most 10 minutes, generated on the server or by an already authorized device, and SHALL return the device token only once.

#### Scenario: Reusing a code
- **WHEN** a code that already enrolled a device is submitted again
- **THEN** the server rejects it and creates no device

#### Scenario: Expired code
- **WHEN** a code is submitted after 10 minutes
- **THEN** the server rejects it

### Requirement: Grace period for legacy clients
The server SHALL support a `WAVE_AUTH_ENFORCE` flag; while it is `0` the server SHALL accept legacy requests without a token, SHALL log them as legacy, and SHALL report the legacy-client count in the health response.

#### Scenario: Legacy client during grace
- **WHEN** enforcement is `0` and an old client calls `GET /api/likes` without a token
- **THEN** the request succeeds and is counted as legacy

### Requirement: Safe library paths
The server MUST resolve every client-supplied path through one helper that rejects `.`/`..` segments, hidden segments and null bytes, normalizes to NFC, and requires the resolved path to be inside the library directory.

#### Scenario: Traversal in file download
- **WHEN** a client requests `/api/file/../.env`
- **THEN** the server responds `400` or `404` and never reads `.env`

#### Scenario: Folder name traversal
- **WHEN** a folder name of `..` is sent to a download or playlist endpoint
- **THEN** the server rejects it before touching the filesystem

#### Scenario: Sibling directory prefix
- **WHEN** a path resolves to `downloads-evil/` next to `downloads/`
- **THEN** the server rejects it

### Requirement: SoundCloud URL validation
The server SHALL accept only `https` URLs whose hostname is exactly a SoundCloud host, and SHALL NOT follow redirects to other hosts.

#### Scenario: SSRF attempt
- **WHEN** `/api/download` receives `http://169.254.169.254/?x=on.soundcloud.com`
- **THEN** the server rejects it without making any request

### Requirement: Restricted origins and real client address
The server SHALL NOT allow cross-origin requests unless the origin is configured, and SHALL use the proxy-forwarded client address only from the local reverse proxy.

#### Scenario: Foreign web origin
- **WHEN** a browser page from another origin calls the API
- **THEN** the response carries no permissive CORS headers

### Requirement: Secure transport and secret storage in clients
The Mac and iOS apps SHALL refuse `http:` server URLs except for `localhost`, loopback and private-network hosts, and SHALL store the device token in the macOS `safeStorage` and the iOS Keychain respectively, never in plain-text settings.

#### Scenario: Public host over HTTP
- **WHEN** the user enters `http://example.com` as server
- **THEN** the app rejects it with an explanation

#### Scenario: Token storage
- **WHEN** a device is enrolled
- **THEN** the token is readable only from the Keychain or `safeStorage`, not from `settings.json` or `UserDefaults`
