# harmonic-export Specification

## Purpose

Analizar y exportar son acciones separadas: analizar nunca escribe en Rekordbox, Engine DJ ni crea archivos.

## Requirements

### Requirement: Analysis does not export
The system SHALL only compute and store analysis results when analysing, and SHALL NOT create AIFF files, Rekordbox XML or Engine DJ entries unless the user confirms an export.

#### Scenario: Analysing after a download
- **WHEN** songs are analysed automatically after a download
- **THEN** no file is created and Rekordbox and Engine DJ are untouched

### Requirement: Explicit export
The system SHALL offer an «Exportar…» action that opens a panel to choose the targets (AIFF copies, Rekordbox XML, Engine DJ), with only AIFF selected by default, and SHALL export only the analysed songs in scope.

#### Scenario: Export only Rekordbox XML
- **WHEN** the user selects only «XML para Rekordbox» and confirms
- **THEN** only the XML is written and no AIFF is created
