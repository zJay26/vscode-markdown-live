import { test, expect, type Page } from '@playwright/test';
import type { ClientMessage, HostMessage, Settings } from '../../src/shared/protocol';

const settings: Settings = {fontSize:16, lineHeight:1.7, contentWidth:900, assetsDirectory:'assets', historyAck:true, focusShortcut:false};
const initial = (text:string, policy:Settings['remoteImages'] = 'never'):HostMessage =>
  ({type:'document', version:1, text, dirty:false, name:'note.md', settings:{...settings,remoteImages:policy}});
const current = (page:Page) => page.evaluate(() => window.markdownLiveTest.getText());
const send = (page:Page, message:HostMessage) => page.evaluate(m => window.dispatchEvent(new MessageEvent('message',{data:m})),message);
const requests = (page:Page) => page.evaluate(() => (window as any).outgoing as ClientMessage[]);
const types = async (page:Page) => (await requests(page)).map(m => m.type).filter(t => t !== 'resolveImages');

async function open(page:Page, text:string, delayed = false, policy?:Settings['remoteImages']) {
  if (delayed) await page.addInitScript(message => {
    const host = window as any;
    host.outgoing = [];
    window.acquireVsCodeApi = () => ({
      postMessage(m) {
        host.outgoing.push(m);
        if (m.type === 'ready') queueMicrotask(() => window.postMessage(message, '*'));
      },
      getState:() => host.saved, setState:s => {host.saved = structuredClone(s);},
    });
  }, initial(text,policy));
  await page.goto('/');
  await expect(page.locator('.markdown-content')).toBeVisible();
  if (!delayed) await page.evaluate(value => window.markdownLiveTest.setDocument(value),text);
  await expect.poll(() => current(page)).toBe(text);
}
async function end(page:Page) {
  await page.locator('.markdown-content p').first().click();
  await page.keyboard.press('End');
}
async function pasteImage(page:Page) {
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array([1,2,3])],'plot.png',{type:'image/png'}));
    document.querySelector('.markdown-content')!.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
    document.querySelector('.markdown-content')!.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,ctrlKey:true,key:'s',code:'KeyS'}));
  });
  await expect.poll(() => types(page)).toEqual(['ready','image']);
  return (await requests(page)).find(m => m.type === 'image')!;
}

