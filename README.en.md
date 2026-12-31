<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=zJay.markdown-live-zjay">
    <img src="https://raw.githubusercontent.com/zJay26/vscode-markdown-live/main/media/markdown-live-icon.png" width="144" height="144" alt="Markdown Live: a soft Z, MD and selected text" />
  </a>
</p>

<h1 align="center">Markdown Live<sub><sub><p align="right"><sup>by zJay</sup></p></sub></sub></h1>

<p align="center">
  <strong>Write in the rendered page. Keep the freedom of Markdown.</strong><br />
  A source-preserving WYSIWYG Markdown editor for VS Code.
</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=zJay.markdown-live-zjay"><img src="https://img.shields.io/badge/Marketplace-install-2767df?style=flat-square" alt="Install from Marketplace" /></a>
  <a href="https://github.com/zJay26/vscode-markdown-live/releases"><img src="https://img.shields.io/github/downloads/zJay26/vscode-markdown-live/total?style=flat-square" alt="Total downloads" /></a>
  <a href="https://github.com/zJay26/vscode-markdown-live/actions/workflows/ci.yml"><img src="https://github.com/zJay26/vscode-markdown-live/actions/workflows/ci.yml/badge.svg" alt="Type checks, core tests and build" /></a>
  <img src="https://img.shields.io/badge/VS_Code-1.96%2B-2767df?style=flat-square" alt="VS Code 1.96 or later" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-23956f?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  <a href="README.md">简体中文</a> · <strong>English</strong><br />
  <a href="https://marketplace.visualstudio.com/items?itemName=zJay.markdown-live-zjay"><strong>Install extension</strong></a> ·
  <a href="#demos">Demos</a> ·
  <a href="docs/usage.md">User guide (中文)</a> ·
  <a href="CHANGELOG.md">Changelog (中文)</a> ·
  <a href="https://github.com/zJay26/vscode-markdown-live/issues/new/choose">Report an issue</a>
</p>

## Demos

**Open and write → navigate, edit math and diagrams → refine a block's source.** Follow one document through a continuous half-minute workflow, with the outline visible throughout the editor scenes.

![Open Markdown Live, write directly, navigate to math and diagrams, then edit a block's source](https://raw.githubusercontent.com/zJay26/vscode-markdown-live/7e94a52aaf138b08d8cfe054d6707924a97b604c/docs/demo/overview.gif)

<sub>The opening simulates VS Code's source editor. The remaining scenes use the real editor's browser preview and a [public sample document](docs/demo/sample.md). Timing is choreographed for the demonstration. No personal files are shown. See the [capture notes](docs/demo/README.md) and [validation records](VALIDATION.md). The demo uses the Chinese interface. English is also available.</sub>

<details>
<summary>Static light and dark theme preview</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/zJay26/vscode-markdown-live/main/docs/images/editor-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/zJay26/vscode-markdown-live/main/docs/images/editor-light.png" />
  <img src="https://raw.githubusercontent.com/zJay26/vscode-markdown-live/main/docs/images/editor-light.png" alt="Markdown Live static preview: selected text, outline, math, a table and tasks" />
</picture>

<sub>Captured in the standalone browser preview. See the [block source example](docs/images/inline-source.png) and [screenshot notes](docs/images/README.md).</sub>

</details>

## Start writing in three steps

1. Install from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=zJay.markdown-live-zjay), or search for `@id:zJay.markdown-live-zjay` in VS Code's Extensions view.
2. Open a `.md` or `.markdown` file. Click the blue **Z / MD** title-bar icon or press **Ctrl+Shift+V** in the source editor.
3. Click the rendered text and write. Select text to format it and press **Ctrl+S** to save.

In VSCodium, Cursor and other editors based on VS Code, search the Extensions view for `zJay.markdown-live-zjay`. If it is not listed, install the VSIX. VS Code 1.96 or later is required as the base; VSCodium has been tested.

