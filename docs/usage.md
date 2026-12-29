# 使用指南

[← 返回首页](../README.md)

## 安装和打开

1. 在 VS Code 扩展面板中搜索 `@id:zJay.markdown-live-zjay`，或从 [Marketplace](https://marketplace.visualstudio.com/items?itemName=zJay.markdown-live-zjay) 安装。离线安装时，从 [GitHub Releases](https://github.com/zJay26/vscode-markdown-live/releases/latest) 下载 `.vsix`，在扩展菜单中选择 **Install from VSIX…**。
2. 打开 `.md` 或 `.markdown` 文件，在源码编辑器中按 **Ctrl+Shift+V**，或点击标题栏的蓝色 **Z／MD** 图标。也可以右键标签页，选择 **Reopen Editor With… → Markdown Live**。扩展保留现有默认编辑器关联。
3. 点击正文开始修改，按 **Ctrl+S** 保存。点击顶部 **?** 可查看快捷键。界面默认跟随 VS Code 的显示语言，可在设置中指定中文或英文。

在 Remote WSL 窗口中，需将扩展安装到对应的 WSL 环境。导入图片时，扩展会将图片写入 Markdown 所在的文件系统。

如果装过旧本地版 `markdown-live-local.markdown-live`，请在安装商店版后禁用或卸载旧版，以免入口重复。两个扩展的 ID 不同，文件、图片、`markdownLive.*` 设置和 `markdownLive.editor` 关联可继续使用。

## 常用操作

下表列出编辑区获得焦点时的快捷键。macOS 使用 `⌘` 代替 `Ctrl`。若有快捷键冲突，可在命令面板搜索 `Markdown Live`，或在 VS Code 的“键盘快捷方式”中为命令设置按键。

| 操作 | 方法 |
| --- | --- |
| 排版 | 选中文字使用浮动工具栏，或按 `Ctrl+B` 加粗、`Ctrl+I` 斜体、`Ctrl+Alt+1` 至 `Ctrl+Alt+6` 设置标题 |
| 列表与引用 | 在段首输入 `- `、`1. ` 或 `> `，可用 `Tab` / `Shift+Tab` 调整列表层级 |
| 插入 | 空段落输入 `/` 或点击顶部“插入”，选择表格、图片、公式、Mermaid、脚注等 |
| 段落源码 | 点击段落左侧 `‹/›` 或按 `Ctrl+Shift+M`，按 `Esc` / `Ctrl+Enter` 返回排版 |
| 整篇源码 | 点击“打开源码 ↗”，在旁边的 VS Code 原生编辑器中打开对应位置 |
| 保存、撤销、重做 | `Ctrl+S`、`Ctrl+Z`、`Ctrl+Shift+Z`，共用 VS Code 文档历史 |
| 链接 | 选中文字按 `Ctrl+K`。清空地址可移除链接，按住 `Ctrl` 点击可打开链接 |
| 查找、替换 | `Ctrl+F`、`Ctrl+H`。按 `F3` / `Shift+F3` 切换匹配项 |
| 大纲 | `Ctrl+Shift+O` 打开或收起。筛选章节后点击标题跳转，窄窗口会自动收起侧栏 |
| 专注写作 | 点击“专注”隐藏工具和大纲，点击“退出专注”返回。可在设置中启用 `Ctrl+Shift+F` |
| 内容缩放 | `Ctrl` + 滚轮在 50%–200% 之间调整正文，工具栏大小不变。点击底部比例恢复 100% |
| 复制全文 | 使用排版工具栏的“复制 Markdown”或命令面板中的“复制全文 Markdown” |

默认情况下，`Ctrl+Shift+V` 在 Markdown 源码编辑器中打开 Markdown Live。将 `markdownLive.usePreviewShortcut` 设为 `false` 即可让出此快捷键。VS Code 内置侧边预览仍可用 `Ctrl+K` 再按 `V` 打开。

## 在正文与源码之间切换

将光标放在要修改的文字中，按 `Ctrl+Shift+M` 展开当前块的 CodeMirror 编辑器。列表、表格和 Pandoc 容器会连同外层语法一起展开。修改源码后按 `Esc` 或点击“完成”，光标会尽量回到对应文字。`Esc` 是返回排版，已输入的内容会保留。

![在正文原位置展开局部源码](images/inline-source.png)

要修改链接目标、脚注标识、围栏或注释，请使用段落源码或整篇源码。隐藏语法在排版中没有完全对应的字符，光标会靠近可编辑的文字。

## 表格与粘贴

- **编辑表格**　点击单元格，按 `Tab` / `Shift+Tab` 移动。底部工具栏可以增删行列、整列对齐。打开 `•••` 菜单可移动行列，第一行保留为表头。
- **选取与复制**　拖动跨过多个单元格即可框选。`•••` 还可选择整行、整列或整表。选择“复制 TSV”后可粘贴到电子表格。按 `Delete` / `Backspace` 清空选区，保留行列结构。
- **调整显示**　拖动单元格右边缘可改变列宽。宽表可横向滚动。“重置列宽”恢复自动布局。列宽只影响当前视图，不会写入 Markdown。
- **从电子表格粘贴**　先点起始单元格，再粘贴用制表符分列的数据。数据会覆盖目标区域，超出范围时扩展行列。在正文中粘贴可创建表格。需要明确指定格式时，在命令面板搜索“粘贴为表格（TSV）”。
- **选择粘贴方式**　自动识别不符合预期时，撤销后使用“按 Markdown 粘贴”或“粘贴为纯文本”。这些命令读取剪贴板文本。

GFM 表格不支持合并单元格、单元格内多段落或硬换行。导入前请先整理含换行的单元格。一次粘贴后的表格最多 50,000 个单元格。

## 代码、公式与图表

代码块顶部可修改语言、复制代码、切换行号和折叠。JavaScript、TypeScript、HTML、CSS、Markdown、Python、C/C++ 等常用语言支持高亮。较大的代码块或未知语言可能显示为普通文本，仍然可以编辑。行号和折叠状态不会写入文件。

行内 `$…$` 和块级 `$$…$$` 公式由 KaTeX 渲染。点击公式输入 LaTeX，例如输入 `\sqr` 后按 `Tab` 接受补全。选择分式、矩阵、求和等模板可在光标处插入或替换当前选区。

点击 `mermaid` 图表可修改源码。对已有图表应用流程图或时序图模板时，需要确认替换整图。公式或图表暂时无法渲染时，可点击错误提示继续编辑，源码仍会保留。

## 在长文中查找

选中文字后按 `Ctrl+F` 可带入查询。查找使用字面文本，范围包括标题、正文、列表、表格和图注。默认包含普通代码块，可取消“包含代码”。链接目标、图片路径、公式源码、Mermaid 源码和 Pandoc 围栏不参与匹配。

- 用 `Alt+C` 切换大小写匹配，`Alt+W` 切换全字匹配。字母、数字、组合标记和下划线构成单词。
- 在查找框按 `Enter` / `Shift+Enter` 切换匹配，按 `Esc` 关闭并保留选区。匹配较多时，仅为当前项附近的部分结果绘制高亮，仍可逐项遍历全部匹配。
- 在替换框按 `Enter` 替换一处，或点击“全部替换”。替换会保留同一段文字的格式与链接目标。跨越不同格式或链接边界的匹配会跳过并提示，可分段修改或改用源码。

状态栏显示字词、非空白字符、阅读时间估算、选区字符和任务进度。字词与阅读时间不计代码块、原始 HTML 和 frontmatter 等源码块。中日韩文字按字符统计，其他语言按单词统计。大纲、专注模式和缩放比例可随当前视图恢复。

## 图片与工作区信任

在受信任的工作区中，先保存文档，再粘贴截图或拖入图片。导入支持 PNG、JPEG、GIF、WebP、SVG 和 AVIF，单张上限为 25 MB。图片写入成功后插入相对路径，撤销插图会保留资源文件。双击图片可修改路径、替代文字或标题。

默认情况下，受信任工作区会自动加载文档引用的 HTTPS 图片。若希望逐张决定是否访问远程站点，请将 `markdownLive.remoteImages` 设为 `ask`，再点击要加载的图片。设为 `never` 可禁止远程图片。HTTP 图片不会加载。VS Code 受限模式下禁用远程图片、图片导入和外部链接打开。

## 保存与冲突恢复

浏览、缩放和切换源码视图不会主动重排文件。编辑时，扩展尽量只修改涉及的源码范围，保留未编辑块的标记、空行、注释、引用定义和 CRLF/LF。更改结构时可能采用标准 Markdown 排版。输入法组合期间不会提交正文的中间文本。

右上角的保存状态取自 VS Code 文档。若显示“未保存”，按 `Ctrl+S` 将修改写入磁盘。“同步中”表示编辑仍在提交给 VS Code。

外部修改与本次编辑范围不重叠时，扩展会尝试合并。若修改重叠、版本记录不足，或重载后发现未同步草稿，扩展会暂停编辑并提示处理。

1. 点击“比较并保留草稿”，在 VS Code 差异视图中检查文件与待恢复的 Markdown。
2. 保留需要的内容。恢复草稿在未命名文档中打开，需要独立副本时请另存为文件。
3. 点击“采用文件版本”后，扩展会先尝试打开恢复草稿，成功后再载入文件版本。

## 配置

在 VS Code 设置中搜索 `@ext:zJay.markdown-live-zjay`。

| 设置 | 默认值 | 含义 |
| --- | --- | --- |
| `markdownLive.language` | `auto` | 编辑区语言。`auto` 随 VS Code 显示语言，`zh` 中文，`en` 英文 |
| `markdownLive.usePreviewShortcut` | `true` | 在 Markdown 源码编辑器中用 `Ctrl+Shift+V` 打开可视化编辑 |
| `markdownLive.focusShortcut` | `false` | 启用后可用 `Ctrl+Shift+F` 切换专注模式 |
| `markdownLive.fontSize` | `16` | 正文字号，12–32 px |
| `markdownLive.lineHeight` | `1.7` | 行高倍数，1.2–2.5 |
| `markdownLive.contentWidth` | `900` | 正文最大宽度，480–1600 px |
| `markdownLive.assetsDirectory` | `assets/${documentName}` | 文档目录内的相对路径，`${documentName}` 为不含扩展名的文件名 |
| `markdownLive.remoteImages` | `https` | `https` 自动加载 HTTPS 图片，`ask` 点击加载单张，`never` 禁用远程图片 |

## 内容与兼容范围

支持常用 CommonMark 结构、GFM 表格、任务清单、删除线、自动链接和脚注。可编辑成对或嵌套的 Pandoc fenced Div，保留类名和属性。Figure 居中，Caption 使用图注样式，不加载 Word 模板。未闭合的围栏会保留为可见文字。

YAML/TOML frontmatter、原始 HTML 和链接定义可通过源码编辑。原始 HTML 中的脚本不会执行。扩展不提供 PDF / Word 导出、BibTeX / Zotero 集成或图表拖拽设计。
