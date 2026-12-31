import { dynamicTerms } from './dynamic-terms';

const labels: Record<string, string> = {
  '文档工具': 'Document tools', '大纲': 'Outline', '章节大纲 (Ctrl+Shift+O)': 'Outline (Ctrl+Shift+O)',
  '插入': 'Insert', '＋ 插入': 'Insert', '插入内容，也可在空段落输入 /': 'Insert content or type / in an empty paragraph',
  '查找': 'Find', '查找替换 (Ctrl+F)': 'Find and replace (Ctrl+F)',
  '段落源码': 'Block source', '编辑当前段落源码 (Ctrl+Shift+M)': 'Edit block source (Ctrl+Shift+M)',
  '打开源码 ↗': 'Open source', '在 VS Code 中打开对应源码': 'Open source in VS Code',
  '专注': 'Focus', '退出专注': 'Exit focus', '专注模式 (Ctrl+Shift+F)': 'Focus mode (Ctrl+Shift+F)',
  '快捷键帮助': 'Keyboard shortcuts', '载入中': 'Loading',
  '文字排版': 'Formatting', '段落样式': 'Paragraph style', '正文': 'Paragraph', '代码块': 'Code block',
  '粗体': 'Bold', '斜体': 'Italic', '删除线': 'Strikethrough', '行内代码': 'Inline code',
  '无序列表': 'Bullet list', '有序列表': 'Numbered list', '引用': 'Quote',
  '链接': 'Link', '编辑链接': 'Edit link', '撤销': 'Undo', '重做': 'Redo',
  '复制 Markdown': 'Copy Markdown', '复制整篇 Markdown': 'Copy entire Markdown document',
  '其他修改与当前编辑重叠': 'Changes overlap your edits', '比较并保留草稿': 'Compare and keep draft',
  '采用文件版本': 'Use file version', '文档大纲': 'Document outline',
  '筛选章节': 'Filter headings', '筛选章节…': 'Filter headings…', '点击章节，回到写作的位置': 'Select a heading to jump to its section',
  '直接开始写作，或输入': 'Start writing or type', '插入内容': 'Insert content',
  '查找替换': 'Find and replace', '切换替换': 'Toggle replace', '查找全文': 'Find in document',
  '包含代码': 'Include code', '区分大小写': 'Match case', '全字匹配': 'Match whole word', '上一个匹配': 'Previous match',
  '下一个匹配': 'Next match', '关闭查找': 'Close find', '关闭': 'Close',
  '替换': 'Replace', '替换为': 'Replace with', '全部替换': 'Replace all',
  '选中文字排版': 'Format selected text', '编辑此段落源码': 'Edit block source',
  '表格': 'Table', '＋ 行': '＋ Row', '＋ 列': '＋ Column', '删行': 'Delete row', '删列': 'Delete column',
  '左对齐': 'Align left', '居中': 'Center', '右对齐': 'Align right', '删除表格': 'Delete table',
  '表格操作': 'More table actions', '选择整行': 'Select row', '选择整列': 'Select column',
  '上移行': 'Move row up', '下移行': 'Move row down', '左移列': 'Move column left', '右移列': 'Move column right',
  '选择整表': 'Select table', '复制 TSV': 'Copy TSV', '重置列宽': 'Reset widths', '清空选中': 'Clear cells',
  '取消': 'Cancel', '确定': 'OK', '写作快捷键': 'Writing shortcuts',
  '在正文、公式与段落源码之间顺畅切换。': 'Move between text, equations and block source.',
  '保存文档': 'Save document', '撤销 / 重做': 'Undo / redo', '缩放内容': 'Zoom', '鼠标滚轮': 'Mouse wheel',
  '恢复 100% 缩放': 'Reset zoom', '点击底部缩放比例': 'Click the zoom indicator',
  '粗体 / 斜体': 'Bold / italic', '查找 / 替换': 'Find / replace', '切换匹配项': 'Navigate matches',
  '专注模式': 'Focus mode', '切换大纲': 'Toggle outline', '标题 1–6': 'Headings 1–6',
  '离开公式 / 源码': 'Leave equation / source', '空段落输入 /': 'Type / in an empty paragraph',
  '表格下一个单元格': 'Next / previous table cell', '继续写作': 'Back to writing',
  '字词与阅读时间统计不含代码块和源码块': 'Word count and reading time exclude code and source blocks',
  '直接编辑': 'Editing', '只读': 'Read-only', '切换只读': 'Toggle read-only', '跳到下一个问题 (F8)': 'Go to next problem (F8)',
  '移动当前行或段落': 'Move line or block', '向上 / 向下复制': 'Copy up / down', '删除当前行或段落': 'Delete line or block', '重命名标题或链接': 'Rename heading or link', '下一个问题': 'Next problem',
  '阅读进度': 'Reading progress',
  '内容缩放 100%，点击恢复 100%': 'Content zoom 100%, click to reset',
  'Ctrl + 鼠标滚轮缩放内容（50%–200%）；点击恢复 100%': 'Ctrl + mouse wheel to zoom (50%–200%). Click to reset.',
  'Ctrl / ⌘ + 鼠标滚轮': 'Ctrl / ⌘ + mouse wheel',
  '代码语言': 'Code language', '语言': 'Language', '折叠代码': 'Fold code', '展开代码': 'Expand code',
  '复制': 'Copy', '复制代码': 'Copy code', '隐藏行号': 'Hide line numbers', '显示行号': 'Show line numbers',
  '编辑公式': 'Edit equation', '编辑 Mermaid 图表': 'Edit Mermaid diagram', '源码编辑区': 'Source editor',
  '插入模板': 'Insert template', '流程图': 'Flowchart', '时序图': 'Sequence diagram',
  '替换当前图表？': 'Replace this diagram?', '替换整图': 'Replace diagram',
  '分式': 'Fraction', '矩阵': 'Matrix', '求和': 'Sum', '根号': 'Square root', '积分': 'Integral', '极限': 'Limit',
  '图表暂时无法渲染 · 点击修改': 'Cannot render diagram. Click to edit.',
  '公式暂时无法渲染 · 点击修改': 'Cannot render equation. Click to edit.',
  '完成': 'Done', '命令补全': 'Completions',
  '开始': 'Start', '结束': 'End', '消息': 'Message', '回复': 'Reply',
};
for (let n = 1; n <= 6; n++) labels['标题 ' + n] = 'Heading ' + n;

