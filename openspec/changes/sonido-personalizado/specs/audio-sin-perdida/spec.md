## ADDED Requirements

### Requirement: Reproducción sin pérdida
La app SHALL reproducir WAV y FLAC, incluidos 24 bit / 96 kHz, desde el archivo original sin transcodificarlo.

#### Scenario: Con ecualizador
- **WHEN** se reproduce un FLAC con el perfil activo
- **THEN** suena ecualizado y el archivo no se modifica

#### Scenario: Ecualizador apagado desde el inicio
- **WHEN** nunca se ha activado el ecualizador
- **THEN** el audio sigue la ruta de reproducción sin procesado