test('typing the final emphasis delimiter retains inline math on reopen and undo',async ({page}) => {
  const text = '*结果 $x$ 正确\n';
  await open(page,text); await end(page); await page.keyboard.type('*');
  await expect(page.locator('em .formula-preview')).toHaveCount(1);
  const edited = await current(page);
  expect(edited).toContain('$x$'); expect(edited).not.toContain('\ufffc');
  await page.keyboard.press('Control+z'); await expect.poll(() => current(page)).toBe(text);
  await page.keyboard.press('Control+Shift+z'); await expect.poll(() => current(page)).toBe(edited);
  await page.reload(); await expect(page.locator('em .formula-preview')).toHaveCount(1);
});
test('identical and unsafe replacements keep link targets, code scope is optional', async ({page}) => {
  const text = '请看[文档](./guide.md)\n\n~~~js\n文档\n~~~\n';
  await open(page,text); await end(page); await page.keyboard.press('Control+h');
  await page.locator('#search').fill('请看文档');
  await page.locator('#replacement').fill('请看文档');
  await page.locator('[data-action="replace-all"]').click(); expect(await current(page)).toBe(text);
  await page.locator('#replacement').fill('打开');
  await page.locator('[data-action="replace-all"]').click();
  await expect(page.locator('#notice')).toContainText('跳过 1'); expect(await current(page)).toBe(text);
  await page.locator('#search').fill('文档'); await page.locator('[data-action="match-code"]').click();
  await page.locator('[data-action="replace-all"]').click(); expect(await current(page)).toBe(text.replace('文档','打开'));
});
test('X, undo, Y and save use their original order across delayed host replies',async ({page}) => {
  await open(page,'first\n',true); await end(page);
  await page.keyboard.insertText('X'); await page.keyboard.press('Control+z');
  await page.keyboard.insertText('Y'); await page.keyboard.press('Control+s');
  expect(await types(page)).toEqual(['ready','edit']);
  const edit = (await requests(page)).find(m => m.type==='edit')!;
  await send(page,{type:'ack',id:edit.id,version:2,dirty:true});
  expect(await types(page)).toEqual(['ready','edit','undo']);
  const undo = (await requests(page)).find(m => m.type==='undo') as {id:string};
  await send(page,{type:'historyDone',id:undo.id,version:3,dirty:false,success:true,text:'first\n'});
  expect(await current(page)).toBe('firstY\n');
  const next = (await requests(page)).filter(m => m.type==='edit').at(-1)!;
  expect(next).toMatchObject({version:3,edits:[{from:5,to:5,text:'Y'}]});
  await send(page,{type:'ack',id:next.id,version:4,dirty:true});
  expect(await types(page)).toEqual(['ready','edit','undo','edit','save']);
});
test('save immediately after a binary paste waits for the image reference and its ACK',async ({page}) => {
  await open(page,'first\n',true); await end(page);
  const image = await pasteImage(page);
  expect(await page.evaluate(() => (window as any).outgoing[1].bytes instanceof ArrayBuffer)).toBe(true);
  await send(page,{type:'document',version:2,baseVersion:1,changes:[[{from:0,to:0,text:'# New\n\n'}]],text:'# New\n\nfirst\n',dirty:true,settings,name:'note.md'});
  await send(page,{type:'image',id:image.id,path:'assets/plot.png'});
  expect(await current(page)).toMatch(/^# New\n\nfirst!\[.*\]\(assets\/plot.png\)\n$/);
  expect(await types(page)).toEqual(['ready','image','edit']);
  const edit = (await requests(page)).find(m => m.type==='edit')!;
  await send(page,{type:'ack',id:edit.id,version:3,dirty:true});
  expect(await types(page)).toEqual(['ready','image','edit','save']);
});
test('failed paste cancels dependent save and leaves the text unchanged',async ({page}) => {
  await open(page,'body\n',true); await end(page);
  const image = await pasteImage(page);
  await send(page,{type:'image',id:image.id,error:'unavailable'});
  await expect(page.locator('#notice')).toContainText('重新保存');
  expect(await types(page)).toEqual(['ready','image']); expect(await current(page)).toBe('body\n');
});
test('paste a 20 by 8 spreadsheet at an interior cell and undo in one operation',async ({page}) => {
  const text = '| left | right |\n| --- | --- |\n| a | b |\n';
  await open(page,text);
  await page.locator('td').nth(1).click();
  const grid = Array.from({length:20},(_,i)=>Array.from({length:8},(_,j)=>i+'-'+j).join('\t')).join('\r\n');
  await page.evaluate(data => {
    const clip = new DataTransfer(); clip.setData('text/plain',data);
    document.querySelector('.markdown-content')!.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:clip}));
  },grid);
  await expect(page.locator('tr')).toHaveCount(21);
  await expect(page.locator('td')).toHaveCount(180);
  await expect(page.locator('td').last()).toHaveText('19-7');
  await expect(page.locator('td').first()).toHaveText('a');
  await page.keyboard.press('Control+z'); await expect.poll(()=>current(page)).toBe(text);
});
test('remote images require an explicit click in ask mode and never resolve in offline mode',async ({page}) => {
  const text='![remote](https://example.invalid/x.png)\n', urls:string[]=[];
  await page.route('https://example.invalid/**', async route=>{urls.push(route.request().url());await route.abort();});
  await open(page,text,true,'ask');
  await expect(page.locator('.load-remote')).toBeVisible(); expect(await types(page)).toEqual(['ready']);
  expect(await requests(page)).toHaveLength(1); expect(urls).toHaveLength(0);
  await page.locator('.load-remote').click();
  await expect.poll(()=>requests(page)).toContainEqual({type:'resolveImages',paths:['https://example.invalid/x.png'],approved:true});
  await send(page,initial(text,'never'));
  await send(page,{type:'images',urls:{'https://example.invalid/x.png':'https://example.invalid/x.png'}});
  await expect(page.locator('.image-node img')).not.toHaveAttribute('src',/.+/); expect(urls).toHaveLength(0);
});

test('paste reads a newly placed DOM caret before the asynchronous selectionchange event', async ({page}) => {
  const text = '| top | heading |\n| --- | --- |\n| keep | target |\n';
  await open(page,text);
  await page.locator('th').first().click();
  await expect.poll(() => page.evaluate(() => window.markdownLiveTest.view.state.selection.$from.parent.textContent)).toBe('top');
  const beforePaste = await page.evaluate(() => {
    // Move only the native caret, and paste in the same task. Chromium has
    // not yet notified the editor, so the model still points to the header.
    window.getSelection()!.collapse(document.querySelectorAll('td p')[1].firstChild!, 2);
    const old = window.markdownLiveTest.view.state.selection.$from.parent.textContent;
    const data = new DataTransfer(); data.setData('text/plain','A\tB\nC\tD');
    document.querySelector('.markdown-content')!.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
    return old;
  });
  expect(beforePaste).toBe('top');
  await expect(page.locator('th')).toHaveText(['top','heading','']);
  await expect(page.locator('td')).toHaveText(['keep','A','B','','C','D']);
  await page.keyboard.press('Control+z'); await expect.poll(()=>current(page)).toBe(text);
});
