import * as vscode from 'vscode';
import * as assert from 'node:assert/strict';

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
  async function check(name:string,fn:()=>Promise<void>){try{await fn();report.push({name,passed:true});}catch(e:any){report.push({name,passed:false,error:e.stack??e.message});}}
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
  const data={vscode:vscode.version,remoteName:vscode.env.remoteName??null,platform:process.platform,report};
  await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(folder,'host-report.json'),new TextEncoder().encode(JSON.stringify(data,null,2)));
  console.log(JSON.stringify(data,null,2));
  if(report.some(r=>!r.passed))throw new Error('Host integration tests failed');
}
