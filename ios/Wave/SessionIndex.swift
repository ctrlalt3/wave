import Foundation

/// Carpetas de sesión: las rutas `sesion/<nombre>/…` del índice del servidor.
/// El árbol sale de todas las `aliases` de cada pista; un mismo contenido puede estar en varias subcarpetas.

struct SessionFile: Codable, Equatable {
    var sha: String
    var size: Int64
    var duration: Double
}

struct SessionIndex: Codable, Equatable {
    static let root = "sesion"

    var files: [String: SessionFile] = [:]
    /// Borrados fuera de este iPhone que esperan confirmación.
    var deleted: [String: SessionFile] = [:]
    /// Importados aquí que aún no han llegado al servidor.
    var uploads: Set<String> = []
    /// Carpetas del servidor, también las vacías (`GET /api/session`). Opcional: los índices ya guardados no la traen.
    var folders: Set<String>?

    struct Replaced: Equatable { let path: String; let old: SessionFile }

    /// `hidden`: rutas con un borrado de este iPhone todavía sin enviar.
    /// Devuelve las rutas cuyo contenido ha cambiado, para apartar la copia anterior.
    @discardableResult
    mutating func apply(_ change: SyncChange, hidden: Set<String> = []) -> [Replaced] {
        guard change.entity == "track" else { return [] }
        let sha = change.data?.sha256 ?? change.id
        var paths = Set<String>()
        if change.op != "delete", let data = change.data {
            let all = data.aliases ?? data.path.map { [$0] } ?? []
            paths = Set(all.map(\.precomposedStringWithCanonicalMapping).filter { Self.contains($0) && !hidden.contains($0) })
        }
        for (path, file) in files where file.sha == sha && !paths.contains(path) && !uploads.contains(path) {
            files[path] = nil
            deleted[path] = file
        }
        var replaced: [Replaced] = []
        for path in paths where !uploads.contains(path) {
            if let old = files[path] ?? deleted[path], old.sha != sha { replaced.append(Replaced(path: path, old: old)) }
            files[path] = SessionFile(sha: sha, size: change.data?.size ?? 0, duration: change.data?.duration ?? files[path]?.duration ?? 0)
            deleted[path] = nil
        }
        return replaced
    }

    /// Sincronización completa: lo que el servidor no vuelva a anunciar queda como borrado pendiente.
    mutating func reset() {
        for (path, file) in files where !uploads.contains(path) {
            files[path] = nil
            deleted[path] = file
        }
    }

    static func contains(_ path: String) -> Bool { path.hasPrefix(root + "/") && WaveAPI.safePath(path) }

    static func name(_ path: String) -> String { (path as NSString).lastPathComponent }

    /// Solo se puede importar dentro de una sesión existente (el Mac ignora lo demás).
    static func acceptsImport(_ folder: String) -> Bool { contains(folder) }

    /// Todo lo visible: lo que hay y lo que espera confirmación de borrado.
    var visible: [String: SessionFile] { deleted.isEmpty ? files : files.merging(deleted) { current, _ in current } }
    func file(at path: String) -> SessionFile? { files[path] ?? deleted[path] }

    func subfolders(of folder: String) -> [String] {
        let prefix = folder + "/"
        var found = Set<String>()
        for path in visible.keys where path.hasPrefix(prefix) {
            let rest = path.dropFirst(prefix.count)
            if let slash = rest.firstIndex(of: "/") { found.insert(prefix + rest[..<slash]) }
        }
        for path in folders ?? [] where path.hasPrefix(prefix) {
            found.insert(prefix + path.dropFirst(prefix.count).prefix { $0 != "/" })
        }
        return found.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }

    /// Todas las carpetas bajo `folder`, cada una seguida de las suyas.
    func allFolders(under folder: String = root) -> [String] {
        subfolders(of: folder).flatMap { [$0] + allFolders(under: $0) }
    }

    /// Canciones que están directamente en `folder`.
    func songs(in folder: String) -> [String] {
        let prefix = folder + "/"
        return visible.keys.filter { $0.hasPrefix(prefix) && !$0.dropFirst(prefix.count).contains("/") }
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }

    /// Canciones de `folder` y sus subcarpetas, sin contar las borradas.
    func tree(under folder: String) -> [String] {
        files.keys.filter { $0.hasPrefix(folder + "/") }.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }

    /// Primera ruta libre a partir de `path`: `tema.mp3`, `tema (2).mp3`…
    static func freePath(_ path: String, suffix: (Int) -> String = { " (\($0 + 1))" }, taken: (String) -> Bool) -> String {
        let ext = (path as NSString).pathExtension
        let stem = (path as NSString).deletingPathExtension
        var candidate = path
        var n = 0
        while taken(candidate) {
            n += 1
            candidate = stem + suffix(n) + (ext.isEmpty ? "" : "." + ext)
        }
        return candidate
    }
}
