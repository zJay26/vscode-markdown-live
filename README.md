<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=zJay.markdown-live-zjay">
    <img src="https://raw.githubusercontent.com/zJay26/vscode-markdown-live/main/media/markdown-live-icon.png" width="144" height="144" alt="Markdown Live：柔和的 Z、MD 与正文选区" />
  </a>
</p>

<h1 align="center">Markdown Live<sub><sub><p align="right"><sup>by zJay</sup></p></sub></sub></h1>

<p align="center">
  <strong>看见文字的样子，也保有源码的自由。</strong><br />
  在 VS Code 中直接编辑排版后的 Markdown。
</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=zJay.markdown-live-zjay"><img src="https://img.shields.io/badge/Marketplace-install-2767df?style=flat-square" alt="从 Marketplace 安装" /></a>
  <a href="https://github.com/zJay26/vscode-markdown-live/releases"><img src="https://img.shields.io/github/downloads/zJay26/vscode-markdown-live/total?style=flat-square&amp;label=%E4%B8%8B%E8%BD%BD" alt="累计下载量" /></a>
  <a href="https://github.com/zJay26/vscode-markdown-live/actions/workflows/ci.yml"><img src="https://github.com/zJay26/vscode-markdown-live/actions/workflows/ci.yml/badge.svg" alt="类型检查、核心测试与构建" /></a>
  <img src="https://img.shields.io/badge/VS_Code-1.96%2B-2767df?style=flat-square" alt="VS Code 1.96 或更高" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-23956f?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  <strong>简体中文</strong> · <a href="README.en.md">English</a><br />
  <a href="https://marketplace.visualstudio.com/items?itemName=zJay.markdown-live-zjay"><strong>安装扩展</strong></a> ·
  <a href="#功能演示">功能演示</a> ·
  <a href="docs/usage.md">使用指南</a> ·
  <a href="CHANGELOG.md">更新记录</a> ·
  <a href="https://github.com/zJay26/vscode-markdown-live/issues/new/choose">反馈问题</a>
</p>

## 功能演示

**打开即写 → 大纲导航与公式图表 → 局部源码。** 用半分钟，跟随同一篇 Markdown 连续完成写作、导航和源码修改。

