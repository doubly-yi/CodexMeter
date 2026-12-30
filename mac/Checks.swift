import Foundation

@main
struct Checks {
    static func main() throws {
        var stream = StatusLines()
        var alerts = [Int32]()
        func feed(_ s: String) { stream.receive(Data(s.utf8)) { alerts.append($0) } }
        feed("CODEX_")
        feed("STATUS 20\r\nCODEX_STATUS 22\nCODEX_STATUS 22\nCODEX_STATUS 25\n")
        feed("CODEX_STATUS 23 bogus\nCODEX_STATUS 21" + String(repeating: " ", count: 128000) + "\n")
        feed(" CODEX_STATUS 20\nCODEX_STATUS 020\nCODEX_STATUS 24\n")
        precondition(alerts == [20, 22, 24])
        precondition(stream.exitAlert(22) == nil && stream.exitAlert(0) == nil)
        precondition(stream.exitAlert(23) == 23 && StatusLines().exitAlert(9) == -1)
        print("PASS status framing, allowlist, duplicates and exit fallback")

        var progressStream = StatusLines()
        var status = LauncherStatus()
        var reported = [Int32]()
        var states = [Int32]()
        precondition(status.code == 10 && status.message != nil)
        func advance(_ bytes: String) {
            progressStream.receive(Data(bytes.utf8)) { code in
                states.append(code)
                status.update(code) { reported.append($0) }
            }
        }
        advance("CODEX_STATUS 09\nCODEX_STATUS 1")
        advance("0\nCODEX_STATUS 11\r\nCODEX_STATUS 12\nCODEX_STATUS 13\nCODEX_STATUS 14\n")
        advance("CODEX_STATUS 15\nCODEX_STATUS 16\nCODEX_STATUS 15\nCODEX_STATUS 15\n")
        advance("CODEX_STATUS 17\nCODEX_STATUS 14 untrusted\nCODEX_STATUS 1a\n")
        precondition(states == [10, 11, 12, 13, 14, 15, 16, 15, 15])
        precondition(status.message == "用量已显示在输入框旁。" && reported.isEmpty)
        precondition(progressStream.exitAlert(9) == -1)
        advance("CODEX_STATUS 23\nCODEX_STATUS 23\n")
        precondition(reported == [23] && status.message == nil)
        advance("CODEX_STATUS 16\n")
        precondition(status.message == "用量已显示在输入框上方。" && reported == [23])
        print("PASS silent progress, repeated state changes, on-demand status and recovery")

        let temp = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        let fixture = temp.appendingPathComponent("fake controller.sh")
        let mock = OfficialClient(executable: temp.appendingPathComponent("mock path"), node: URL(fileURLWithPath: "/bin/sh"))
        // Emulate a long-lived controller. This fixture never runs its argument.
        let script = #"""
        [ "$#" = 1 ] && [ "$1" = "${0%/*}/mock path" ] || exit 90
        [ -z "$NODE_OPTIONS" ] || exit 91
        printf 'ignored\nCODEX_STATUS 10\nCODEX_STATUS 15\nCODEX_STATUS 16\nCODEX_STATUS 15\nCODEX_STATUS 23\n'
        for n in {1..60}; do
            if [ -f "${0%/*}/ack" ]; then exit 23; fi
            sleep 0.05
        done
        exit 92
        """#
        try script.write(to: fixture, atomically: true, encoding: .utf8)
        let runner = Controller(mock, script: fixture)
        precondition(runner.process.arguments == [fixture.path, mock.executable.path])
        try runner.process.run()
        var seen = [Int32]()
        runner.monitor { code in
            precondition(runner.process.isRunning, "notification must arrive before child exit")
            seen.append(code)
            if code == 23 {
                precondition(FileManager.default.createFile(atPath: temp.appendingPathComponent("ack").path, contents: nil))
            }
        }
        precondition(seen == [10, 15, 16, 15, 23])
        print("PASS subprocess, argument handling, live notification before exit")

        precondition(!OfficialClient.verified(mock.node, identifier: "node"))
        precondition(!OfficialClient.verified(fixture))
        print("PASS wrong signer and unsigned resource rejected")
        for argument in CommandLine.arguments.dropFirst(2) {
            if argument == "--client" {
                let client = try OfficialClient.locate()
                precondition(client.executable.isFileURL && client.node.isFileURL)
                print("PASS installed official app and bundled Node signatures (no launch)")
            } else {
                precondition(OfficialClient.verified(URL(fileURLWithPath: argument)))
                print("PASS packaged launcher signature")
            }
        }
    }
}
