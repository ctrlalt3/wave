#if WAVE_AGENT
import Foundation

// Ring buffer of AgentServer events. Contract in openspec/changes/b6e99010-*/design.md.
final class AgentLog {
    struct Entry { let seq: Int; let t: Double; let level: String; let source: String; let msg: String }
    struct Page { let entries: [Entry]; let next: Int; let dropped: Bool }

    static let shared = AgentLog(capacity: 500)
    static let maxMessage = 1024
    let boot = UUID().uuidString
    private let capacity: Int
    private let lock = NSLock()
    private var entries: [Entry] = []
    private var last = 0

    init(capacity: Int) { self.capacity = max(1, capacity) }

    func append(_ level: String, _ source: String, _ message: String) {
        lock.lock(); defer { lock.unlock() }
        last += 1
        entries.append(Entry(seq: last, t: Date().timeIntervalSince1970, level: level, source: source, msg: String(message.prefix(Self.maxMessage))))
        if entries.count > capacity { entries.removeFirst(entries.count - capacity) }
    }

    func page(since: Int?, limit: Int, boot requested: String?) -> Page {
        lock.lock(); defer { lock.unlock() }
        var from = max(since ?? 0, 0)
        var dropped = false
        let reset = (requested != nil && requested != boot) || from > last
        if reset { from = 0; dropped = true }
        let first = entries.first?.seq ?? 1
        if since != nil && from < first - 1 { dropped = true }
        let limit = min(limit, 500)
        let selected: [Entry]
        if since == nil && !reset { selected = Array(entries.suffix(limit)) }
        else { selected = Array(entries.filter { $0.seq > from }.prefix(limit)) }
        return Page(entries: selected, next: selected.last?.seq ?? from, dropped: dropped)
    }

    // Only the host of a URL is logged; free text is cut at 1 KB by append.
    static func sanitize(_ text: String) -> String {
        var result = text
        for match in urlPattern.matches(in: text, range: NSRange(text.startIndex..., in: text)).reversed() {
            guard let range = Range(match.range, in: result) else { continue }
            result.replaceSubrange(range, with: URL(string: String(result[range]))?.host ?? "url")
        }
        return result
    }

    // Matches URLs even when wrapped in quotes, parentheses or followed by punctuation.
    private static let urlPattern = try! NSRegularExpression(pattern: #"https?://[^\s"'()<>\[\]{}]+"#, options: .caseInsensitive)
}
#endif
