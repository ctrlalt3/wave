# library-organizer Specification

## Purpose

Reorganizar la biblioteca local arrastrando canciones y carpetas a un panel lateral de destinos y categorías temporales.

## Requirements

### Requirement: Drop panel while dragging
The system SHALL open a side panel when the user starts dragging songs or folders of the local library, listing its folders as drop targets and the user's temporary categories, and SHALL close it when the drag ends unless the user pinned it.

#### Scenario: Dragging a song
- **WHEN** the user starts dragging a song
- **THEN** the side panel opens with the library folders and categories

### Requirement: Moving files on disk
The system SHALL move the dropped songs or folders into the target folder on disk, SHALL never overwrite an existing file or folder (it adds a numbered suffix), SHALL refuse moving a folder into itself, and SHALL refresh the library afterwards.

#### Scenario: Moving to another folder
- **WHEN** the user drops two selected songs on the folder «Hard»
- **THEN** both files are moved to «Hard» and the views update

#### Scenario: Name collision
- **WHEN** «Hard» already contains a file with the same name
- **THEN** the moved file is renamed with « (1)» and nothing is overwritten

### Requirement: Temporary categories
The user SHALL be able to create, rename and delete temporary categories in the side panel, drop songs or folders into them, see their contents, and move all items of a category to a folder in one action; categories SHALL persist until deleted and SHALL NOT change any file by themselves.

#### Scenario: Collecting before moving
- **WHEN** the user drops five songs into the category «Para el set» and later moves the category to «Sesión 21-11»
- **THEN** the five files are moved to that folder and the category is emptied
