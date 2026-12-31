# CodexMeter

在 Mac 的 Codex 输入框旁查看生成速度、缓存命中率、上下文占用和 Token 用量。无需安装皮肤或单独安装 Node.js。

[下载最新版 · Apple 芯片 Mac](https://github.com/doubly-yi/CodexMeter/releases/latest)

![模拟会话中，输入框下方从左到右显示速度、缓存、上下文和用量](docs/images/inline.png)

模拟预览 · [速度详情](docs/images/speed.png) · [上下文与配额](docs/images/expanded.png) · [深色模式](docs/images/dark.png) · [窄窗口](docs/images/narrow.png)

## 安装与使用

适用于 Apple 芯片 Mac。应用要求 macOS 13 或更高版本，且须满足官方客户端的系统要求。

1. 确认支持 Codex 的官方桌面客户端已安装在「应用程序」中。打开下载的 DMG，把 `CodexMeter.app` 拖入「应用程序」。
2. 等当前任务完成，在 ChatGPT 或 Codex 中按 **⌘Q** 完全退出。打开 **CodexMeter**，它会启动官方客户端。
3. 打开一个本地 Codex 会话。鼠标悬停查看详情，单击固定，按 **Esc** 收起。点「配额」查看剩余额度和重置时间。

连接只能在启动时建立。每次完全退出后，想看用量就从 CodexMeter 打开，想恢复原界面就从官方图标打开。运行中再次双击 CodexMeter 可查看连接状态。

这是非官方工具，安装包使用本机临时签名，未经 Apple 公证。若 macOS 阻止打开，可按下方步骤从源码构建。官方客户端升级后，输入框布局或连接方式可能变化。

## 数据与隐私

CodexMeter 通过本机私有管道连接客户端，不改写官方应用，不开放网络调试端口，也不上传会话日志。它读取 `~/.codex` 或 `CODEX_HOME` 指定目录下的会话和归档记录。

输入框旁显示**最近一次响应**的估算速度。每当本地日志写入新的可计时响应，数字就会更新。悬停还能看到**会话加权速度**，即当前会话可计时的输出 Token 总数除以对应的总秒数。两项都包含请求延迟。

「—」表示暂无可用数据。配额取自最近一次采样。日、周、月按 UTC+8 统计，仅包含本机可读取的记录。

## 构建与维护

安装 Xcode 命令行工具后，在仓库根目录运行以下命令。`--client` 会检查官方客户端（`com.openai.codex`）和内置 Node.js 的签名，不会启动客户端。

```sh
./mac/build.sh
./mac/check.sh --client "$PWD/dist/CodexMeter.app"
```

测试需要 Node.js 22.12 或更新版本。界面测试使用独立的 Electron 窗口和模拟数据。

```sh
node --test test/*.test.mjs
(cd fixture && npm ci && node integration.mjs && node lifecycle.mjs)
```

| 要改的内容 | 相关文件 |
| --- | --- |
| Mac 启动与签名检查 | `mac/Launcher.swift`、`mac/LauncherCore.swift` |
| 客户端升级后找不到输入框或会话 | `runtime/bridge.mjs`、`runtime/composer.mjs` |
| 显示内容和样式 | `runtime/ui.mjs`、`runtime/dashboard.css` |
| 日志读取与用量计算 | `runtime/usage.mjs`、`runtime/metrics.mjs` |

应用名在 `runtime/product.json` 中设置。修改源码后需重新构建。发布前更新 `mac/Info.plist` 的版本号和构建号，运行 `./mac/package.sh`，将 `dist/` 中对应的 DMG 和 `SHA256SUMS.txt` 上传到 GitHub Releases。

## 来源与参考

- 用量统计、输入框定位、界面和相关测试改编自 [Nobody0803102 的 Codex Dashboard 0.1.7](https://github.com/Nobody0803102/codex-dashboard/tree/fde0a8d40a67a449cdf002167de56db81ea47844)。该上游版本未附许可证。
- macOS 启动时建立私有管道的思路参考 [Mygod/codex-more-details](https://github.com/Mygod/codex-more-details)。
- [Antigrative Dashboard](https://github.com/YOU-SHOULD-KNOW-ME/antigrative-dashboard) 和 [Codex Dream Skin](https://github.com/Fei-Away/Codex-Dream-Skin) 是原项目列出的参考项目。CodexMeter 未捆绑这两个项目，也无需安装它们。
