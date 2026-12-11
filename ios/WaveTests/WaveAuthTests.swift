import AVFoundation
import Security
import XCTest
@testable import Wave

final class WaveAuthTests: XCTestCase {
    override func setUp() { super.setUp(); WaveAuthMock.reset(); WaveConnectivity.connected = true }
    override func tearDown() { WaveConnectivity.connected = false; super.tearDown() }

    private func session() -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [WaveAuthMock.self]
        return URLSession(configuration: configuration)
    }

    private func requireKeychain() throws {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "wave-keychain-probe", kSecAttrAccount as String: UUID().uuidString, kSecValueData as String: Data([1])]
        let status = SecItemAdd(query as CFDictionary, nil)
        SecItemDelete(query as CFDictionary)
        if status == errSecMissingEntitlement { throw XCTSkip("Keychain no disponible: build sin firmar (validate-xcode usa CODE_SIGNING_ALLOWED=NO)") }
    }

    func testKeychainRoundTrip() throws {
        try requireKeychain()
        let host = "keychain-\(UUID().uuidString).example.com"
        XCTAssertNil(WaveKeychain.token(host: host))
        XCTAssertTrue(WaveKeychain.save("abc", host: host))
        XCTAssertTrue(WaveKeychain.save("def", host: host))
        XCTAssertEqual(WaveKeychain.token(host: host), "def")
        WaveKeychain.delete(host: host)
        XCTAssertNil(WaveKeychain.token(host: host))
    }

    func testHttpOnlyForLocalHosts() throws {
        for server in ["http://localhost:5002", "http://127.0.0.1:5002/", "http://192.168.1.20:5002", "http://10.0.0.5", "http://172.16.0.1", "http://studio.local:5002"] {
            XCTAssertNoThrow(try WaveAPI(server: server), server)
        }
        for server in ["http://example.com", "http://8.8.8.8", "http://172.32.0.1", "http://192.168.1.20.evil.com"] {
            XCTAssertThrowsError(try WaveAPI(server: server), server)
        }
    }

    func testRequestsCarryBearerOnlyToServerHost() async throws {
        let api = try WaveAPI(server: "https://example.com/wave/", session: session(), token: "tok")
        let _: [WaveFolder] = try await api.get(["api", "folders"])
        XCTAssertEqual(WaveAuthMock.lastAuthorization, "Bearer tok")
        XCTAssertNil(api.authorizedRequest(URL(string: "https://other.example/cover.png")!).value(forHTTPHeaderField: "Authorization"))
        XCTAssertNil(api.authorizedRequest(URL(string: "http://example.com/x")!).value(forHTTPHeaderField: "Authorization"))
        XCTAssertFalse(api.url(["api", "folders"]).absoluteString.contains("tok"))
    }

    func testCloudRequestsCarryBearer() async throws {
        let api = try WaveAPI(server: "https://example.com/wave/", session: session(), token: "tok")
        let _: [CloudOperation] = try await api.cloudRequest(["api", "cloud", "history"])
        XCTAssertEqual(WaveAuthMock.lastAuthorization, "Bearer tok")
    }

    func testStreamingAssetCarriesAuthorizationHeader() throws {
        let api = try WaveAPI(server: "https://example.com/wave/", token: "tok")
        let asset = api.asset(URL(string: "https://example.com/wave/music/a.mp3")!)
        XCTAssertNotNil(asset.url)
        XCTAssertEqual(api.authHeaders(for: asset.url), ["Authorization": "Bearer tok"])
        XCTAssertTrue(api.authHeaders(for: URL(string: "https://evil.example/a.mp3")!).isEmpty)
    }

    func test401BecomesAuthorizationMessage() async throws {
        WaveAuthMock.status = 401
        let api = try WaveAPI(server: "https://example.com/wave/", session: session(), token: "bad")
        do { let _: [WaveFolder] = try await api.get(["api", "folders"]); XCTFail("debía fallar") }
        catch { XCTAssertEqual(error.localizedDescription, WaveAPI.unauthorized.message) }
        do { let _: [CloudOperation] = try await api.cloudRequest(["api", "cloud", "history"]); XCTFail("debía fallar") }
        catch { XCTAssertEqual(error.localizedDescription, WaveAPI.unauthorized.message) }
    }

    func testNoTokenStillWorksInGracePeriod() async throws {
        let host = "grace-\(UUID().uuidString).example.com"
        let api = try WaveAPI(server: "https://\(host)/", session: session())
        XCTAssertNil(api.token)
        let _: [WaveFolder] = try await api.get(["api", "folders"])
        XCTAssertNil(WaveAuthMock.lastAuthorization)
    }

    func testEnrollStoresTokenInKeychain() async throws {
        try requireKeychain()
        let host = "enroll-\(UUID().uuidString).example.com"
        defer { WaveKeychain.delete(host: host) }
        WaveAuthMock.enrollToken = "device-token"
        let api = try WaveAPI(server: "https://\(host)/", session: session())
        try await api.enroll(code: " ABCD1234 ", name: "iPhone")
        XCTAssertEqual(WaveKeychain.token(host: host), "device-token")
        XCTAssertEqual(WaveAuthMock.lastBody?["code"], "ABCD1234")
        XCTAssertEqual(try WaveAPI(server: "https://\(host)/").token, "device-token")
        WaveAuthMock.enrollToken = nil
        do { try await api.enroll(code: "bad", name: "iPhone"); XCTFail("debía fallar") }
        catch { XCTAssertTrue(error.localizedDescription.contains("código")) }
    }

    func testServerHasNoHardcodedDefault() throws {
        let source = try String(contentsOfFile: #filePath.replacingOccurrences(of: "WaveTests/WaveAuthTests.swift", with: "Wave/WaveApp.swift"))
        XCTAssertFalse(source.contains("duckdns"))
    }
}

private final class WaveAuthMock: URLProtocol {
    static var status = 200
    static var enrollToken: String?
    static var lastAuthorization: String?
    static var lastBody: [String: String]?
    static func reset() { status = 200; enrollToken = nil; lastAuthorization = nil; lastBody = nil }
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let url = request.url else { return }
        Self.lastAuthorization = request.value(forHTTPHeaderField: "Authorization")
        var code = Self.status
        var body = Data("[]".utf8)
        if url.path.hasSuffix("/api/auth/enroll") {
            if let stream = request.httpBodyStream {
                stream.open(); defer { stream.close() }
                var data = Data(); var buffer = [UInt8](repeating: 0, count: 1024)
                while stream.hasBytesAvailable { let n = stream.read(&buffer, maxLength: buffer.count); if n <= 0 { break }; data.append(buffer, count: n) }
                Self.lastBody = (try? JSONSerialization.jsonObject(with: data)) as? [String: String]
            }
            if let token = Self.enrollToken { body = Data(#"{"token":"\#(token)"}"#.utf8) } else { code = 400; body = Data(#"{"error":"x"}"#.utf8) }
        }
        let response = HTTPURLResponse(url: url, statusCode: code, httpVersion: nil, headerFields: ["Content-Type": "application/json"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: body)
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}
