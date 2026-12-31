import * as vscode from 'vscode';
import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

export async function run() {
  const report: {name:string;passed:boolean;error?:string}[]=[];
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  if(!folder) throw new Error('Host tests require an isolated workspace');
  const extension = vscode.extensions.getExtension('zJay.markdown-live-zjay')!;
  const provider = await extension.activate();
  const uri=vscode.Uri.joinPath(folder,'宿主验证.md');
  const original='# 标题\r\n\r\n正文\r\n\r\n<!-- keep -->\r\n';
  await vscode.workspace.fs.writeFile(uri,new TextEncoder().encode(original));
  const doc=await vscode.workspace.openTextDocument(uri);
  const messages:any[]=[];
  // The protocol uses real VS Code TextDocuments and WorkspaceEdits; the transport
  // is captured here so failures are deterministic and inspectable.
  const panel={webview:{postMessage:(m:any)=>{messages.push(m);return Promise.resolve(true);}}};
  const session=provider.sessionFor(doc);
  // A command that opens a picker never returns. Name it instead of using up the CI job.
  const limited=async<T>(what:string,work:PromiseLike<T>)=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{return await Promise.race([work,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error(`No answer within 45 s: ${what}`)),45000);})]);}
    finally{clearTimeout(timer);}
  };
  async function check(name:string,fn:()=>Promise<void>){console.log(`[host test] ${name}`);try{await limited(name,fn());report.push({name,passed:true});}catch(e:any){report.push({name,passed:false,error:e.stack??e.message});}}
  await check('local edit preserves CRLF and comments',async()=>{
    await provider.handleMessage(session,panel,{type:'edit',id:'first',version:doc.version,edits:[{from:original.indexOf('正文')+2,to:original.indexOf('正文')+2,text:'修改'}]});
    assert.equal(doc.getText(),original.replace('正文','正文修改'));assert.equal(messages.at(-1).type,'ack');assert.equal('text' in messages.at(-1),false);assert.equal(messages.at(-1).dirty,true);assert.equal(doc.isDirty,true);
  });
  await check('native undo redo shares document history',async()=>{
    await vscode.window.showTextDocument(doc);
    await vscode.commands.executeCommand('undo');assert.equal(doc.getText(),original);
    await vscode.commands.executeCommand('redo');assert.equal(doc.getText(),original.replace('正文','正文修改'));
  });
  await check('stale disjoint edit rebases; overlap keeps file untouched',async()=>{
    const baseVersion=doc.version;
    const editor=await vscode.window.showTextDocument(doc);await editor.edit(e=>e.insert(new vscode.Position(0,2),'外部'));
    await provider.handleMessage(session,panel,{type:'edit',id:'rebase',version:baseVersion,edits:[{from:original.indexOf('正文'),to:original.indexOf('正文'),text:'本地'}]});
    assert.equal(messages.at(-1).type,'ack');assert.equal(messages.at(-1).text,doc.getText());assert.ok(messages.at(-1).changes?.length);assert.ok(doc.getText().includes('# 外部标题'));assert.ok(doc.getText().includes('本地正文'));
    const before=doc.getText();await provider.handleMessage(session,panel,{type:'edit',id:'conflict',version:baseVersion,edits:[{from:2,to:4,text:'重叠'}]});
    assert.equal(messages.at(-1).type,'conflict');assert.equal(doc.getText(),before);
  });
  await check('bad edit requests are rejected without changing the document', async () => {
    const before = doc.getText();
    for (const edits of [[null], [{ from: -1, to: 0, text: 'ignored' }], [{ from: before.length + 1, to: before.length + 1, text: 'ignored' }]]) {
      await provider.handleMessage(session, panel, { type: 'edit', id: 'malformed', version: doc.version, edits });
      assert.equal(messages.at(-1).type, 'conflict');
      assert.equal(doc.getText(), before);
    }
    await provider.handleMessage(session, panel, null);
    assert.equal(messages.at(-1).type, 'error');
  });
  await check('save persists exact UTF-8 file and confirms clean state',async()=>{await provider.handleMessage(session,panel,{type:'save'});assert.equal(doc.isDirty,false);assert.equal(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)),doc.getText());assert.deepEqual(messages.at(-1),{type:'saved',success:true,dirty:false});});
  await check('repeated save of a clean document reports success',async()=>{
    await provider.handleMessage(session,panel,{type:'save'});
    await provider.handleMessage(session,panel,{type:'save'});
    assert.deepEqual(messages.at(-1),{type:'saved',success:true,dirty:false});
    assert.equal(doc.isDirty,false);
  });
  await check('webview save converges with a concurrent native save',async()=>{
    const editor=await vscode.window.showTextDocument(doc);
    await editor.edit(e=>e.insert(doc.positionAt(doc.getText().length),'\r\n并发保存\r\n'));
    await Promise.all([doc.save(),provider.handleMessage(session,panel,{type:'save'})]);
    assert.deepEqual(messages.at(-1),{type:'saved',success:true,dirty:false});
    assert.equal(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)),doc.getText());
  });
  await check('image import writes bytes before returning relative path',async()=>{
    const bytes=Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6P6sAAAAASUVORK5CYII=','base64'));
    await provider.handleMessage(session,panel,{type:'image',id:'image',name:'截图.png',bytes});const response=messages.at(-1);assert.equal(response.type,'image');assert.ok(response.path?.startsWith('assets/宿主验证/'));assert.deepEqual(Array.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder,response.path))),bytes);
  });
  await check('image imports accept a binary buffer and reject out-of-scope image URLs', async () => {
    const bytes = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6P6sAAAAASUVORK5CYII=', 'base64'));
    await provider.handleMessage(session, panel, { type: 'image', id: 'buffer', name: 'pasted.png', bytes: bytes.buffer });
    const path = messages.at(-1).path;
    assert.ok(path);
    assert.deepEqual(Array.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder, path))), Array.from(bytes));
    const viewer = { webview: { ...panel.webview, asWebviewUri: (uri: vscode.Uri) => uri } };
    const blocked = ['http://example.org/photo.png', '../workspace-outside/image.png', 'mailto:example@example.org'];
    await provider.handleMessage(session, viewer, { type: 'resolveImages', paths: [...blocked, path] });
    const { urls } = messages.at(-1);
    for (const url of blocked) assert.equal(urls[url], '');
    assert.ok(urls[path]);
  });
  await check('image failures do not change the document',async()=>{const before=doc.getText();await provider.handleMessage(session,panel,{type:'image',id:'bad',name:'bad.png',bytes:[]});assert.ok(messages.at(-1).error);assert.equal(doc.getText(),before);});
  await check('imported paths with percent and fragment characters resolve to the file on disk', async () => {
    const special = vscode.Uri.joinPath(folder, 'figure #50%.md');
    await vscode.workspace.fs.writeFile(special, new Uint8Array());
    const imageSession = { ...session, document: await vscode.workspace.openTextDocument(special) };
    const viewer = { webview: { ...panel.webview, asWebviewUri: (uri: vscode.Uri) => uri } };
    await provider.handleMessage(imageSession, viewer, { type: 'image', id: 'special', name: 'plot.png', bytes: [1, 2, 3] });
    const path = messages.at(-1).path;
    assert.ok(path.includes('%23') && path.includes('%25'));
    await provider.handleMessage(imageSession, viewer, { type: 'resolveImages', paths: [path, 'unsupported:example'] });
    const { urls } = messages.at(-1);
    assert.deepEqual(Array.from(await vscode.workspace.fs.readFile(vscode.Uri.parse(urls[path]))), [1, 2, 3]);
    assert.equal(urls['unsupported:example'], '');
  });
  await check('untitled image import requests a saved document before writing anything', async () => {
    const untitled = await vscode.workspace.openTextDocument({ language: 'markdown', content: 'draft' });
    await provider.handleMessage({ ...session, document: untitled }, panel, { type: 'image', id: 'untitled', name: 'plot.png', bytes: [1] });
    assert.match(messages.at(-1).error, /先保存文档|save/i);
    assert.equal(untitled.getText(), 'draft');
  });
  await check('native duplicate paragraph deletion maps survivor edits and rejects edits to deleted text', async () => {
    const repeated = vscode.Uri.joinPath(folder, 'repeated.md');
    await vscode.workspace.fs.writeFile(repeated, new TextEncoder().encode('foo\n\nfoo\n'));
    const target = await vscode.workspace.openTextDocument(repeated);
    const editor = await vscode.window.showTextDocument(target);
    const local = provider.sessionFor(target), version = target.version;
    assert.ok(await editor.edit(e => e.delete(new vscode.Range(0, 0, 2, 0))));
    await provider.handleMessage(local, panel, { type: 'edit', id: 'removed', version, edits: [{ from: 0, to: 1, text: 'F' }] });
    assert.equal(messages.at(-1).type, 'conflict');
    assert.equal(target.getText(), 'foo\n');
    await provider.handleMessage(local, panel, { type: 'edit', id: 'survivor', version, edits: [{ from: 5, to: 6, text: 'F' }] });
    assert.equal(messages.at(-1).type, 'ack');
    assert.equal(messages.at(-1).text, 'Foo\n');
    assert.equal(target.getText(), 'Foo\n');
    await provider.handleMessage(local, { ...panel, active: true }, { type: 'undo', id: 'undo-survivor' });
    assert.deepEqual(messages.at(-1), { type: 'historyDone', id: 'undo-survivor', version: target.version, text: 'foo\n', dirty: target.isDirty, success: true });
    await provider.handleMessage(local, { ...panel, active: true }, { type: 'redo', id: 'redo-survivor' });
    assert.equal(messages.at(-1).text, 'Foo\n');
    await target.save();
  });
  await check('native multi-range edit does not conflict with an independent middle paragraph', async () => {
    const multiple = vscode.Uri.joinPath(folder, 'multiple.md');
    await vscode.workspace.fs.writeFile(multiple, new TextEncoder().encode('a\n\nb\n\nc\n'));
    const target = await vscode.workspace.openTextDocument(multiple);
    const editor = await vscode.window.showTextDocument(target);
    const local = provider.sessionFor(target), version = target.version;
    assert.ok(await editor.edit(e => {
      e.replace(new vscode.Range(0, 0, 0, 1), 'AAA');
      e.replace(new vscode.Range(4, 0, 4, 1), 'C');
    }));
    await provider.handleMessage(local, panel, { type: 'edit', id: 'middle', version, edits: [{ from: 3, to: 4, text: 'B' }] });
    assert.equal(messages.at(-1).type, 'ack');
    assert.equal(target.getText(), 'AAA\n\nB\n\nC\n');
    await target.save();
  });
  await check('custom editor opens without changing file',async()=>{
    const before=doc.getText();await vscode.commands.executeCommand('vscode.openWith',uri,'markdownLive.editor');
    await new Promise(resolve=>setTimeout(resolve,2000));assert.equal(doc.getText(),before);assert.equal(doc.isDirty,false);
  });
  // Everything below observes the messages for a real, open custom editor.
  const posted: any[] = [], post = provider.post.bind(provider);
  provider.post = (target: any, message: any) => { posted.push(message); post(target, message); };
  const waitFor = async (what: string, find: () => any, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end;) { const value = find(); if (value) return value; await new Promise(r => setTimeout(r, 100)); }
    throw new Error(`Timed out: ${what}. Last messages: ${JSON.stringify(posted.slice(-3)).slice(0, 600)}`);
  };
  const latest = (type: string) => posted.filter(m => m.type === type).at(-1);
  const guide = vscode.Uri.joinPath(folder, 'guide.md'), other = vscode.Uri.joinPath(folder, 'docs', 'other page.md');
  const committed = '# Guide\n\nfirst\n\nsecond\n\nthird\n\n[link](docs/other%20page.md#part)\n\n[self](#guide)\n';
  await vscode.workspace.fs.writeFile(guide, new TextEncoder().encode(committed));
  await vscode.workspace.fs.writeFile(other, new TextEncoder().encode('# Other\n\n```\n# not a heading\n```\n\n## Part\n\n## Part\n'));
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: folder.fsPath, stdio: 'pipe' });
  git('init', '-q'); git('add', 'guide.md', 'docs'); git('commit', '-qm', 'base');
  await limited('git.openRepository', vscode.commands.executeCommand('git.openRepository', folder.fsPath));
  const target = await vscode.workspace.openTextDocument(guide);
  await limited('vscode.openWith', vscode.commands.executeCommand('vscode.openWith', guide, 'markdownLive.editor'));
  await waitFor('document', () => latest('document'));
  const live = provider.sessionFor(target), livePanel = [...live.panels][0] as any;
  const apply = async (change: (edit: vscode.WorkspaceEdit) => void) => { const edit = new vscode.WorkspaceEdit(); change(edit); assert.ok(await vscode.workspace.applyEdit(edit)); };

  await check('uncommitted changes are reported against the Git index', async () => {
    await apply(edit => {
      edit.insert(guide, target.positionAt(target.getText().indexOf('second')), 'new line\n\n');
      edit.replace(guide, new vscode.Range(target.positionAt(target.getText().indexOf('third')), target.positionAt(target.getText().indexOf('third') + 5)), 'changed');
    });
    const found = await waitFor('changes', () => { const m = latest('annotations'); return m?.version === target.version && m.changes.length === 2 && m; });
    const text = target.getText();
    assert.deepEqual(found.changes.map((c: any) => [c.kind, text.slice(c.from, c.to)]), [['added', 'new line'], ['modified', 'changed']]);
  });
  await check('staging moves the baseline', async () => {
    await target.save(); git('add', 'guide.md');
    // Name the repository: a checkout around the workspace would make Git ask which one.
    await vscode.commands.executeCommand('git.refresh', folder);
    await waitFor('no changes', () => { const m = latest('annotations'); return m?.version === target.version && m.changes.length === 0; });
  });
  await check('dead links and problems from other extensions reach the editor', async () => {
    const collection = vscode.languages.createDiagnosticCollection('test');
    const at = (text: string) => { const from = target.getText().indexOf(text); return new vscode.Range(target.positionAt(from), target.positionAt(from + text.length)); };
    await apply(edit => edit.insert(guide, target.positionAt(target.getText().length), '\n[broken](missing-file.md) [gone](docs/other%20page.md#nope) ![x](docs/none.png) `[code](no.md)`\n'));
    collection.set(guide, [new vscode.Diagnostic(at('second'), 'from a linter', vscode.DiagnosticSeverity.Information)]);
    const found = await waitFor('problems', () => { const m = latest('annotations'); return m?.version === target.version && m.problems.length === 4 && m; });
    assert.deepEqual(found.problems.map((p: any) => [target.getText().slice(p.from, p.to), p.severity]), [['second', 2], ['missing-file.md', 1], ['docs/other%20page.md#nope', 1], ['docs/none.png', 1]]);
    collection.dispose();
    await vscode.workspace.getConfiguration('markdownLive').update('checkLinks', false, vscode.ConfigurationTarget.Workspace);
    await waitFor('no problems', () => latest('annotations').problems.length === 0);
    await vscode.workspace.getConfiguration('markdownLive').update('checkLinks', undefined, vscode.ConfigurationTarget.Workspace);
  });
  await check('renaming a heading updates links to it', async () => {
    const offset = target.getText().indexOf('Guide');
    await provider.handleMessage(live, livePanel, { type: 'rename', id: 'ask', version: target.version, offset });
    assert.equal(latest('rename').name, 'Guide', JSON.stringify(latest('rename')));
    await provider.handleMessage(live, livePanel, { type: 'rename', id: 'do', version: target.version, offset, name: 'New Title' });
    assert.equal(latest('rename').error, undefined);
    assert.ok(target.getText().startsWith('# New Title\n')); assert.ok(target.getText().includes('[self](#new-title)'));
    await provider.handleMessage(live, livePanel, { type: 'rename', id: 'none', version: target.version, offset: target.getText().indexOf('second') });
    assert.ok(latest('rename').error);
    await provider.handleMessage(live, livePanel, { type: 'rename', id: 'old', version: target.version - 1, offset });
    assert.ok(latest('rename').error);
  });
  await check('link targets list workspace files and headings of other files', async () => {
    await provider.handleMessage(live, livePanel, { type: 'linkTargets', id: 'files', query: 'other' });
    assert.deepEqual(latest('linkTargets').items.map((i: any) => i.path), ['docs/other%20page.md']);
    await provider.handleMessage(live, livePanel, { type: 'linkTargets', id: 'heads', query: 'docs/other%20page.md#par' });
    assert.deepEqual(latest('linkTargets').items.map((i: any) => i.path), ['docs/other%20page.md#part', 'docs/other%20page.md#part-1']);
    await provider.handleMessage(live, livePanel, { type: 'linkTargets', id: 'out', query: '../../etc/passwd.md#x' });
    assert.deepEqual(latest('linkTargets').items, []);
  });
  await check('theme and toolbar buttons change the settings and reach the editor', async () => {
    for (const [name, value] of [['theme', 'dark'], ['toolbar', true]] as const) {
      await provider.handleMessage(live, livePanel, { type: 'setting', name, value });
      await waitFor(name, () => latest('document').settings[name] === value);
      await vscode.workspace.getConfiguration('markdownLive').update(name, undefined, vscode.ConfigurationTarget.Global);
    }
    await waitFor('defaults', () => latest('document').settings.theme === 'auto' && latest('document').settings.toolbar === false);
    const before = posted.length;
    await provider.handleMessage(live, livePanel, { type: 'setting', name: 'assetsDirectory', value: '../' });
    assert.equal(posted.slice(before)[0].type, 'error');
  });
  await check('default editor can be switched on and off, and Git diffs stay textual', async () => {
    await target.save();
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('markdownLive.setDefault');
    await vscode.commands.executeCommand('vscode.open', other);
    await waitFor('custom tab', () => (vscode.window.tabGroups.activeTabGroup.activeTab?.input as any)?.viewType === 'markdownLive.editor');
    await vscode.commands.executeCommand('git.openChange', guide);
    const tab = await waitFor('diff tab', () => vscode.window.tabGroups.activeTabGroup.activeTab?.input instanceof vscode.TabInputTextDiff && vscode.window.tabGroups.activeTabGroup.activeTab);
    assert.ok(tab);
    await vscode.commands.executeCommand('markdownLive.setDefault');
    assert.deepEqual(vscode.workspace.getConfiguration('workbench').inspect('editorAssociations')?.globalValue ?? {}, {});
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });
  await check('a read-only file opens locked', async () => {
    const fs = await import('node:fs'), locked = vscode.Uri.joinPath(folder, 'locked.md');
    fs.rmSync(locked.fsPath, { force: true }); fs.writeFileSync(locked.fsPath, 'text\n'); fs.chmodSync(locked.fsPath, 0o444);
    await vscode.commands.executeCommand('vscode.openWith', locked, 'markdownLive.editor');
    const message = await waitFor('locked document', () => posted.filter(m => m.type === 'document' && m.name === 'locked.md').at(-1));
    // Root may write to any file, so nothing is locked there.
    if (process.getuid?.() !== 0) assert.equal(message.settings.readOnly, true); else assert.equal(typeof message.settings.readOnly, 'boolean');
  });
  const data={vscode:vscode.version,remoteName:vscode.env.remoteName??null,platform:process.platform,report};
  await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(folder,'host-report.json'),new TextEncoder().encode(JSON.stringify(data,null,2)));
  console.log(JSON.stringify(data,null,2));
  if(report.some(r=>!r.passed))throw new Error('Host integration tests failed');
}