type Language = 'zh' | 'en';
let language: Language = 'zh';
const changes = new Set<() => void>();
export function onLanguageChange(refresh: () => void) {
  changes.add(refresh);
  return () => { changes.delete(refresh); };
}

function translate(message: string): string {
  if (language === 'zh') return message;
  if (Object.hasOwn(labels, message)) return labels[message];
  if (Object.hasOwn(dynamicTerms, message)) return dynamicTerms[message];
  const shortcut = /^(.*)( \([^)]+\))$/.exec(message);
  if (shortcut && Object.hasOwn(labels, shortcut[1])) return labels[shortcut[1]] + shortcut[2];
  return message;
}

const macOS = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export function t(message: string): string {
  const value = translate(message).replaceAll('Ctrl / ⌘', 'Ctrl');
  return macOS ? value.replaceAll('Ctrl', 'Cmd').replaceAll('Alt+', 'Option+') : value;
}

// Bind the original controls once, before the editor mounts. Only their text
// nodes and UI attributes participate in future language changes. No search or
// substitution runs over the document, outline entries, user inputs or filename.
function bindShell() {
  const refresh: Array<() => void> = [];
  const collect = (element: Element) => {
    if (element.matches('#editor, #headings, #section-label, #mode-label, #theme-toggle, #problems, #form-fields, #form-title, #notice, #conflict-reason')) return;
    for (const name of ['title', 'aria-label', 'placeholder']) {
      const original = element.getAttribute(name);
      if (original) refresh.push(() => element.setAttribute(name, t(original)));
    }
    for (const node of element.childNodes) {
      if (node instanceof Element) collect(node);
      else if (node instanceof Text) {
        const key = node.data.trim();
        if (!Object.hasOwn(labels, key) && element.tagName !== 'KBD') continue;
        const original = node.data;
        refresh.push(() => {
          const label = element.id === 'empty-hint' && key === '插入内容' && language === 'en' ? 'to insert content' : t(key);
          node.data = original.replace(key, label);
        });
      }
    }
  };
  collect(document.getElementById('app')!);
  return () => { for (const update of refresh) update(); };
}
let updateShell: (() => void) | undefined;
let usesFocusShortcut: boolean | undefined;
export function setLanguage(next: Language, focusShortcut = true) {
  const changed = !updateShell || language !== next;
  if (!changed && usesFocusShortcut === focusShortcut) return;
  if (changed) {
    language = next;
    document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en';
    updateShell ??= bindShell();
    updateShell();
    // A CodeMirror reconfiguration may detach and re-register its observer.
    for (const refresh of [...changes]) refresh();
  }
  usesFocusShortcut = focusShortcut;
  document.getElementById('focus-shortcut')!.hidden = !focusShortcut;
  document.querySelector<HTMLButtonElement>('[data-action="focus"]')!.title = t(focusShortcut ? '专注模式 (Ctrl+Shift+F)' : '专注模式');
}
