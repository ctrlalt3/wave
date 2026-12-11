# Spec Delta

## Purpose

Permitir que los builds de Release del iPhone envíen informes de errores solo si la persona lo activa.

## ADDED Requirements

### Requirement: Opt-in reporting on iOS Release
The iOS app SHALL keep error reporting off by default, SHALL send reports to the relay of the configured Wave server only after the user enables it and provides the relay token, SHALL store that token in the Keychain and never in the app bundle, and SHALL delete the token and the pending queue when the user disables it.

#### Scenario: Default state
- **WHEN** a Release build runs and the user has not enabled reporting
- **THEN** no error is captured and no relay request is made

#### Scenario: User enables reporting
- **WHEN** the user pastes the relay token and turns the setting on
- **THEN** the token is saved in the Keychain and queued errors are posted to `<server>/api/relay/errors` with `X-Relay-Token`

#### Scenario: User disables reporting
- **WHEN** the user turns the setting off
- **THEN** the Keychain token and the pending queue are deleted

#### Scenario: Release bundle
- **WHEN** the Release `Info.plist` is inspected
- **THEN** `RELAY_TOKEN` and `WAVE_RELAY_URL` are empty

### Requirement: Updates notices share the opt-in
The iOS app SHALL fetch `/api/relay/updates` and acknowledge the received ids only while reporting is enabled.

#### Scenario: Reporting off
- **WHEN** reporting is disabled
- **THEN** no request to `/api/relay/updates` is made
