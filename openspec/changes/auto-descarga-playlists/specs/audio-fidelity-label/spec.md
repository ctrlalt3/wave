# Spec Delta

## Purpose

Distinguir a simple vista las canciones guardadas en formato sin pérdida (WAV y FLAC).

## ADDED Requirements

### Requirement: Audio Fidelity label
The Mac and iOS apps SHALL show a visible «Audio Fidelity» label on every song row whose file extension is `.wav` or `.flac`, ignoring case, in both normal and advanced views. Other formats MUST NOT show it. The label MUST be exposed to screen readers and MUST NOT hide the song title.

#### Scenario: FLAC in the library
- **WHEN** a list contains `tema.FLAC`
- **THEN** its row shows «Audio Fidelity»

#### Scenario: MP3
- **WHEN** a list contains `tema.mp3`
- **THEN** its row shows no label

#### Scenario: Large text on iPhone
- **WHEN** the iPhone uses an accessibility text size
- **THEN** the title and the label are both readable
