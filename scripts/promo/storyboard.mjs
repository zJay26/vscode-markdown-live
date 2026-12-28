// Single source of truth for the promo: timing, copy and layout.
// Imported by the Node scripts and by stage.html in the browser.
export const FPS = 60, DURATION = 50, BPM = 120;

export const FORMATS = {
  landscape: { width: 1920, height: 1080, viewport: { width: 1000, height: 720 }, dpr: 2 },
  portrait: { width: 1080, height: 1920, viewport: { width: 700, height: 875 }, dpr: 2.2 },
};

// Moments the viewer's gaze lands on the other pane; the gaps shrink on purpose.
// The soundtrack pans one note to the matching side for each landing.
export const GAZE = [3.5, 5.5, 6.5, 7.25, 7.75, 8.125, 8.5, 8.75, 8.875, 9, 9.125, 9.25, 9.375];
export const HOOK = 3, FREEZE = 9.5, IMPACT = 11, TITLE = 14, END = 46; // HOOK: the opening line gives way to the two panes
export const TYPING = 1.35; // seconds the opening line takes to type

export const SCENES = [
  { id: 'open', start: 17, end: 21 },
  { id: 'write', start: 21, end: 27 },
  { id: 'table', start: 27, end: 31 },
  { id: 'math', start: 31, end: 35 },
  { id: 'diagram', start: 35, end: 39 },
  { id: 'source', start: 39, end: 43 },
  { id: 'file', start: 43, end: 46 },
];

// '|' marks the line break used where a caption is narrow.
export const COPY = {
  zh: {
    hook: [['# ', '在 VS Code 里写 Markdown，'], ['', '你在看', '**', '哪一边', '**', '？']],
    pain: ['左边，写源码。', '右边，看预览。', '再找回刚才那一行。'],
    question: '非得两栏吗？',
    merge: '合成一栏。',
    tagline: 'VS Code 里的|所见即所得 Markdown 编辑器',
    scenes: {
      open: ['打开 .md，', '*点一下|就能写*'],
      write: ['直接写在', '*排版里*'],
      table: ['表格，', '*点进去就改*'],
      math: ['公式，', '*边改边看*'],
      diagram: ['图表，', '*也一样*'],
      source: ['想看源码？', '*只展开|这一段*'],
      file: ['不离开| VS Code，', '*还是你的 .md*'],
    },
    store: 'VS Code 扩展商店搜索',
    open: '打开 .md，一键开写',
    free: '免费 · 开源',
  },
  en: {
    hook: [['# ', 'Markdown in VS Code.'], ['', 'Which ', '**', 'side', '**', ' are you looking at?']],
    pain: ['Source on the left.', 'Preview on the right.', 'Now find your line again.'],
    question: 'Need two panes?',
    merge: 'One pane.',
    tagline: 'WYSIWYG Markdown,|inside VS Code',
    scenes: {
      open: ['Open a .md,', '*click,|then write*'],
      write: ['Type right', '*in the page*'],
      table: ['Tables?', '*Click and edit*'],
      math: ['Math,', '*live as|you type*'],
      diagram: ['Diagrams,', '*too*'],
      source: ['Need source?', '*Just this|paragraph*'],
      file: ['Never leave|VS Code.', '*Still your|.md file*'],
    },
    store: 'Search VS Code Extensions',
    open: 'Open a .md file and start writing',
    free: 'Free · Open source',
  },
};

// What the recording types, and what each scene must leave in the Markdown.
export const SCRIPT = {
  zh: {
    title: '灵感手记', intro: '把一闪而过的想法，写成清晰的笔记。', heading: '今天的灵感',
    sentence: '让想法，在纸面上直接成形。', bold: '直接成形', typing: .095,
    task: '完成初稿', cell: '进行中', cellNew: '已完成',
    diagram: '\nC --> D[反馈]\nD --> A', diagramText: '反馈',
    paragraph: '需要精确控制时', source: '，**只改这一段**。', sourceBold: '只改这一段',
    outline: '源码', name: '灵感手记.md',
  },
  en: {
    title: 'Idea Notes', intro: 'Turn a passing thought into a clear note.', heading: 'Today’s idea',
    sentence: 'Let it take shape right on the page.', bold: 'right on the page', typing: .04,
    task: 'Finish the draft', cell: 'In progress', cellNew: 'Done',
    diagram: '\nC --> D[Learn]\nD --> A', diagramText: 'Learn',
    paragraph: 'When you need precision', source: ', **edit just this part**.', sourceBold: 'edit just this part',
    outline: 'The source', name: 'idea-notes.md',
  },
};
export const MATH_CHUNKS = ['\\sum', '_{n=1}', '^{\\infty}', ' \\frac{1}{n^2}', ' =', ' \\frac{\\pi^2}{6}'];
