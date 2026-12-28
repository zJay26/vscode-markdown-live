import { FORMATS, GAZE, HOOK, TYPING, FREEZE, IMPACT, TITLE, END, SCENES, COPY } from './storyboard.mjs';
const query = new URLSearchParams(location.search), lang = query.get('lang') ?? 'zh', format = query.get('format') ?? 'landscape';
const { width: W, height: H } = FORMATS[format], P = format === 'portrait', copy = COPY[lang], EN = lang === 'en';
const base = `/work/${lang}-${format}/`;
const capture = await (await fetch(base + 'capture.json')).json();
const V = capture.viewport;

// ---------- math ----------
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const prog = (t, a, b) => clamp((t - a) / (b - a));
const out = x => 1 - (1 - x) ** 4, inn = x => x * x * x, io = x => x < .5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2;
const spring = (x, k = 7, w = 11) => x <= 0 ? 0 : 1 - Math.exp(-k * x) * Math.cos(w * x);
const rand = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const el = (parent, cls = '', html = '', tag = 'div') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; parent.append(e); return e; };
const css = (e, s) => Object.assign(e.style, s);
const show = (e, on) => { e.style.visibility = on ? 'inherit' : 'hidden'; return on; };
const dark = document.querySelector('#dark'), light = document.querySelector('#light');

// '|' breaks: kept where space is narrow, joined elsewhere.
const broken = text => { const hot = text.startsWith('*'); return text.replaceAll('*', '').split('|').map(x => hot ? `*${x.trim()}*` : x.trim()); };
const joined = text => text.replaceAll('|', EN ? ' ' : '');

// ---------- captions ----------
const units = text => EN ? text.split(/(?<= )/) : [...text];
function caption(parent, lines, { x, y, size, align = 'center', leading = 1.16 }) {
  const root = el(parent, 'caption'); css(root, { fontSize: size + 'px', lineHeight: leading, textAlign: align });
  const parts = [];
  for (const raw of lines) {
    const line = el(root, 'line', '', 'span'), hot = raw.startsWith('*');
    for (const u of units(raw.replaceAll('*', ''))) { const s = el(line, 'u' + (hot ? ' hot' : ''), '', 'span'); s.textContent = u; parts.push(s); }
  }
  return { root, draw(t, from, to, { dy = 0, step = EN ? .05 : .028 } = {}) {
    if (!show(root, t >= from && t < to + .25)) return;
    const w = root.offsetWidth, leave = inn(prog(t, to - .05, to + .22));
    root.style.transform = `translate(${align === 'center' ? x - w / 2 : x}px,${y + dy - leave * 40}px)`; root.style.opacity = 1 - leave;
    parts.forEach((p, i) => { const a = out(prog(t, from + i * step, from + i * step + .42)); css(p, { opacity: a, transform: `translateY(${(1 - a) * size * .55}px) rotate(${(1 - a) * 5}deg)`, filter: a < .98 ? `blur(${(1 - a) * 9}px)` : 'none' }); });
  } };
}
const big = P ? (EN ? 98 : 118) : (EN ? 104 : 116);

// ---------- hook ----------
const hook = el(dark, 'abs mono', '', 'div'); hook.id = 'hook'; hook.style.fontSize = (P ? (EN ? 66 : 92) : (EN ? 84 : 100)) + 'px'; hook.style.lineHeight = 1.5;
const hookGlyphs = [];
{ let rows = copy.hook; if (P) rows = EN ? [['# ', 'Markdown'], ['', 'in VS Code.'], ['', 'Which ', '**', 'side', '**'], ['', 'are you looking at?']] : [['# ', '在 VS Code 里'], ['', '写 Markdown，'], ['', '你在看'], ['', '', '**', '哪一边', '**', '？']];
  for (const row of rows) { const line = el(hook); row.forEach((part, i) => { for (const ch of part) { const s = el(line, i % 2 === 0 ? 'sym' : '', '', 'span'); s.textContent = ch; hookGlyphs.push(s); } }); if (!row.join('')) line.innerHTML = '&nbsp;'; } }
const hookCaret = el(dark, 'abs'); hookCaret.id = 'hookcaret';

