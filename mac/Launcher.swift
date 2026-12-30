import AppKit

@MainActor
final class Launcher: NSObject, NSApplicationDelegate {
    private let appName = Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String ?? ProcessInfo.processInfo.processName
    private var controller: Controller?
    private var showingAlert = false
    private var status = LauncherStatus()

    @discardableResult
    private func alert(_ title: String, _ detail: String, retry: Bool = false) -> Bool {
        guard !showingAlert else { return false }
        showingAlert = true
        defer { showingAlert = false }
        let dialog = NSAlert()
        dialog.messageText = title
        dialog.informativeText = detail
        dialog.window.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
        dialog.addButton(withTitle: retry ? "重新检查" : "好")
        if retry { dialog.addButton(withTitle: "取消").keyEquivalent = "\u{1b}" }
        if #available(macOS 14, *) { NSApp.activate() }
        else { NSApp.activate(ignoringOtherApps: true) }
        return dialog.runModal() == .alertFirstButtonReturn
    }

    private func report(_ status: Int32) {
        switch status {
        case 20:
            alert("客户端已在运行", "请在 ChatGPT 或 Codex 中按 ⌘Q 退出，再打开「\(appName)」。")
        case 21:
            alert("客户端启动失败", "请确认“应用程序”中的 ChatGPT 或 Codex 能正常打开。")
        case 22:
            alert("暂不支持此版本", "当前客户端无法在输入框旁显示用量。")
        case 23:
            alert("未连接到聊天窗口", "请打开一个本地 Codex 会话。若仍看不到用量，请完全退出客户端后再打开「\(appName)」。")
        case 24:
            alert("暂时无法读取用量", "请检查本机 Codex 会话日志是否可读。")
        default:
            alert("\(appName) 已停止", "如需重新加载，请先完全退出客户端，再打开「\(appName)」。")
        }
    }

    private func readyToLaunch() -> Bool {
        while NSRunningApplication.runningApplications(withBundleIdentifier: OfficialClient.identifier)
            .contains(where: { !$0.isTerminated }) {
            guard alert("请先退出 ChatGPT 或 Codex", "请等当前任务完成，切到客户端按 ⌘Q 退出，再回到这里点「重新检查」。", retry: true) else { return false }
        }
        return true
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Defer the first alert until AppKit has finished its launch sequence.
        DispatchQueue.main.async { self.start() }
    }

    private func start() {
        guard readyToLaunch() else { NSApp.terminate(nil); return }
        guard let script = Bundle.main.resourceURL?.appendingPathComponent("runtime/main.mjs"),
              FileManager.default.isReadableFile(atPath: script.path),
              OfficialClient.verified(Bundle.main.bundleURL) else {
            alert("应用文件不完整", "请使用完整的「\(appName).app」或从源码重新构建。")
            NSApp.terminate(nil)
            return
        }
        // Keep AppKit responsive while Security checks the sealed resources.
        DispatchQueue.global(qos: .userInitiated).async {
            let result = Result { try OfficialClient.locate() }
            DispatchQueue.main.async { self.run(result, script: script) }
        }
    }

    private func run(_ result: Result<OfficialClient, Error>, script: URL) {
        do {
            let client = try result.get()
            guard readyToLaunch() else { NSApp.terminate(nil); return }
            let runner = Controller(client, script: script)
            try runner.process.run()
            controller = runner
            DispatchQueue.global(qos: .utility).async {
                runner.monitor { code in
                    DispatchQueue.main.sync { self.status.update(code, onError: self.report) }
                }
                DispatchQueue.main.async { NSApp.terminate(nil) }
            }
            return
        } catch ClientProblem.unavailable {
            alert("未找到 Codex 桌面版", "请将官方 ChatGPT.app 或 Codex.app 放入“应用程序”文件夹。")
        } catch ClientProblem.identity {
            alert("无法验证客户端签名", "请使用 OpenAI 官方发布的完整客户端。")
        } catch ClientProblem.node {
            alert("无法验证内置 Node.js", "请更新或重新安装官方客户端。")
        } catch {
            report(21)
        }
        NSApp.terminate(nil)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if controller != nil && !hasVisibleWindows && !showingAlert {
            if let message = status.message {
                alert(appName, message)
            } else {
                report(status.code)
            }
        }
        return false
    }
}

@main
struct App {
    @MainActor static func main() {
        let app = NSApplication.shared
        let delegate = Launcher()
        app.setActivationPolicy(.accessory)
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }
}