![打开 Markdown Live 并直接写作，通过大纲编辑公式和图表，最后修改局部源码](https://raw.githubusercontent.com/zJay26/vscode-markdown-live/7e94a52aaf138b08d8cfe054d6707924a97b604c/docs/demo/overview.gif)

<sub>开场为仿 VS Code 源码界面，后续使用真实编辑器的浏览器预览与[公开示例文档](docs/demo/sample.md)。演示使用中文界面，节奏经过编排，不包含个人文件。制作方式见[素材说明](docs/demo/README.md)，功能验证范围见[验证记录](VALIDATION.md)。</sub>

<details>
<summary>明暗主题静态预览</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/zJay26/vscode-markdown-live/main/docs/images/editor-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/zJay26/vscode-markdown-live/main/docs/images/editor-light.png" />
  <img src="https://raw.githubusercontent.com/zJay26/vscode-markdown-live/main/docs/images/editor-light.png" alt="Markdown Live 静态预览：正文选区、大纲、公式、表格与任务清单" />
</picture>

<sub>截图来自独立浏览器预览。另见[局部源码示例](docs/images/inline-source.png)和[截图说明](docs/images/README.md)。</sub>

</details>

## 三步开始写作

1. 从 [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=zJay.markdown-live-zjay) 安装，或在 VS Code 扩展面板搜索 `@id:zJay.markdown-live-zjay`。
2. 打开 `.md` 或 `.markdown` 文件，点击标题栏的蓝色 **Z／MD** 图标，或在源码编辑器中按 **Ctrl+Shift+V**。
3. 点击正文开始编辑，选中文字即可排版。按 **Ctrl+S** 保存。

在 VSCodium、Cursor 等基于 VS Code 的编辑器中，在扩展面板搜索 `zJay.markdown-live-zjay`。搜索不到时下载 VSIX 安装。需要基于 VS Code 1.96 或更高版本，其中 VSCodium 已实测。

也可以用终端安装，或从 [GitHub Releases](https://github.com/zJay26/vscode-markdown-live/releases/latest) 下载 VSIX。

```sh
code --install-extension zJay.markdown-live-zjay
```

界面默认跟随 VS Code 显示语言。将 `markdownLive.language` 设为 `zh` 或 `en` 可指定中文或英文。macOS 使用 `⌘` 代替 `Ctrl`。在 Remote WSL 窗口中，请将扩展安装到对应环境。

扩展保留现有的默认编辑器关联。要让 Markdown 文件默认用它打开，在命令面板执行“Markdown Live: 设为 Markdown 默认编辑器”。若希望继续用 `Ctrl+Shift+V` 打开内置预览，将 `markdownLive.usePreviewShortcut` 设为 `false`。内置侧边预览仍可用 `Ctrl+K` 再按 `V` 打开。

## 常用写作能力

| 你想做的事 | Markdown Live 的方式 |
| --- | --- |
| **直接写、直接改** | 选中文字即可排版，空段落输入 `/` 插入标题、列表、引用、表格或脚注。正文上方默认没有工具栏，可从标题栏打开 |
| **浅色或深色** | 点击底部主题按钮单独切换编辑区，默认跟随 VS Code |
| **查看改动与问题** | 正文旁标出未提交的 Git 改动和失效链接，按 `F8` 逐个查看 |
| **重命名标题** | 按 `F2` 修改标题，指向它的链接一起更新 |
| **只改一处源码** | 按 `Ctrl+Shift+M` 展开当前块，按 `Esc` 返回对应文字。也可在原生编辑器中打开对应源码 |
| **整理表格** | 从电子表格粘贴 TSV，框选并复制单元格，移动行列。拖动列宽仅改变显示 |
| **编写代码示例** | 在代码块中切换语言、查看语法高亮和行号，折叠或复制代码 |
| **编辑公式与图表** | 点击 KaTeX 公式输入 LaTeX，使用命令补全和模板。点击 Mermaid 图表修改源码 |
| **插入图片** | 粘贴截图或拖入图片，写入文档旁的资源目录后插入相对路径 |
| **查找与替换** | `Ctrl+F` / `Ctrl+H` 查找可见文本，默认包含代码块。自动跳过跨越不同格式或链接边界的替换 |
| **阅读长文** | `Ctrl+Shift+O` 筛选大纲，`Ctrl` + 滚轮缩放正文至 50%–200%。底部显示阅读进度、字词统计和任务进度 |

使用命令面板搜索 `Markdown Live`，选择按 Markdown 粘贴、粘贴为纯文本、粘贴为表格，或切换专注模式。需要用 `Ctrl+Shift+F` 切换专注模式时，请启用 `markdownLive.focusShortcut`。

[使用指南](docs/usage.md) 列出了全部设置、快捷键、旧本地版迁移和冲突处理步骤。

## 文件仍由你掌握

- **普通 Markdown**　编辑只改动涉及的部分，保留其余标记、空行、注释、引用定义和换行格式。拆分段落、增删列表项和表格行列时，沿用原文的符号、缩进、编号和对齐方式。
- **保存与撤销**　使用 VS Code 的文档与撤销历史。外部修改会尝试按实际范围合并。若范围重叠或无法安全定位，编辑器会暂停提交并提供草稿比较入口。
- **图片与隐私**　新图片默认保存在 `assets/<文档名>/`。受信任工作区默认自动加载 HTTPS 图片。将 `markdownLive.remoteImages` 设为 `ask` 可逐张点击加载，设为 `never` 可禁止远程图片。
- **离线编辑**　字体、脚本、公式与图表渲染库随扩展打包。VS Code 受限模式下禁用远程图片、图片导入和外部链接打开。

## 当前边界

表格遵循 GFM 结构，不支持合并单元格或单元格内硬换行。Pandoc 容器支持内容编辑及 Figure / Caption 排版，不读取 Word 模板样式。目前不提供 PDF / Word 导出、BibTeX / Zotero 集成或图表拖拽设计。

不同系统、Remote WSL 和实体中文输入法的验证范围见 [VALIDATION.md](VALIDATION.md)。

## 开发与参与

需要 **Node.js 22+**、npm 与 **VS Code 1.96+**。

```sh
git clone https://github.com/zJay26/vscode-markdown-live.git
cd vscode-markdown-live
npm ci
npm run dev
```

独立预览使用浏览器本地存储，不写入工作区文件。`npm test` 运行核心回归，`npm run benchmark` 测量文档更新与宿主合并。浏览器、真实宿主和安装包的测试方法见[开发指南](docs/development.md)。

**TypeScript · VS Code Custom Editor · Milkdown / ProseMirror · CodeMirror 6 · KaTeX · Mermaid**

| 文档 | 内容 |
| --- | --- |
| [使用指南](docs/usage.md) | 安装、快捷键、兼容范围与配置 |
| [开发指南](docs/development.md) | 构建、测试、性能基准和项目结构 |
| [发布与更新](docs/releasing.md) | GitHub Release、商店发布与本地更新 |
| [贡献指南](CONTRIBUTING.md) | 反馈问题、参与修改与验证要求 |
| [验证记录](VALIDATION.md) | 已执行的检查、环境和未验证部分 |
| [更新记录](CHANGELOG.md) | 每个版本的变化 |

欢迎通过 [Issues](https://github.com/zJay26/vscode-markdown-live/issues/new/choose) 提交可复现的问题和具体使用场景。

## 许可与致谢

采用 [MIT License](LICENSE)。第三方依赖遵循各自许可证，生产包保留许可声明。感谢上述开源组件提供编辑、源码控制与排版基础。

---

<p align="center">
  <strong>Made by <a href="https://github.com/zJay26">zJay</a></strong><br />
  也可以看看 <a href="https://github.com/zJay26/zClip">zClip · 本地视频剪辑</a> 与 <a href="https://github.com/zJay26/codex-usage">codex-usage · Codex 用量分析</a>。
</p>
