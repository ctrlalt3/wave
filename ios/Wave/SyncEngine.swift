import Foundation

/// Cola de operaciones y cliente de sync con el servidor (D8, D11, D15).
///
/// Almacenamiento: JSON atómico (`tmp` + `rename`), como el motor del Mac. La cola es pequeña, se
/// recorre entera y solo necesita durabilidad por escritura; SQLite no aporta consultas ni
/// transacciones multi-tabla aquí. Dos archivos: `sync-queue.json` (cursor, client_seq, cola; se
/// reescribe en cada operación) y `sync-likes.json` (mapa confirmado, solo tras pull/push).

enum SyncValue: Codable, Equatable {
    case bool(Bool), string(String), int(Int)
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Int.self) { self = .int(v) }
        else { self = .string(try c.decode(String.self)) }
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self { case .bool(let v): try c.encode(v); case .int(let v): try c.encode(v); case .string(let v): try c.encode(v) }
    }
}

struct SyncOp: Codable, Equatable {
    let opId: String
    let type: String
    let entityId: String
    var baseVer: Int?
    let clientSeq: Int
    let payload: [String: SyncValue]
    enum CodingKeys: String, CodingKey { case opId = "op_id", type, entityId = "entity_id", baseVer = "base_ver", clientSeq = "client_seq", payload }
}

struct SyncChange: Decodable, Equatable {
    struct Data: Decodable, Equatable { let liked: Bool?; let sha256: String?; let path: String?; let name: String?; let size: Int64?; let aliases: [String]?; let duration: Double? }
    let seq: Int
    let entity: String
    let id: String
    let op: String
    let ver: Int?
    let data: Data?
}
struct SyncChangesPage: Decodable { let changes: [SyncChange]; let next: Int; let hasMore: Bool
    enum CodingKeys: String, CodingKey { case changes, next, hasMore = "has_more" } }
struct SyncPushResult: Decodable, Equatable { let opId: String; let status: String; let error: String?
    enum CodingKeys: String, CodingKey { case opId = "op_id", status, error } }

enum SyncError: LocalizedError, Equatable {
    case auth, gone, http(Int), offsetMismatch(received: Int), incomplete, badResponse
    var errorDescription: String? {
        switch self {
        case .auth: return WaveAPI.unauthorized.message
        case .gone: return "El servidor pide una sincronización completa."
        case .http(let code): return "El servidor respondió \(code)."
        case .offsetMismatch: return "La subida perdió el hilo; se reanudará."
        case .incomplete: return "La subida no estaba completa."
        case .badResponse: return "Respuesta no válida del servidor."
        }
    }
}

struct SyncQueueState: Codable, Equatable {
    var deviceId = UUID().uuidString
    var cursor = 0
    var clientSeq = 0
    var queue: [SyncOp] = []
    var dead: [SyncOp] = []
}

struct SyncStore {
    let queueFile: URL
    let likesFile: URL
    init(directory: URL) {
        queueFile = directory.appendingPathComponent("sync-queue.json")
        likesFile = directory.appendingPathComponent("sync-likes.json")
    }
    func loadQueue() -> SyncQueueState { (try? JSONDecoder().decode(SyncQueueState.self, from: Data(contentsOf: queueFile))) ?? SyncQueueState() }
    func loadLikes() -> [String: Bool] { (try? JSONDecoder().decode([String: Bool].self, from: Data(contentsOf: likesFile))) ?? [:] }
    func save(_ state: SyncQueueState) throws { try write(state, to: queueFile) }
    func save(likes: [String: Bool]) throws { try write(likes, to: likesFile) }
    private func write<T: Encodable>(_ value: T, to file: URL) throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(value).write(to: file, options: .atomic)
    }
}

/// Llamadas HTTP crudas; el token Bearer sale de `WaveAPI.authorized`.
struct SyncClient {
    let api: WaveAPI