// ---------- the two panes: a real VS Code window, cut along its own editor groups ----------
const C = P ? { x: 540, y: 1105, w: 960, h: 1200, rx: 5 } : { x: 960, y: 640, w: 1150, h: 828, rx: 5 }; // centred window, dark and light alike
const split = capture.panes, K = C.w / V.width;
const code = el(dark, ''); code.id = 'code'; css(code, { width: V.width + 'px', height: V.height + 'px' });
const shot = (parent, dx = 0, dy = 0) => { const i = el(parent, '', '', 'img'); i.src = base + split.file; css(i, { width: V.width + 'px', height: V.height + 'px', left: -dx + 'px', top: -dy + 'px' }); return i; };
shot(code).className = 'base';
const well = el(code, 'well'), [g0, g1] = split.groups; css(well, { left: g0.x + 'px', top: g0.y + 'px', width: g1.x + g1.width - g0.x + 'px', height: g0.height + 'px' });
const panes = split.groups.map((g, i) => { const box = el(code, 'pane'); css(box, { left: g.x + 'px', top: g.y + 'px', width: g.width + 'px', height: g.height + 'px' }); shot(box, g.x, g.y); const dim = el(box, 'fill'), hit = el(box, 'hit'); dim.style.background = '#0a0f19'; return { box, dim, hit, g, i }; });
const path = ['h1', 'p', 'p', 'task1', 'tr2', 'task1', 'tr2', 'p', 'tr2', 'h1', 'task1', 'tr2', 'p', 'tr2'];
const trail = Array.from({ length: 14 }, () => el(code, 'gaze'));
const painY = P ? 290 : 74;
const pains = copy.pain.map(x => caption(dark, [x], { x: W / 2, y: painY, size: P ? (EN ? 88 : 104) : 112 }));
const question = caption(dark, P ? broken(copy.question) : [joined(copy.question)], { x: W / 2, y: P ? 960 : 540, size: P ? (EN ? 128 : 160) : 176 });

