import brandIcon from '../../media/markdown-live-icon.png';

const icon = (path: string) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const outline = icon('<path d="M9 5h11M9 12h11M9 19h11M4 5h.01M4 12h.01M4 19h.01"/>');
const search = icon('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>');
const focus = icon('<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>');
const glyph = {
  insert: icon('<path d="M12 5v14M5 12h14"/>'),
  source: icon('<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>'),
  native: icon('<path d="M12 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M14 3h7v7M21 3l-10 10"/>'),
  copy: icon('<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2"/>'),
  link: icon('<path d="m10 13 4-4m-8 6-1 1a4 4 0 0 0 6 6l4-4a4 4 0 0 0 0-6M18 9l1-1a4 4 0 0 0-6-6L9 6a4 4 0 0 0 0 6"/>'),
  unordered: icon('<path d="M9 5h12M9 12h12M9 19h12"/><g fill="currentColor" stroke="none"><circle cx="4" cy="5" r="1.5"/><circle cx="4" cy="12" r="1.5"/><circle cx="4" cy="19" r="1.5"/></g>'),
  ordered: icon('<path d="M10 6h11M10 12h11M10 18h11M3 5l2-1v5M3 9h4M3 15a2 2 0 1 1 3 2l-3 3h4"/>'),
  quote: icon('<path d="M3 6h7v7l-3 5H4l3-5H3zM14 6h7v7l-3 5h-3l3-5h-4z"/>'),
  undo: icon('<path d="M8 5 3 10l5 5M3 10h11a6 6 0 0 1 6 6v2"/>'),
  redo: icon('<path d="m16 5 5 5-5 5M21 10H10a6 6 0 0 0-6 6v2"/>'),
};
const chevron = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 4 4 4-4 4"/></svg>';

