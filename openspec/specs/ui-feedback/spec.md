# ui-feedback Specification

## Purpose

Avisos que no desplazan la interfaz y estados vacíos mostrados donde se espera el contenido.

## Requirements

### Requirement: Toast notifications
The system SHALL show status, success and error messages as stacked toasts that do not move page content; success and error toasts SHALL close by themselves after a few seconds and every toast SHALL be closable.

#### Scenario: Error while reading a folder
- **WHEN** a folder cannot be read
- **THEN** a toast with the cause appears and the library layout does not move

### Requirement: Empty folder in place
The system SHALL show an empty folder as a short message inside the song list area, keeping the header, path and toolbar in place.

#### Scenario: Opening an empty folder
- **WHEN** the user opens a folder without songs or subfolders
- **THEN** the song area shows «Esta carpeta no tiene canciones» and nothing above it changes