You can also install from the terminal or download a VSIX from [GitHub Releases](https://github.com/zJay26/vscode-markdown-live/releases/latest).

```sh
code --install-extension zJay.markdown-live-zjay
```

The editor follows VS Code's display language by default. Set `markdownLive.language` to `en` for English or `zh` for Chinese. On macOS use `⌘` in place of `Ctrl`. In a Remote WSL window, install the extension in the corresponding WSL environment.

Default editor associations stay unchanged. Run **Markdown Live: Use as Default Markdown Editor** to open Markdown files here by default. To keep `Ctrl+Shift+V` for VS Code's built-in preview, set `markdownLive.usePreviewShortcut` to `false`. The side preview is still available with `Ctrl+K` followed by `V`.

## What you can do

| Task | How it works |
| --- | --- |
| **Write and format** | Select text to format it, or type `/` in an empty paragraph to insert a heading, list, quote, table or footnote. No toolbar takes space above the page unless you turn it on from the title bar |
| **Choose light or dark** | The theme button in the footer changes the editor on its own. It follows VS Code by default |
| **See changes and problems** | Uncommitted Git changes and dead links are marked beside the text. Press `F8` to step through problems |
| **Rename headings** | Press `F2` on a heading to update every link to it |
| **Edit a block's source** | Press `Ctrl+Shift+M` to edit the current block in CodeMirror and `Esc` to return to the corresponding text. Open the native editor for the full source |
| **Work with tables** | Paste spreadsheet data, drag to select cells and use `•••` to copy TSV or move rows and columns. Drag a column edge to resize it for the current view |
| **Write code samples** | Choose the language, toggle line numbers, fold a block or copy the code. Common languages support syntax highlighting |
| **Edit math and diagrams** | Click a KaTeX equation for LaTeX completion and templates. Click a Mermaid diagram to edit its source |
| **Add images** | Paste a screenshot or drop an image to save it alongside the document and insert a relative path |
| **Find and replace** | `Ctrl+F` / `Ctrl+H` search visible text. Ordinary code blocks are included by default. Replacements skip matches crossing formatting or link boundaries |
| **Navigate longer documents** | `Ctrl+Shift+O` opens a filterable outline. `Ctrl` + mouse wheel scales the document from 50% to 200%. Track reading progress, word counts and tasks in the status bar |

Search for `Markdown Live` in the Command Palette to paste as Markdown, plain text or a TSV table. Choose **Toggle Focus Mode** to hide the toolbar and outline. Enable `markdownLive.focusShortcut` to toggle focus mode with `Ctrl+Shift+F`.

## Your files stay yours

- **Plain Markdown.** Edits touch only the affected source and preserve other markers, blank lines, comments, definitions and line endings. Splitting paragraphs or adding list items and table rows keeps the markers, indentation, numbering and alignment already used in the file.
- **Native save and undo.** The editor uses VS Code's document history. It tries to merge independent edits using their actual positions. When changes overlap or positions are uncertain, editing pauses and you can compare the recovery draft with the current file.
- **Image privacy.** New images go to `assets/<document-name>/` by default. Trusted workspaces load HTTPS images automatically. Set `markdownLive.remoteImages` to `ask` to load individual images on click, or `never` to block remote images.
- **Offline editing.** The extension bundles fonts, scripts and renderers. Restricted Mode disables remote images, image imports and opening external links.

## Current limits

GFM tables cannot represent merged cells or hard breaks within cells. Pandoc containers preserve attributes and support Figure / Caption layout without loading Word template styles. The extension does not provide PDF / Word export, BibTeX / Zotero integration or drag-and-drop diagram design.

See the [validation records](VALIDATION.md) for tested platforms, Remote WSL coverage and physical Chinese IME testing.

## Development and contributions

Requires **Node.js 22+**, npm and **VS Code 1.96+**.

```sh
git clone https://github.com/zJay26/vscode-markdown-live.git
cd vscode-markdown-live
npm ci
npm run dev
```

The standalone preview uses browser storage and does not write workspace files. Run `npm test` for core regressions and `npm run benchmark` to measure document updates and host edit merging. The [development guide](docs/development.md) covers browser, VS Code host and installed VSIX tests.

**TypeScript · VS Code Custom Editor · Milkdown / ProseMirror · CodeMirror 6 · KaTeX · Mermaid**

| Document | Contents |
| --- | --- |
| [User guide](docs/usage.md) | Installation, shortcuts, settings and migration from the old local build |
| [Development](docs/development.md) | Build, tests, benchmarks and project structure |
| [Releasing and updating](docs/releasing.md) | GitHub Releases, Marketplace publishing and local updates |
| [Contributing](CONTRIBUTING.md) | Reproducible issues, changes and validation |
| [Validation](VALIDATION.md) | Test environments, results and limitations |
| [Changelog](CHANGELOG.md) | Changes by version |

The linked guides are in Chinese. [Issue reports](https://github.com/zJay26/vscode-markdown-live/issues/new/choose) in English or Chinese are welcome.

## License and acknowledgements

[MIT License](LICENSE). Third-party dependencies retain their own licenses. Production packages include their license notices. Thank you to the open-source projects that make editing and rendering possible.

---

<p align="center">
  <strong>Made by <a href="https://github.com/zJay26">zJay</a></strong><br />
  Also explore <a href="https://github.com/zJay26/zClip">zClip · local video editing</a> and <a href="https://github.com/zJay26/codex-usage">codex-usage · Codex usage analytics</a>.
</p>
