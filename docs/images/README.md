# 界面截图

这些图片拍摄于 2026 年 12 月 29 日，展示 Markdown Live by zJay 0.3.0 的中文界面。截图来自 1200 × 830 的 Chromium 独立预览页，使用同一篇虚构的接口响应时间实验笔记。表中的数据仅用于演示编辑器。

| 文件 | 内容 |
| --- | --- |
| `editor-light.png` | 浅色主题下选中文字，显示浮动工具栏、大纲、行内公式、TypeScript 语法高亮、行号和表格 |
| `editor-dark.png` | 使用 VS Code 深色主题变量显示相同内容与选区 |
| `inline-source.png` | 在原段落位置展开 Markdown 源码，周围公式、代码和表格仍然可见 |

中英文 README 通过 `<picture>` 选择明暗主题。拍摄时核对了每张截图对应的 Markdown 文本，切换主题、打开及关闭段落源码均未改变文档内容，浏览器没有报告页面错误。独立预览不写入工作区，宿主验证另见 [VALIDATION.md](../../VALIDATION.md)。
