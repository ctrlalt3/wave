# Spec Delta

## Purpose
Define la identidad visual de Wave en iOS para que se reconozca como una app propia sin perder las convenciones del sistema.

## ADDED Requirements

### Requirement: Identidad visual propia
La app SHALL aplicar una paleta, una jerarquía tipográfica y componentes propios de forma coherente en todas las secciones, en modo claro y oscuro.

#### Scenario: Cambio de modo
- **WHEN** el sistema pasa de claro a oscuro
- **THEN** todas las secciones mantienen la identidad y el texto sigue legible

### Requirement: Accesibilidad
La app MUST respetar Dynamic Type y mantener un contraste mínimo de 4.5:1 en el texto normal.

#### Scenario: Texto grande
- **WHEN** el usuario aumenta el tamaño de texto del sistema
- **THEN** el contenido crece sin cortarse ni solaparse
