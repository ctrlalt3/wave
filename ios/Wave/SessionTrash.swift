import Foundation

struct SessionTrashEntry: Codable, Identifiable, Equatable {
    let id: String
    let path: String
    let file: SessionFile
    let date: Date
    /// Había una copia en este iPhone y está guardada en la papelera.
    let hasCopy: Bool
    /// Nunca llegó al servidor: al restaurar hay que volver a subirlo.
    let wasUpload: Bool

    func daysLeft(now: Date = Date()) -> Int {
        max(0, Int((SessionTrash.lifetime - now.timeIntervalSince(date)) / 86_400))
    }
}

/// Papelera de la sesión en este iPhone: los borrados confirmados se guardan 30 días.
struct SessionTrash {
    static let lifetime: TimeInterval = 30 * 86_400

    let directory: URL
    private var manifest: URL { directory.appendingPathComponent("trash.json") }
    private func copy(_ id: String) -> URL { directory.appendingPathComponent(id) }

    func entries() -> [SessionTrashEntry] {
        guard let data = try? Data(contentsOf: manifest) else { return [] }
        return (try? JSONDecoder().decode([SessionTrashEntry].self, from: data)) ?? []
    }

    private func save(_ entries: [SessionTrashEntry]) throws {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try JSONEncoder().encode(entries).write(to: manifest, options: .atomic)
    }

    /// Anota el borrado y, si `source` existe, mueve la copia a la papelera.
    func add(path: String, file: SessionFile, source: URL, wasUpload: Bool = false, now: Date = Date()) throws {
        let id = UUID().uuidString
        let hasCopy = FileManager.default.fileExists(atPath: source.path)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        if hasCopy { try FileManager.default.moveItem(at: source, to: copy(id)) }
        do {
            try save(entries() + [SessionTrashEntry(id: id, path: path, file: file, date: now, hasCopy: hasCopy, wasUpload: wasUpload)])
        } catch {
            if hasCopy { try? FileManager.default.moveItem(at: copy(id), to: source) }
            throw error
        }
    }

    /// Devuelve la copia (si la había) a `destination` y quita la entrada.
    func restore(_ entry: SessionTrashEntry, to destination: URL) throws {
        if entry.hasCopy {
            try FileManager.default.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
            try FileManager.default.moveItem(at: copy(entry.id), to: destination)
        }
        try save(entries().filter { $0.id != entry.id })
    }

    /// Elimina para siempre lo que lleva más de 30 días.
    func purge(now: Date = Date()) {
        let all = entries()
        let expired = all.filter { now.timeIntervalSince($0.date) >= Self.lifetime }
        guard !expired.isEmpty else { return }
        for entry in expired { try? FileManager.default.removeItem(at: copy(entry.id)) }
        try? save(all.filter { !expired.contains($0) })
    }
}
