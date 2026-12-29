# 开发指南

[← 返回首页](../README.md)

需要 Node.js 22+、npm 和 VS Code 1.96+。下列命令在仓库根目录运行。

## 启动独立预览

```sh
git clone https://github.com/zJay26/vscode-markdown-live.git
cd vscode-markdown-live
npm ci
npm run dev
```

在浏览器中打开 Vite 打印的本地地址。独立预览使用浏览器本地存储保存演示文档和撤销结果，不写入工作区。浏览器存储不可用时，关闭预览前请先复制 Markdown。文件保存、工作区信任、图片导入和 VS Code 撤销历史需要在扩展宿主中验证。

## 自动化验证

| 命令 | 范围 |
| --- | --- |
| `npm run typecheck` | TypeScript 源码和测试的静态检查 |
| `npm test` | Vitest 回归，覆盖源码保留、光标映射、增量快照、查找替换、版本合并与消息校验等 |
| `npm run test:e2e` | Playwright 浏览器交互，覆盖输入、选区、工具栏、表格、局部源码、查找和缩放等 |
| `npm run build` | 构建扩展宿主与 Webview，生成 `dist/` |
| `npm run test:host` | 在构建后运行真实 VS Code 宿主测试，检查文件写入、历史、外部修改、冲突和资源导入 |
| `npm run package` | 重新构建并生成 `artifacts/markdown-live-zjay-<版本号>.vsix`，生产包不包含 `node_modules/` |

浏览器测试默认使用本机 Microsoft Edge 和端口 4186。可用 `MARKDOWN_LIVE_TEST_PORT` 指定空闲端口。使用 Playwright 配套的 Chromium 时，在 Bash 中执行以下命令。

```sh
npx playwright install chromium
export MARKDOWN_LIVE_BROWSER_EXECUTABLE="$(node -p "require('@playwright/test').chromium.executablePath()")"
npm run test:e2e
```

浏览器报告位于 `artifacts/playwright-report.json`。Playwright 在 `test-results/` 中保留失败用例的截图和跟踪文件。调试单个模块可运行 `npm run test:e2e -- tests/browser/table-tools.spec.ts`。

宿主测试使用 `VSCODE_EXECUTABLE` 指向的 VS Code 可执行文件，未设置时下载并缓存 1.96.3。隔离工作区和配置位于 `.local-test/`，报告写入 `artifacts/host-report.json`。Linux 需要图形显示会话，无桌面时可使用 `xvfb-run -a npm run test:host`。

安装包回归先在隔离的扩展目录中安装 VSIX，再把 `INSTALLED_EXTENSION_PATH` 设为安装后包含 `package.json` 的扩展目录，运行 `node scripts/installed-ui-test.mjs`。完整步骤见 [CI 配置](../.github/workflows/ci.yml)。

在 Windows 上可用 `node scripts/host-wsl-test.mjs` 验证 Remote WSL。`WSL_DISTRO_NAME` 默认为 `Ubuntu`，`WSL_EXTENSION_PATH` 用于指定兼容的 Remote WSL 扩展目录。

## 本地性能基准

运行 `npm run benchmark`。脚本输出 Node.js 版本、平台、样本规模，以及每项耗时的中位数和第 95 百分位数，单位为毫秒。每项先预热 10 次，再记录 100 次。

- **普通输入**　在 1,000、5,000 和 25,000 段的混合文字中间插入单字符，对比同一版本的完整序列化与增量快照。计时包括 Markdown 生成、同步补丁计算和文档统计。脚本核对补丁及最终文本。
- **宿主合并**　分别构造 10,000 处本地和远程修改，位置交错且不重叠。计时范围是 `VersionHistory.prepare` 的双向位置转换，最后校验两种应用顺序得到相同文本。

结果会随硬件和系统负载变化。请在同一环境重复测量。基准不包含首次解析、ProseMirror 应用事务、页面排版、跨进程通信和磁盘写入，不能直接推断整个编辑器的输入延迟。

## 代码结构

VS Code 的 `CustomTextEditorProvider` 维护文本文档，Webview 通过带版本号的消息提交修改。Milkdown 提供 ProseMirror 模块，remark 负责 Markdown 语法树与源码范围，CodeMirror 6 负责局部源码输入。

| 路径 | 职责 |
| --- | --- |
| `src/core/markdown.ts`、`schema.ts` | 源码保留、Markdown 与 ProseMirror 节点转换 |
| `src/core/snapshot.ts` | 普通输入的单块序列化、范围更新和源码光标映射。结构变化回到完整序列化 |
| `src/core/search.ts`、`document-info.ts` | 按不可变节点缓存查询结果与统计 |
| `src/shared/` | 消息类型、输入校验、版本历史和修改范围变换 |
| `src/extension.ts` | 文档、命令、配置、资源访问和 Webview 通信 |
| `src/webview/` | 编辑区、局部源码、表格、查找高亮、粘贴、代码与公式视图 |
| `package.nls*.json`、`src/webview/i18n.ts` | VS Code 命令和设置文案、编辑区中英文本地化 |
| `tests/` | 核心、浏览器与宿主回归 |
| `scripts/` | 构建、打包、宿主测试和基准脚本 |

## 持续集成与发布

Linux CI 检查生产依赖、类型、核心测试、构建和 Chromium 交互。宿主测试覆盖 VS Code 1.96.3 与稳定版，安装包界面回归在 1.96.3 中运行。发布流程使用通过安装测试的 VSIX，并生成 SHA-256 校验文件。

Windows、Remote WSL 和实体中文输入法需分别验证。已执行的检查和环境见 [验证记录](../VALIDATION.md)。提交前请参考[贡献指南](../CONTRIBUTING.md)，发布步骤见[发布与更新](releasing.md)。