    private func send(_ request: URLRequest, body: Data? = nil) async throws -> (Data, HTTPURLResponse) {
        var request = api.authorized(request)
        request.timeoutInterval = 60
        let (data, response) = body == nil ? try await api.session.data(for: request) : try await api.session.upload(for: request, from: body!)
        guard let http = response as? HTTPURLResponse else { throw SyncError.badResponse }
        if http.statusCode == 401 || http.statusCode == 403 { throw SyncError.auth }
        return (data, http)
    }
    private func json(_ url: URL, method: String = "POST", _ object: Any) throws -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: object)
        return request
    }

    func changes(since: Int, limit: Int = 500) async throws -> SyncChangesPage {
        var parts = URLComponents(url: api.url(["api", "sync", "changes"]), resolvingAgainstBaseURL: false)!
        parts.queryItems = [URLQueryItem(name: "since", value: String(since)), URLQueryItem(name: "limit", value: String(limit))]
        let (data, http) = try await send(URLRequest(url: parts.url!))
        if http.statusCode == 410 { throw SyncError.gone }
        guard http.statusCode == 200, let page = try? JSONDecoder().decode(SyncChangesPage.self, from: data) else { throw SyncError.http(http.statusCode) }
        return page
    }

    func push(deviceId: String, ops: [SyncOp]) async throws -> [SyncPushResult] {
        struct Body: Encodable { let device_id: String; let ops: [SyncOp] }
        struct Reply: Decodable { let results: [SyncPushResult] }
        var request = URLRequest(url: api.url(["api", "sync", "push"]))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(Body(device_id: deviceId, ops: ops))
        let (data, http) = try await send(request)
        guard http.statusCode == 200, let reply = try? JSONDecoder().decode(Reply.self, from: data) else { throw SyncError.http(http.statusCode) }
        return reply.results
    }

    // MARK: Subidas reanudables

    struct UploadSession: Decodable, Equatable {
        let uploadId: String?
        let chunkSize: Int?
        let received: Int?
        let exists: Bool?
        let trackId: String?
        let path: String?
        enum CodingKeys: String, CodingKey { case uploadId = "upload_id", chunkSize = "chunk_size", received, exists, trackId = "track_id", path }
    }
    func startUpload(sha256: String, size: Int, path: String) async throws -> UploadSession {
        let request = try json(api.url(["api", "uploads"]), ["sha256": sha256, "size": size, "path": path])
        let (data, http) = try await send(request)
        guard (200...201).contains(http.statusCode), let session = try? JSONDecoder().decode(UploadSession.self, from: data) else { throw SyncError.http(http.statusCode) }
        return session
    }
    /// Devuelve el offset aceptado por el servidor; 409 → `offsetMismatch` con el offset real.
    func patch(uploadId: String, offset: Int, chunk: Data) async throws -> Int {
        var request = URLRequest(url: api.url(["api", "uploads", uploadId]))
        request.httpMethod = "PATCH"
        request.setValue(String(offset), forHTTPHeaderField: "Upload-Offset")
        request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        let (data, http) = try await send(request, body: chunk)
        struct Reply: Decodable { let received: Int }
        let received = try? JSONDecoder().decode(Reply.self, from: data).received
        if http.statusCode == 409, let received { throw SyncError.offsetMismatch(received: received) }
        guard http.statusCode == 200, let received else { throw SyncError.http(http.statusCode) }
        return received
    }
    func head(uploadId: String) async throws -> Int {
        var request = URLRequest(url: api.url(["api", "uploads", uploadId]))
        request.httpMethod = "HEAD"
        let (_, http) = try await send(request)
        guard http.statusCode == 200, let value = http.value(forHTTPHeaderField: "Upload-Offset"), let offset = Int(value) else { throw SyncError.http(http.statusCode) }
        return offset
    }
    func commit(uploadId: String) async throws -> UploadSession {
        var request = URLRequest(url: api.url(["api", "uploads", uploadId, "commit"]))
        request.httpMethod = "POST"
        let (data, http) = try await send(request)
        if http.statusCode == 409 { throw SyncError.incomplete }
        guard (200...201).contains(http.statusCode), let session = try? JSONDecoder().decode(UploadSession.self, from: data) else { throw SyncError.http(http.statusCode) }
        return session
    }

    /// Sube `file` por trozos. Si se corta, volver a llamarla reanuda desde `received`.
    func upload(file: URL, sha256: String, path: String) async throws -> UploadSession {
        let size = (try FileManager.default.attributesOfItem(atPath: file.path)[.size] as? NSNumber)?.intValue ?? 0
        let session = try await startUpload(sha256: sha256, size: size, path: path)
        if session.exists == true { return session }
        guard let id = session.uploadId, let chunkSize = session.chunkSize, chunkSize > 0 else { throw SyncError.badResponse }
        var offset = session.received ?? 0
        let handle = try FileHandle(forReadingFrom: file)
        defer { try? handle.close() }
        var corrections = 0
        while true {
            while offset < size {
                try handle.seek(toOffset: UInt64(offset))
                let chunk = try handle.read(upToCount: min(chunkSize, size - offset)) ?? Data()
                guard !chunk.isEmpty else { throw SyncError.badResponse }
                do { offset = try await patch(uploadId: id, offset: offset, chunk: chunk) }
                catch SyncError.offsetMismatch(let received) {
                    corrections += 1
                    guard corrections <= 5 else { throw SyncError.offsetMismatch(received: received) }
                    offset = received
                }
            }
            do { return try await commit(uploadId: id) }
            catch SyncError.incomplete {
                corrections += 1
                guard corrections <= 5 else { throw SyncError.incomplete }
                offset = try await head(uploadId: id)
            }
        }
    }
}

