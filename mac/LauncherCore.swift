import Darwin
import Foundation
import Security

enum ClientProblem: Error {
    case unavailable, identity, node
}

struct OfficialClient {
    static let identifier = "com.openai.codex"
    let executable: URL
    let node: URL

    // Match Developer ID Application certificates issued to OpenAI, not just
    // an Info.plist identifier. Check the resolved Node executable separately.
    static func verified(_ item: URL, identifier: String? = nil) -> Bool {
        var code: SecStaticCode?
        guard SecStaticCodeCreateWithPath(item as CFURL, [], &code) == errSecSuccess,
              let code = code else { return false }
        var requirement: SecRequirement?
        if let identifier = identifier {
            let rule = """
            identifier "\(identifier)" and anchor apple generic
            and certificate 1[field.1.2.840.113635.100.6.2.6] exists
            and certificate leaf[field.1.2.840.113635.100.6.1.13] exists
            and certificate leaf[subject.OU] = "2DC432GLL2"
            """
            guard SecRequirementCreateWithString(rule as CFString, [], &requirement) == errSecSuccess,
                  requirement != nil else { return false }
        }
        let flags = SecCSFlags(rawValue: kSecCSStrictValidate | kSecCSCheckAllArchitectures | kSecCSCheckNestedCode)
        return SecStaticCodeCheckValidity(code, flags, requirement) == errSecSuccess
    }

    static func locate() throws -> OfficialClient {
        let fm = FileManager.default
        var failure = ClientProblem.unavailable
        for name in ["ChatGPT", "Codex"] {
            let app = URL(fileURLWithPath: "/Applications/\(name).app", isDirectory: true)
            guard fm.fileExists(atPath: app.path), let bundle = Bundle(url: app),
                  bundle.bundleIdentifier == identifier else { continue }
            let contents = app.appendingPathComponent("Contents").resolvingSymlinksInPath()
            guard verified(app, identifier: identifier),
                  let executable = bundle.executableURL?.resolvingSymlinksInPath(),
                  executable.deletingLastPathComponent().path == contents.appendingPathComponent("MacOS").path,
                  fm.isExecutableFile(atPath: executable.path) else {
                failure = .identity
                continue
            }
            let resources = contents.appendingPathComponent("Resources")
            let node = resources.appendingPathComponent("node").resolvingSymlinksInPath()
            guard node.path.hasPrefix(resources.path + "/"), fm.isExecutableFile(atPath: node.path),
                  verified(node, identifier: "node") else {
                failure = .node
                continue
            }
            return OfficialClient(executable: executable, node: node)
        }
        throw failure
    }
}

// A successful state is shown only when the user opens the running launcher again.
struct LauncherStatus {
    static let messages: [Int32: String] = [
        10: "正在连接客户端。",
        11: "已连接客户端，正在查找本地会话的输入框。",
        12: "已找到输入框，暂时没有合适的显示位置。",
        13: "正在识别当前会话。",
        14: "已识别会话，正在等待本机用量记录。",
        15: "用量已显示在输入框旁。",
        16: "用量已显示在输入框上方。"
    ]
    private(set) var code: Int32 = 10
    var message: String? { Self.messages[code] }

    mutating func update(_ next: Int32, onError: (Int32) -> Void) {
        code = next
        if message == nil { onError(next) }
    }
}

// Ignore unrecognized content. Never display or log the child's free-form output.
struct StatusLines {
    private var line = [UInt8]()
    private var announced = Set<Int32>()
    mutating func receive(_ bytes: Data, notify: (Int32) -> Void) {
        for byte in bytes {
            if byte == 10 {
                if line.last == 13 { line.removeLast() }
                if line.count == 15, line.starts(with: "CODEX_STATUS ".utf8),
                   let code = Int32(String(decoding: line.suffix(2), as: UTF8.self)) {
                    // A location can change back and forth, even in a single chat.
                    if LauncherStatus.messages[code] != nil ||
                       ((20...24).contains(code) && announced.insert(code).inserted) {
                        notify(code)
                    }
                }
                line.removeAll(keepingCapacity: true)
            } else if line.count < 17 {
                line.append(byte)
            }
        }
    }

    func exitAlert(_ code: Int32) -> Int32? {
        if code == 0 || announced.contains(code) { return nil }
        if (20...24).contains(code) { return code }
        return announced.isEmpty ? -1 : nil
    }
}

struct Controller {
    let process: Process
    private let output = Pipe()

    init(_ client: OfficialClient, script: URL) {
        process = Process()
        process.executableURL = client.node
        process.arguments = [script.path, client.executable.path]
        process.currentDirectoryURL = URL(fileURLWithPath: "/", isDirectory: true)
        process.environment = ProcessInfo.processInfo.environment.filter { key, _ in
            !key.hasPrefix("NODE_") && !key.hasPrefix("DYLD_") && !key.hasPrefix("ELECTRON_")
        }
        process.standardInput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        process.standardOutput = output
    }

    // A single reader serializes the final status and exit, including fast failures.
    // This launcher never sends a signal to the running client or the controller.
    func monitor(notify: (Int32) -> Void) {
        var decoder = StatusLines()
        // Foundation read(upToCount:) may wait for a full buffer. A pipe read
        // must return as soon as one complete short line is available.
        let fd = output.fileHandleForReading.fileDescriptor
        var bytes = [UInt8](repeating: 0, count: 512)
        while true {
            let count = Darwin.read(fd, &bytes, bytes.count)
            if count < 0 && errno == EINTR { continue }
            if count <= 0 { break }
            decoder.receive(Data(bytes.prefix(count)), notify: notify)
        }
        process.waitUntilExit()
        let code = process.terminationReason == .exit ? process.terminationStatus : -1
        if let alert = decoder.exitAlert(code) { notify(alert) }
    }
}
