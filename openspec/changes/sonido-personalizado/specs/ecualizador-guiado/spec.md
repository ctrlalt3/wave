## ADDED Requirements

### Requirement: Perfil de sonido guiado
La app SHALL crear el perfil de ecualización solo mediante comparaciones A/B, sin pedir valores de frecuencia o ganancia.

#### Scenario: Completar el asistente
- **WHEN** la persona responde todas las comparaciones
- **THEN** se guarda el perfil y se activa

#### Scenario: Abandonar
- **WHEN** cierra el asistente antes de terminar
- **THEN** se conserva el ajuste anterior

### Requirement: Control del perfil
La app SHALL permitir activar, desactivar, repetir y borrar el perfil, y recordarlo entre sesiones.

#### Scenario: Desactivar
- **WHEN** apaga el ecualizador
- **THEN** el audio suena sin cambios de inmediato

### Requirement: Sin distorsión
El ecualizador MUST aplicar un preamp que impida que las ganancias positivas provoquen clipping.

#### Scenario: Realce de graves
- **WHEN** el perfil sube los graves 6 dB
- **THEN** el preamp baja al menos 6 dB