export const editorShell = `
  <header class="toolbar">
    <div class="identity" title="Markdown Live"><img class="brand-mark" src="${brandIcon}" width="44" height="44" alt="" aria-hidden="true" draggable="false"><div class="document-identity"><span id="document-name">Markdown Live</span><span class="identity-caption">Markdown Live</span></div></div>
    <nav aria-label="文档工具">
      <button data-action="outline" aria-expanded="false" aria-controls="outline" title="章节大纲 (Ctrl+Shift+O)">${outline}<span>大纲</span></button>
      <button data-action="insert" title="插入内容，也可在空段落输入 /" aria-haspopup="menu" aria-label="＋ 插入">${glyph.insert}<span>插入</span></button>
      <button data-action="find" title="查找替换 (Ctrl+F)">${search}<span>查找</span></button>
      <span class="separator"></span><button data-action="source" title="编辑当前段落源码 (Ctrl+Shift+M)">${glyph.source}<span>段落源码</span></button>
      <button data-action="native" title="在 VS Code 中打开对应源码">${glyph.native}<span>打开源码 ↗</span></button>
    </nav>
    <div class="toolbar-end"><button data-action="focus" aria-pressed="false" title="专注模式 (Ctrl+Shift+F)">${focus}<span id="focus-label">专注</span></button><button data-action="help" class="help-button" aria-label="快捷键帮助" title="快捷键帮助">?</button><span id="sync-state" role="status">载入中</span></div>
  </header>
  <div id="format-bar" class="format-bar" role="toolbar" aria-label="文字排版">
    <select id="block-type" aria-label="段落样式"><option value="paragraph">正文</option>${[1,2,3,4,5,6].map(n => `<option value="h${n}">标题 ${n}</option>`).join('')}<option value="code_block" disabled>代码块</option></select>
    <span class="separator"></span>
    <button data-action="bold" aria-label="粗体" aria-pressed="false" title="粗体 (Ctrl+B)"><b>B</b></button><button data-action="italic" aria-label="斜体" aria-pressed="false" title="斜体 (Ctrl+I)"><i>I</i></button><button data-action="strike" aria-label="删除线" aria-pressed="false" title="删除线"><s>S</s></button><button data-action="code" aria-label="行内代码" aria-pressed="false" title="行内代码 (Ctrl+&#96;)">${glyph.source}</button>
    <span class="separator"></span><button data-action="bullet" title="无序列表" aria-label="无序列表">${glyph.unordered}</button><button data-action="ordered" title="有序列表" aria-label="有序列表">${glyph.ordered}</button><button data-action="quote" title="引用" aria-label="引用">${glyph.quote}</button><button data-action="link" title="编辑链接 (Ctrl+K)">${glyph.link}<span>链接</span></button>
    <span class="separator"></span><button data-action="undo" aria-label="撤销" title="撤销 (Ctrl+Z)">${glyph.undo}</button><button data-action="redo" aria-label="重做" title="重做 (Ctrl+Shift+Z)">${glyph.redo}</button>
    <span class="format-spacer" aria-hidden="true"></span><button data-action="copy-markdown" title="复制整篇 Markdown">${glyph.copy}<span>复制 Markdown</span></button>
  </div>
  <div id="notice" role="status" hidden></div>
  <section id="conflict" hidden><div><strong>其他修改与当前编辑重叠</strong><p id="conflict-reason"></p></div><button id="recover">比较并保留草稿</button><button id="accept-remote">采用文件版本</button></section>
  <div class="workspace"><aside id="outline" aria-label="文档大纲" hidden><div class="outline-title"><span>文档大纲</span><span id="heading-count"></span></div><input id="outline-filter" type="search" placeholder="筛选章节…" aria-label="筛选章节"><div id="headings"></div><div class="outline-foot">点击章节，回到写作的位置</div></aside><main id="canvas"><div id="editor-viewport"><div id="editor"></div></div><p id="empty-hint" hidden>直接开始写作，或输入 <kbd>/</kbd> 插入内容</p></main><section id="find-bar" aria-label="查找替换" hidden><button class="find-toggle" data-action="toggle-replace" aria-label="切换替换" aria-expanded="false" aria-controls="replace-row" title="切换替换 (Ctrl+H)">${chevron}</button><div class="find-body"><div class="find-row"><div class="find-input-box" id="search-box"><input id="search" placeholder="查找" aria-label="查找全文" autocomplete="off"><button data-action="match-case" aria-label="区分大小写" aria-pressed="false" title="区分大小写 (Alt+C)">Aa</button><button data-action="match-word" aria-label="全字匹配" aria-pressed="false" title="全字匹配 (Alt+W)"><u>ab</u></button><button data-action="match-code" aria-label="包含代码" aria-pressed="true" title="包含代码">${glyph.source}</button></div><span id="match-count" role="status"></span><div class="find-nav"><button data-action="find-prev" aria-label="上一个匹配" title="上一个匹配 (Shift+Enter / Shift+F3)">↑</button><button data-action="find-next" aria-label="下一个匹配" title="下一个匹配 (Enter / F3)">↓</button><button data-action="close-find" aria-label="关闭查找" title="关闭 (Esc)">×</button></div></div><div id="replace-row" class="find-row replace-row" hidden><div class="find-input-box"><input id="replacement" placeholder="替换" aria-label="替换为" autocomplete="off"></div><div class="find-nav"><button data-action="replace" title="替换 (Enter)">替换</button><button data-action="replace-all" title="全部替换 (Ctrl+Alt+Enter)">全部替换</button></div></div></div></section></div>
  <div id="bubble" class="floating-tools" role="toolbar" aria-label="选中文字排版" hidden><button data-action="bold" title="粗体 (Ctrl+B)"><b>B</b></button><button data-action="italic" title="斜体 (Ctrl+I)"><i>I</i></button><button data-action="strike" title="删除线"><s>S</s></button><button data-action="code" title="行内代码">&lt;/&gt;</button><button data-action="link" title="编辑链接 (Ctrl+K)">链接</button></div>
  <button id="source-handle" title="编辑此段落源码" aria-label="编辑此段落源码" hidden>‹/›</button>
  <div id="insert-menu" class="popup-menu" role="menu" aria-label="插入内容" hidden></div>
  <div id="table-tools" class="table-tools" hidden><span>表格</span><button data-action="row-add">＋ 行</button><button data-action="col-add">＋ 列</button><button data-action="row-delete">删行</button><button data-action="col-delete">删列</button><button data-action="align-left">左对齐</button><button data-action="align-center">居中</button><button data-action="align-right">右对齐</button><button data-action="table-delete">删除表格</button></div>
  <dialog id="form-dialog" aria-labelledby="form-title"><form method="dialog"><h2 id="form-title"></h2><div id="form-fields"></div><div class="dialog-actions"><button value="cancel" formnovalidate>取消</button><button id="form-submit" value="ok" class="primary">确定</button></div></form></dialog>
  <dialog id="help-dialog" aria-labelledby="help-title"><form method="dialog"><h2 id="help-title">写作快捷键</h2><p class="help-description">在正文、公式与段落源码之间顺畅切换。</p><dl class="shortcut-list">${[
    ['保存文档', 'Ctrl / ⌘ + S'], ['撤销 / 重做', 'Ctrl / ⌘ + Z / Shift + Z'], ['缩放内容', 'Ctrl / ⌘ + 鼠标滚轮'], ['恢复 100% 缩放', '点击底部缩放比例'], ['粗体 / 斜体', 'Ctrl / ⌘ + B / I'], ['编辑链接', 'Ctrl / ⌘ + K'], ['查找 / 替换', 'Ctrl / ⌘ + F / H'], ['切换匹配项', 'Enter / Shift + Enter / F3'], ['段落源码', 'Ctrl / ⌘ + Shift + M'], ['专注模式', 'Ctrl / ⌘ + Shift + F'], ['切换大纲', 'Ctrl / ⌘ + Shift + O'], ['标题 1–6', 'Ctrl / ⌘ + Alt + 1–6'], ['离开公式 / 源码', 'Esc / Ctrl / ⌘ + Enter'], ['插入内容', '空段落输入 /'], ['表格下一个单元格', 'Tab / Shift + Tab'],
  ].map(([label,key]) => `<div${label === '专注模式' ? ' id="focus-shortcut"' : ''}><dt>${label}</dt><dd><kbd>${key}</kbd></dd></div>`).join('')}</dl><div class="dialog-actions"><button class="primary">继续写作</button></div></form></dialog>
  <footer><span id="section-label">Markdown</span><span id="document-stats" title="字词与阅读时间统计不含代码块和源码块"></span><span id="selection-stats"></span><span id="mode-label">直接编辑 · Markdown</span><button id="content-zoom" data-action="reset-zoom" aria-label="内容缩放 100%，点击恢复 100%" title="Ctrl + 鼠标滚轮缩放内容（50%–200%）；点击恢复 100%">100%</button><span id="reading-progress" title="阅读进度">0%</span></footer>`;