/// Cola durable + likes optimistas + ciclo pull → aplicar → push.
actor SyncEngine {
    private let store: SyncStore
    private var state: SyncQueueState
    private var confirmedLikes: [String: Bool]
    /// Otras entidades (pistas, playlists…) las aplica quien llame; `resync` = el servidor pidió empezar de cero.
    var onChanges: (@Sendable ([SyncChange], _ resync: Bool) async -> Void)?
    static let batchSize = 200

    init(directory: URL) {
        store = SyncStore(directory: directory)
        state = store.loadQueue()
        confirmedLikes = store.loadLikes()
    }
    func setOnChanges(_ handler: (@Sendable ([SyncChange], Bool) async -> Void)?) { onChanges = handler }

    var pending: [SyncOp] { state.queue }
    var dead: [SyncOp] { state.dead }
    var cursor: Int { state.cursor }
    var deviceId: String { state.deviceId }

    /// Estado visible: la última operación pendiente gana al estado confirmado.
    func isLiked(_ trackId: String) -> Bool {
        if let op = state.queue.last(where: { $0.type == "like.set" && $0.entityId == trackId }), case .bool(let v)? = op.payload["liked"] { return v }
        return confirmedLikes[trackId] ?? false
    }
    func likedIds() -> Set<String> {
        var ids = Set(confirmedLikes.filter(\.value).keys)
        for op in state.queue where op.type == "like.set" {
            if case .bool(let v)? = op.payload["liked"] { if v { ids.insert(op.entityId) } else { ids.remove(op.entityId) } }
        }
        return ids
    }

    @discardableResult
    func enqueue(type: String, entityId: String, payload: [String: SyncValue], baseVer: Int? = nil) throws -> SyncOp {
        var next = state
        next.clientSeq += 1
        let op = SyncOp(opId: UUID().uuidString, type: type, entityId: entityId, baseVer: baseVer, clientSeq: next.clientSeq, payload: payload)
        next.queue.append(op)
        try store.save(next)   // si falla el disco, no cambia el estado en memoria
        state = next
        return op
    }
    @discardableResult
    func setLike(_ trackId: String, liked: Bool) throws -> SyncOp {
        try enqueue(type: "like.set", entityId: trackId, payload: ["liked": .bool(liked)])
    }

    /// El próximo ciclo vuelve a leer el índice entero.
    func resetCursor() throws {
        state.cursor = 0
        try store.save(state)
    }

    func sync(client: SyncClient) async throws {
        try await pull(client)
        try await pushPending(client)
    }

    func pull(_ client: SyncClient) async throws {
        var resync = state.cursor == 0
        while true {
            let page: SyncChangesPage
            do { page = try await client.changes(since: state.cursor) }
            catch SyncError.gone { state.cursor = 0; resync = true; try store.save(state); continue }
            if resync && state.cursor == 0 { confirmedLikes = [:] }
            for change in page.changes where change.entity == "like" {
                if change.op == "delete" || change.data?.liked == false { confirmedLikes[change.id] = false } else { confirmedLikes[change.id] = true }
            }
            if let onChanges { await onChanges(page.changes, resync && state.cursor == 0) }   // solo la primera página vacía lo anterior
            try store.save(likes: confirmedLikes)   // primero los datos, luego el cursor: reaplicar es idempotente
            state.cursor = page.next
            try store.save(state)
            if !page.hasMore { return }
        }
    }

    func pushPending(_ client: SyncClient) async throws {
        var size = Self.batchSize
        while !state.queue.isEmpty {
            let batch = Array(state.queue.prefix(size))
            let results: [SyncPushResult]
            do { results = try await client.push(deviceId: state.deviceId, ops: batch) }
            catch SyncError.http(let code) where [400, 413, 422].contains(code) {
                if batch.count > 1 { size = max(1, batch.count / 2); continue }
                state.dead.append(batch[0]); state.queue.removeFirst(); try store.save(state); continue
            }
            let byId = Dictionary(results.map { ($0.opId, $0) }, uniquingKeysWith: { a, _ in a })
            let answered = batch.filter { byId[$0.opId] != nil }
            guard !answered.isEmpty else { return }   // el servidor omitió todo: se reintenta en el próximo ciclo
            for op in answered {
                if let r = byId[op.opId], r.status == "conflict", let error = r.error, error != "stale_client_seq" { state.dead.append(op) }
            }
            let done = Set(answered.map(\.opId))
            // Lo confirmado por el servidor pasa al mapa: sin esto el like parpadearía hasta el próximo pull.
            for op in answered where op.type == "like.set" && byId[op.opId]?.status != "conflict" {
                if case .bool(let v)? = op.payload["liked"] { confirmedLikes[op.entityId] = v }
            }
            try store.save(likes: confirmedLikes)
            state.queue.removeAll { done.contains($0.opId) }
            try store.save(state)
            if answered.count < batch.count { return }
        }
    }
}
