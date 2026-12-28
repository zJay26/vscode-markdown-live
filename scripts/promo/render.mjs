// Renders the stage frame by frame straight into FFmpeg. No server, no frame files.
//   node scripts/promo/render.mjs --lang zh --format landscape            full video
//   ... --still 10.2,11,12       review stills      ... --from 9 --to 13   one range
import { chromium } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { freemem } from 'node:os';
import path from 'node:path';
import { FORMATS, FPS, DURATION } from './storyboard.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const lang = arg('lang', 'zh'), format = arg('format', 'landscape'), id = `${lang}-${format}`;
const root = path.resolve('artifacts/promo'), work = path.join(root, 'work'), segments = path.join(work, `${id}-segments`);
const { width, height } = FORMATS[format], SEGMENT = 4;
const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg', fonts = process.env.PROMO_FONTS || 'C:/Windows/Fonts';
if (freemem() < 350 * 2 ** 20) throw new Error('Too little free memory to render safely');
await mkdir(segments, { recursive: true });

const files = { '/fonts/': fonts, '/work/': work, '/icon.png': path.resolve('media/markdown-live-icon.png') };
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf' };
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })).newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', async route => {
    const p = decodeURIComponent(new URL(route.request().url()).pathname), key = Object.keys(files).find(k => p.startsWith(k));
    const file = key ? (key.endsWith('/') ? path.join(files[key], p.slice(key.length)) : files[key]) : path.join('scripts/promo', p);
    try { await route.fulfill({ body: await readFile(file), contentType: types[path.extname(file)] ?? 'application/octet-stream' }); } catch { await route.fulfill({ status: 404 }); }
  });
  await page.goto(`http://promo.invalid/stage.html?lang=${lang}&format=${format}`);
  await page.waitForFunction(() => window.stageReady, null, { timeout: 60000 }).catch(e => { throw new Error(errors.join('\n') || e.message); });
  const cdp = await page.context().newCDPSession(page);
  const frame = async (t, png = false) => {
    await page.evaluate(t => window.renderAt(t), t);
    const shot = await cdp.send('Page.captureScreenshot', png ? { format: 'png' } : { format: 'jpeg', quality: 97, optimizeForSpeed: true });
    return Buffer.from(shot.data, 'base64');
  };
  const range = async (from, to, file) => {
    const partial = file.replace(/\.mp4$/, '.part.mp4');
    const out = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(FPS), '-i', '-', '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-threads', '4', '-crf', '16', '-g', '60', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', partial], { stdio: ['pipe', 'inherit', 'inherit'] });
    const closed = once(out, 'close'), started = Date.now();
    const first = Math.round(from * FPS), last = Math.round(to * FPS);
    for (let i = first; i < last; i++) {
      // Wait out memory pressure instead of competing with other programs.
      while (i % 30 === 0 && freemem() < 200 * 2 ** 20) await new Promise(r => setTimeout(r, 2000));
      if (!out.stdin.write(await frame(i / FPS))) await once(out.stdin, 'drain');
    }
    out.stdin.end(); const [code] = await closed; if (code) throw new Error(`FFmpeg exited ${code}`);
    if (errors.length) throw new Error(errors.join('\n'));
    await rename(partial, file);
    console.log(`${from}-${to}s: ${((Date.now() - started) / (last - first)).toFixed(0)} ms/frame`);
  };
  if (arg('still')) {
    for (const t of arg('still').split(',')) { const f = path.join(work, `still-${id}-${t}.png`); await writeFile(f, await frame(Number(t), true)); }
  } else if (arg('cover')) await writeFile(path.join(root, `cover-${id}.png`), await frame(Number(arg('cover')), true));
  else if (arg('from')) await range(Number(arg('from')), Number(arg('to')), path.join(work, `range-${id}.mp4`));
  else {
    // Finished segments newer than their inputs are kept, so a stopped render resumes.
    const inputs = ['scripts/promo/stage.html', 'scripts/promo/stage.mjs', 'scripts/promo/storyboard.mjs', path.join(work, id, 'capture.json')];
    const stamp = Math.max(...inputs.map(f => statSync(f).mtimeMs)), list = [];
    for (let s = 0; s < DURATION; s += SEGMENT) {
      const file = path.join(segments, `${String(s).padStart(2, '0')}.mp4`); list.push(`file '${path.basename(file)}'`);
      if (!existsSync(file) || statSync(file).mtimeMs < stamp) await range(s, Math.min(DURATION, s + SEGMENT), file);
    }
    await writeFile(path.join(segments, 'list.txt'), list.join('\n') + '\n');
  }
  if (errors.length) throw new Error(errors.join('\n'));
} finally { await browser.close(); }
if (!arg('still') && !arg('cover') && !arg('from')) {
  const final = path.join(root, `markdown-live-promo-${id}.mp4`);
  const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(segments, 'list.txt'), '-i', path.join(work, `audio-${id}.wav`), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-t', String(DURATION), '-movflags', '+faststart', final], { stdio: 'inherit' });
  if (r.status) throw new Error('Mux failed'); console.log(final);
}