// ---------- light side ----------
const blobs = [['#1769ff', .20], ['#63c7ff', .26], ['#8c7bff', .16]].map(([c, o], i) => { const b = el(light, 'blob'); const s = Math.max(W, H) * (.56 + i * .07); css(b, { width: s + 'px', height: s + 'px', background: `radial-gradient(circle,${c} 0,${c}e0 22%,${c}8c 45%,${c}38 62%,${c}00 78%)`, opacity: o, willChange: 'transform' }); return b; });
const grid = el(light, 'grid'); grid.style.maskImage = 'radial-gradient(circle at 50% 45%,#000 0,transparent 72%)';
const ring = el(light, ''); ring.id = 'ring';
const merge = caption(light, P ? broken(copy.merge) : [joined(copy.merge)], { x: W / 2, y: P ? 250 : 60, size: P ? 176 : 132 });
// Window placement per scene; captions sit beside it in landscape, above it in portrait.
const L = Object.fromEntries(SCENES.map((s, i) => [s.id, P ? { x: 540, y: 1105, w: 960, h: 1200, ry: [-5, 5][i % 2], rx: 4 } : { x: i % 2 ? 665 : 1255, y: 540, w: 1180, h: 850, ry: i % 2 ? 8 : -8, rx: 3 }]));
const caps = SCENES.map((s, i) => {
  const lines = copy.scenes[s.id].flatMap(l => P ? [joined(l)] : broken(l)), size = P ? big : EN ? 86 : 108;
  return P ? caption(light, lines, { x: W / 2, y: 190, size, leading: 1.2 }) : caption(light, lines, { x: i % 2 ? 1345 : 90, y: 540 - size * 1.24 * lines.length / 2, size, align: 'left', leading: 1.24 });
});
const win = el(light, ''); win.id = 'window'; win.style.borderRadius = '26px';
const layers = [0, 1, 2].map(() => { const d = el(win, 'layer'), img = el(d, '', '', 'img'); return { d, img, src: '' }; });
const ripple = el(win, ''); ripple.id = 'ripple';
const pointer = el(win, '', '<svg viewBox="0 0 18 24" width="18" height="24"><path d="M2 1.5v17l4.4-4 3.5 7 3-1.5-3.5-6.8 5.8-.4Z" fill="#111d33" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>'); pointer.id = 'pointer';
const glow = el(win, ''); glow.id = 'glow'; const edge = el(win, ''); edge.id = 'edge';
const chip = el(light, ''); chip.id = 'chip';
const iconSize = P ? 300 : 270, icon = el(light, 'abs', '<img src="/icon.png" style="width:100%;height:100%;display:block;clip-path:inset(5.3% round 20%)">'); css(icon, { width: iconSize + 'px', height: iconSize + 'px', transformOrigin: '50% 50%', filter: 'drop-shadow(0 30px 50px #1769ff55)' });
const name = caption(light, ['Markdown Live'], { x: W / 2, y: P ? 960 : 575, size: P ? 124 : 140 });
const tagline = caption(light, (P ? broken(copy.tagline) : [joined(copy.tagline)]).map(x => `*${x}*`), { x: W / 2, y: P ? 1120 : 755, size: P ? 66 : 70 });
// end card
const E = P ? { icon: 480, name: 740, by: 890, store: 1020, search: 1090, keys: 1310, free: 1480 } : { icon: 190, name: 292, by: 0, store: 520, search: 580, keys: 768, free: 912 };
const endName = caption(light, ['Markdown Live'], { x: W / 2, y: E.name, size: P ? 124 : 118 });
const store = caption(light, [copy.store], { x: W / 2, y: E.store, size: P ? 44 : 40 }); store.root.style.fontWeight = 600; store.root.style.color = '#52668f'; store.root.style.letterSpacing = 0;
const search = el(light, 'search', '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="#1769ff" stroke-width="2.6" stroke-linecap="round" style="margin-right:.5em"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><span></span><i style="width:3px;height:1.2em;background:#1769ff;margin-left:3px"></i>');
const sw = P ? 900 : 940, sh = P ? 140 : 126; css(search, { width: sw + 'px', height: sh + 'px', borderRadius: sh / 2 + 'px', fontSize: (P ? 56 : 56) + 'px', padding: '0 50px', left: (W - sw) / 2 + 'px', top: E.search + 'px', boxShadow: '0 24px 70px #1769ff33, inset 0 0 0 3px #1769ff' });
const keys = el(light, 'abs mono', ['Ctrl', 'Shift', 'V'].map(k => `<span class="key" style="height:${P ? 92 : 76}px;padding:0 ${P ? 30 : 26}px;border-radius:16px">${k}</span>`).join('<span style="margin:0 14px;color:#7e93bd">+</span>') + (P ? '' : `<span style="margin-left:34px;font-family:Promo;font-weight:600;color:#2b426f">${copy.open}</span>`)); css(keys, { fontSize: (P ? 42 : 36) + 'px', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center' });
const free = caption(light, P ? [copy.open, copy.free] : [copy.free], { x: W / 2, y: E.free - (P ? 45 : 0), size: P ? 44 : 38, leading: P ? 1.5 : 1.16 }); free.root.style.fontWeight = 600; free.root.style.color = '#2b426f'; free.root.style.letterSpacing = 0;

// ---------- particles, seeded from the source symbols themselves ----------
const fx = document.querySelector('#fx'), ctx = fx.getContext('2d'); fx.width = W; fx.height = H;
await Promise.all(['800 40px Promo', '600 40px Promo', '600 40px Code'].map(f => document.fonts.load(f, '写Aa'))); await document.fonts.ready;
let particles;
function seed() {
  const r = rand(26), marks = ['#', '**', '|', '- [ ]', '---', '`', '$$', '##', '>', '[x]'];
  particles = Array.from({ length: 190 }, () => ({ text: marks[Math.floor(r() * marks.length)], x: W / 2 + (r() - .5) * C.w * .42, y: C.y + (r() - .5) * C.h * .8 }))
    .map(p => { const a = r() * Math.PI * 2, v = (500 + r() * 2300) * (P ? 1.05 : 1); return { ...p, vx: Math.cos(a) * v * (P ? .75 : 1.15), vy: Math.sin(a) * v - 260, spin: (r() - .5) * 9, size: 20 + r() ** 3 * 84, life: .9 + r() * .9, light: r() }; });
}
const fit = (c, max) => { const w = c.root.offsetWidth; if (w > max) c.root.style.fontSize = parseFloat(c.root.style.fontSize) * max / w + 'px'; };
if (!P) caps.forEach(c => fit(c, 530)); [...pains, question, merge, endName, name, tagline, store, free, ...(P ? caps : [])].forEach(c => fit(c, W * .9));
function drawParticles(t) {
  ctx.clearRect(0, 0, W, H); const s = t - IMPACT; if (s < 0 || s > 1.9) return;
  for (const p of particles) {
    const a = 1 - inn(clamp(s / p.life)); if (a <= 0) continue; const k = (1 - Math.exp(-2.6 * s)) / 2.6;
    ctx.save(); ctx.translate(p.x + p.vx * k, p.y + p.vy * k + 420 * s * s); ctx.rotate(p.spin * k); ctx.globalAlpha = a;
    ctx.font = `600 ${p.size}px Code`; ctx.fillStyle = p.light > .7 ? '#63b7ff' : p.light > .3 ? '#1769ff' : '#123f9e'; ctx.fillText(p.text, 0, 0); ctx.restore();
  }
}

// ---------- editor footage ----------
const scenes = capture.scenes.map(s => ({ ...s, ...SCENES.find(x => x.id === s.id) })), OPEN = SCENES[0].start; // storyboard owns the timing
async function setImage(layer, src) { if (layer.src === src) return; layer.src = src; layer.img.src = base + src; await layer.img.decode(); }
const stateAt = (s, local) => { let r = s.states[0]; for (const x of s.states) if (x.at <= local + 1e-6 && !(s.wipe && x.at >= s.wipe)) r = x; return r; };
const track = (list, t, ease) => { if (t <= list[0].at) return list[0]; for (let i = 1; i < list.length; i++) if (t < list[i].at) { const a = list[i - 1], b = list[i], e = ease(prog(t, a.at, b.at)); return Object.fromEntries(Object.keys(b).filter(k => typeof b[k] === 'number').map(k => [k, mix(a[k], b[k], e)])); } return list.at(-1); };
// Pointer rests, then travels just before it is needed.
const pointerAt = (s, t) => { const l = s.pointer; if (t <= l[0].at) return l[0]; for (let i = 1; i < l.length; i++) if (t < l[i].at) { const a = l[i - 1], b = l[i], d = Math.hypot(b.x - a.x, b.y - a.y), dur = Math.min(b.at - a.at, .3 + d / 1200), e = b.linear ? prog(t, a.at, b.at) : io(prog(t, b.at - dur, b.at)); return { x: mix(a.x, b.x, e), y: mix(a.y, b.y, e) }; } return l.at(-1); };
function view(s, local, box, drift) {
  const f = track(s.focus, local, io), scale = Math.max(box.w / f.width * drift, box.w / V.width, box.h / V.height);
  const cx = clamp(f.x, box.w / 2 / scale, V.width - box.w / 2 / scale), cy = clamp(f.y, box.h / 2 / scale, V.height - box.h / 2 / scale);
  return { scale, x: box.w / 2 - cx * scale, y: box.h / 2 - cy * scale };
}
const place = (layer, v, dy = 0) => { css(layer.img, { width: V.width + 'px', height: V.height + 'px', transform: `translate(${v.x}px,${v.y + dy}px) scale(${v.scale})` }); };
const SWAP = .42;

const sway = t => ({ float: Math.sin(t * 1.15) * 5, breathe: Math.sin(t * .8) * .8 });

window.renderAt = async t => {
  // ----- dark half -----
  if (show(dark, t < IMPACT + .95)) {
    const typed = clamp(t / TYPING) * (hookGlyphs.length - 2) + 2, leave = inn(prog(t, HOOK - .25, HOOK + .02));
    const hookOn = t < HOOK + .05; show(hook, hookOn); show(hookCaret, hookOn);
    if (hookOn) {
      hookGlyphs.forEach((g, i) => { g.style.visibility = i < typed ? 'inherit' : 'hidden'; });
      const w = hook.offsetWidth, h = hook.offsetHeight, z = 1 + t * .02 + leave * .5, x = (W - w) / 2, y = (H - h) / 2 - (P ? 80 : 0);
      css(hook, { transform: `translate(${x}px,${y}px) scale(${z})`, opacity: 1 - leave, transformOrigin: '50% 50%' });
      const last = hookGlyphs[Math.min(hookGlyphs.length, Math.floor(typed)) - 1], lx = last.offsetLeft + last.offsetWidth, ly = last.offsetTop, fs = parseFloat(hook.style.fontSize);
      css(hookCaret, { width: fs * .09 + 'px', height: fs * 1.15 + 'px', opacity: (1 - leave) * (t < TYPING + .05 || t % .5 < .3 ? 1 : 0), transform: `translate(${W / 2 + (x + lx + 6 - W / 2) * z}px,${H / 2 + (y + ly - H / 2 + fs * .1) * z}px) scale(${z})`, transformOrigin: '0 0' });
    }
    const enter = out(prog(t, HOOK - .1, HOOK + .6)), frozen = Math.min(t, FREEZE), freeze = prog(t, FREEZE, FREEZE + .12);
    const back = io(prog(t, IMPACT - .45, IMPACT - .2)), slam = inn(prog(t, IMPACT - .2, IMPACT)), stress = inn(prog(frozen, HOOK + 2, FREEZE));
    // Where the eyes are: hops between panes, each landing on the line they need.
    let hop = 0; while (hop < GAZE.length && frozen >= GAZE[hop]) hop++;
    const side = k => k <= 0 || k % 2 ? 0 : 1; // landing 1 = left, 2 = right, ...
    const at = k => { const s = side(k), r = split.rects[path[Math.min(k, path.length - 1)]][s]; return { s, x: r.x + Math.min(r.width / 2, P ? 60 : 110), y: r.y + r.height / 2, r }; };
    const spot = q => { let k = 0; while (k < GAZE.length && q >= GAZE[k]) k++; if (k >= GAZE.length) return at(k); const gap = k ? GAZE[k] - GAZE[k - 1] : 1, d = Math.min(.34, gap * .7), e = io(prog(q, GAZE[k] - d, GAZE[k])), a = at(k), b = at(k + 1); return { s: mix(a.s, b.s, e), x: mix(a.x, b.x, e), y: mix(a.y, b.y, e) - Math.sin(Math.PI * e) * (P ? 26 : 44) }; };
    const g = spot(frozen), on = prog(t, HOOK + .15, HOOK + .4) * (1 - prog(t, FREEZE, FREEZE + .1));
    const shake = stress * (t < FREEZE ? 1 : 0) * 5, sx = Math.sin(t * 83) * shake, syy = Math.cos(t * 71) * shake, { float, breathe } = sway(t);
    const zoom = mix(.8, 1, enter) * (1 + .035 * prog(frozen, HOOK, FREEZE) * (1 - slam));
    css(code, { opacity: prog(t, HOOK - .15, HOOK + .2), transform: `translate(${C.x - V.width / 2 + sx}px,${C.y - V.height / 2 + float + syy + (1 - enter) * 260}px) perspective(2400px) rotateX(${C.rx * .5 + breathe + (1 - enter) * 14}deg) rotateY(${breathe}deg) scale(${K * zoom})` });
    code.firstChild.style.filter = `brightness(${1 - freeze * .45 * (1 - slam)})`;
    const row = at(hop), land = hop ? prog(frozen, GAZE[hop - 1], GAZE[hop - 1] + .12) : 0;
    panes.forEach((p, i) => {
      const dir = i ? 1 : -1, away = Math.abs(g.s - i), shift = dir * (back * 34 - slam * (p.g.width / 2 + 34));
      css(p.box, { transform: `translateX(${shift}px) scale(${1 + back * .015 * (1 - slam)})`, filter: t < FREEZE ? `blur(${away * on * 1.8}px)` : `saturate(${1 - freeze * .8 * (1 - slam)})`, boxShadow: back ? '0 20px 60px #000b' : 'none', zIndex: i });
      p.dim.style.opacity = t < FREEZE ? away * on * .55 : freeze * .66 * (1 - slam);
      css(p.hit, { left: 0, right: 0, top: row.r.y - p.g.y - 2 + 'px', height: row.r.height + 4 + 'px', opacity: (row.s === i ? land : 0) * (1 - freeze) });
    });
    trail.forEach((d, j) => { const q = spot(frozen - j * .011), size = (P ? 70 : 96) * (1 - j * .055); css(d, { zIndex: 3, width: size + 'px', height: size + 'px', opacity: on * (j ? .30 * (1 - j / 14) : .95), transform: `translate(${q.x - size / 2}px,${q.y - size / 2}px)` }); });
    pains[0].draw(t, HOOK + .3, HOOK + 2.25); pains[1].draw(t, HOOK + 2.42, HOOK + 4.05); pains[2].draw(t, HOOK + 4.25, HOOK + 6.4); question.draw(t, FREEZE + .04, IMPACT - .38, { step: EN ? .02 : .03 });
  }
  drawParticles(t);

  // ----- light half -----
  if (!show(light, t >= IMPACT)) return;
  const wave = out(prog(t, IMPACT, IMPACT + .85)), radius = Math.hypot(W, H) * .62 * wave, cy = C.y;
  light.style.clipPath = t < IMPACT + .85 ? `circle(${radius + 30}px at ${W / 2}px ${cy}px)` : 'none';
  css(ring, { display: t < IMPACT + 1 ? 'block' : 'none', width: radius * 1.5 + 'px', height: radius * 1.5 + 'px', left: W / 2 - radius * .75 + 'px', top: cy - radius * .75 + 'px', borderWidth: 26 * (1 - wave) + 'px', opacity: .55 * (1 - wave) });
  blobs.forEach((b, i) => { const a = t * (.10 + i * .03) + i * 2.1; b.style.transform = `translate(${W * (.5 + .42 * Math.cos(a)) - b.offsetWidth / 2}px,${H * (.48 + .4 * Math.sin(a * 1.2)) - b.offsetHeight / 2}px)`; });
  grid.style.transform = `translate(${-(t * 6) % 44}px,${-(t * 4) % 44}px)`;
  merge.draw(t, IMPACT + .28, TITLE - .28);

  let index = scenes.findIndex(s => t < s.end); if (index < 0) index = scenes.length - 1;
  const reveal = t < OPEN - .4, intro = t < scenes[0].start; // the reveal shows the opened page in the centred window
  const s = reveal ? scenes.find(x => x.id === 'write') : scenes[index], local = intro ? 0 : t - s.start, before = !intro && index ? scenes[index - 1] : null;
  const blend = before ? io(prog(local, 0, SWAP)) : 1, to = reveal ? { ...C, ry: 0 } : L[s.id], from = before ? L[before.id] : to;
  const box = Object.fromEntries(Object.keys(to).map(k => [k, mix(from[k], to[k], before ? io(prog(local, 0, .55)) : 1)]));
  let alpha = 1, scale = 1, lift = 0;
  if (t < OPEN + .3) { // merged page appears, then steps back for the title
    const pop = spring((t - IMPACT) * 1.15, 6, 9), recede = io(prog(t, TITLE - .3, TITLE + .15)), back = out(prog(t, OPEN - .22, OPEN + .25));
    scale = mix(.93, 1, pop) * mix(1, .72, recede * (1 - back)); alpha = 1 - recede * (1 - back);
  }
  const quit = inn(prog(t, END - .32, END)); scale *= 1 - quit * .35; alpha *= 1 - quit; lift += quit * 200;
  if (show(win, t < END && alpha > .002)) {
    const { float, breathe } = sway(t), swing = before ? Math.sin(Math.PI * prog(local, 0, .55)) : 0;
    css(win, { width: box.w + 'px', height: box.h + 'px', opacity: alpha, boxShadow: '0 60px 130px #1a3f8f3d, 0 16px 36px #1a3f8f24', transform: `translate(${box.x - box.w / 2}px,${box.y - box.h / 2 + float + lift}px) perspective(2400px) rotateX(${box.rx * .5 + breathe}deg) rotateY(${box.ry * .75 + breathe + swing * (box.x > W / 2 ? -7 : 7)}deg) scale(${scale * (1 - swing * .05)})` });
    const drift = 1 + .018 * clamp(local / (s.end - s.start)), v = view(s, local, box, drift), slide = (1 - blend) * box.h * 1.02;
    await setImage(layers[0], stateAt(s, local).file); place(layers[0], v, slide);
    if (show(layers[1].d, !!before && blend < 1)) { const bl = before.end - before.start; await setImage(layers[1], stateAt(before, bl).file); if (before.wipe) await setImage(layers[1], before.states.at(-1).file); place(layers[1], view(before, bl, box, 1.018), slide - box.h * 1.02); }
    const wiping = s.wipe && local >= s.wipe;
    if (show(layers[2].d, !!wiping)) { await setImage(layers[2], s.states.at(-1).file); place(layers[2], v); const e = io(prog(local, s.wipe, s.wipe + .55)) * 135; layers[2].d.style.clipPath = `polygon(0 0,${e}% 0,${e - 35}% 100%,0 100%)`; }
    // pointer and click ripple live in editor coordinates
    const m = pointerAt(s, local), clicks = s.events.filter(e => e.type === 'click'), c = clicks.findLast(e => local >= e.at), press = clicks.some(e => Math.abs(local - e.at) < .07) ? .84 : 1, ps = (P ? 2.3 : 2.1) * press;
    if (show(pointer, !intro)) css(pointer, { transform: `translate(${v.x + m.x * v.scale}px,${v.y + m.y * v.scale + slide}px) scale(${ps})`, opacity: prog(local, 0, .25) });
    const rp = c ? prog(local, c.at, c.at + .45) : 1; if (show(ripple, !intro && rp < 1)) { const r = 12 + 62 * out(rp); css(ripple, { width: r * 2 + 'px', height: r * 2 + 'px', borderWidth: 6 * (1 - rp) + 'px', opacity: 1 - rp, transform: `translate(${v.x + c.x * v.scale - r}px,${v.y + c.y * v.scale - r}px)` }); }
    const pop = s.events.findLast(e => e.type === 'pop' && local >= e.at), gp = pop ? prog(local, pop.at, pop.at + .7) : 1; glow.style.boxShadow = gp < 1 && !intro ? `inset 0 0 0 ${7 * (1 - gp)}px rgba(23,105,255,${.75 * (1 - gp)}), inset 0 0 ${90 * (1 - gp)}px rgba(23,105,255,${.28 * (1 - gp)})` : 'none';
    const tag = !intro && s.events.find(e => e.type === 'chip' && local >= e.at && local < e.until + .3);
    if (show(chip, !!tag)) { chip.textContent = tag.label; const a = spring((local - tag.at) * 1.8, 8, 12), z = 1 - inn(prog(local, tag.until, tag.until + .28)); css(chip, { fontSize: '44px', padding: '16px 34px', borderRadius: '20px', boxShadow: '0 18px 44px #1769ff66', opacity: z, transform: `translate(${box.x - chip.offsetWidth / 2}px,${(P ? 1560 : 880)}px) scale(${a * (.8 + .2 * z)})` }); }
  } else show(chip, false);
  SCENES.forEach((x, i) => caps[i].draw(t, x.start + (i ? .2 : .1), x.end - (i === SCENES.length - 1 ? .3 : .08)));

  // title card
  const it = t - TITLE, ia = t >= END ? spring((t - END) * 1.4, 7, 10) : spring(it * 1.4, 7, 10) * (1 - inn(prog(t, OPEN - .55, OPEN - .25)));
  if (show(icon, t >= END || it >= 0 && t < OPEN - .05)) { const y = t >= END ? E.icon : P ? 760 : 400, k = t >= END ? (P ? .95 : .62) : 1; css(icon, { transform: `translate(${W / 2 - iconSize / 2}px,${y - iconSize / 2}px) scale(${Math.max(0, ia) * k}) rotate(${(1 - clamp(ia, 0, 1.2)) * -24}deg)`, opacity: clamp(ia * 2) }); }
  name.draw(t, TITLE + .18, OPEN - .5); tagline.draw(t, TITLE + .55, OPEN - .5);

  // end card
  const e = t - END; endName.draw(t, END + .15, 99); store.draw(t, END + .5, 99, { step: .012 }); free.draw(t, END + 2.5, 99, { step: .012 });
  if (show(search, e >= .55)) { const a = out(prog(e, .55, .95)); css(search, { opacity: a, transform: `translateY(${(1 - a) * 50}px) scale(${mix(.92, 1, a)})` }); const q = 'Markdown Live by zJay'; search.children[1].textContent = q.slice(0, Math.floor(clamp((e - .9) / 1.05) * q.length)); search.children[2].style.opacity = e < 2 || e % .8 < .45 ? 1 : 0; }
  if (show(keys, e >= 2.1)) { const a = spring((e - 2.1) * 1.6, 8, 10); css(keys, { opacity: clamp(a * 1.5), transform: `translate(${(W - keys.offsetWidth) / 2}px,${E.keys + (1 - a) * 50}px)` }); }
};
seed();
await Promise.all([...document.images].filter(i => i.src).map(i => i.decode())); await renderAt(0); window.stageReady = true;
