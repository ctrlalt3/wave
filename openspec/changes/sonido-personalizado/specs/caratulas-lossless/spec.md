## ADDED Requirements

### Requirement: Carátula embebida en archivos sin pérdida
Wave SHALL mostrar la carátula embebida de archivos FLAC y WAV en desktop, iOS y la biblioteca del servidor.

#### Scenario: FLAC con carátula
- **WHEN** una pista FLAC con bloque PICTURE aparece en la biblioteca o en el reproductor
- **THEN** se muestra su carátula

#### Scenario: Sin carátula embebida
- **WHEN** el archivo no tiene imagen
- **THEN** se muestra el icono por defecto sin errores
