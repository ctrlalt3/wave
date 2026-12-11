# Spec Delta

## Purpose

Encontrar el iPhone del usuario en la red local y establecer una relación de confianza entre Wave para Mac y Wave para iPhone antes de leer o escribir música.

## ADDED Requirements

### Requirement: Discovery on the local network
The Mac app SHALL list every iPhone that has Wave open in «Sincronizar con Mac» on the same local network, showing its device name and Wave version, within 5 seconds of it becoming available.

#### Scenario: iPhone opens sync mode
- **WHEN** the user opens «Sincronizar con Mac» on the iPhone while the Mac app shows the iPhone section
- **THEN** the iPhone appears in the list within 5 seconds

#### Scenario: iPhone leaves
- **WHEN** the iPhone closes Wave or leaves the network
- **THEN** it is shown as disconnected within 10 seconds and any running sync stops safely

### Requirement: One-time pairing code
The system SHALL require a 6-digit code shown on the iPhone to be entered on the Mac before the first connection, SHALL expire the code after 2 minutes or 5 wrong attempts, and SHALL remember the pairing on both devices afterwards.

#### Scenario: Correct code
- **WHEN** the user types the code shown on the iPhone into the Mac
- **THEN** both devices show the pairing as completed and later connections need no code

#### Scenario: Too many wrong codes
- **WHEN** a wrong code is entered 5 times
- **THEN** the iPhone generates a new code and rejects the previous one

### Requirement: Only paired Macs access the library
The iPhone SHALL reject every request to read or write its library that does not come from a paired Mac, and the user SHALL be able to remove a pairing from either device.

#### Scenario: Unpaired request
- **WHEN** a device that is not paired requests the song list
- **THEN** the iPhone rejects it and exposes no library data

#### Scenario: Removing a pairing
- **WHEN** the user removes the Mac from the iPhone's paired list
- **THEN** that Mac can no longer read or write until it is paired again
