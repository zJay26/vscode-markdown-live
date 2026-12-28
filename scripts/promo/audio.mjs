// Original score and sound effects, synthesised from scratch (no samples).
// Every hit is placed from storyboard.mjs and the recording's own events.
//   node scripts/promo/audio.mjs --lang zh --format landscape
import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { BPM, DURATION, GAZE, HOOK, TYPING, FREEZE, IMPACT, TITLE, END, SCENES, FORMATS } from './storyboard.mjs';
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const lang = arg('lang', 'zh'), format = arg('format', 'landscape'), id = `${lang}-${format}`;
if (!FORMATS[format]) throw new Error('Unknown format');
const work = path.resolve('artifacts/promo/work'), ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
const scenes = JSON.parse(await readFile(path.join(work, id, 'capture.json'), 'utf8')).scenes.map(s => ({ ...s, ...SCENES.find(x => x.id === s.id) })), OPEN = SCENES[0].start;

const SR = 48000, N = SR * DURATION, beat = 60 / BPM, TAU = Math.PI * 2;
const bus = () => [new Float32Array(N), new Float32Array(N)];
const music = bus(), sfx = bus(), wet = bus(), drums = bus();
let state = 20261228; const noise = () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 2147483648 - 1; };
const hz = m => 440 * 2 ** ((m - 69) / 12);
// fn(time since start, sample index) -> mono sample
function add(target, at, length, fn, { gain = 1, pan = 0, send = 0 } = {}) {
  const from = Math.round(at * SR), n = Math.round(length * SR), l = Math.cos((pan + 1) * Math.PI / 4) * gain * 1.414, r = Math.sin((pan + 1) * Math.PI / 4) * gain * 1.414;
  for (let i = 0; i < n; i++) { const k = from + i; if (k < 0) continue; if (k >= N) break; const v = fn(i / SR, i); target[0][k] += v * l; target[1][k] += v * r; if (send) { wet[0][k] += v * l * send; wet[1][k] += v * r * send; } }
}
const lowpass = () => { let a = 0, b = 0; return (x, f) => { const g = 1 - Math.exp(-TAU * Math.min(f, 18000) / SR); a += g * (x - a); b += g * (a - b); return b; }; };
const highpass = f => { const lp = lowpass(); return x => x - lp(x, f); };
const saw = (phase, dt) => { const p = phase % 1; let v = 2 * p - 1; if (p < dt) { const t = p / dt; v -= t + t - t * t - 1; } else if (p > 1 - dt) { const t = (p - 1) / dt; v -= t * t + t + t + 1; } return v; };
const decay = (t, d) => Math.exp(-t / d), fade = (t, a) => Math.min(1, t / a);

const kick = (at, gain = 1) => { let p = 0; add(drums, at, .42, t => { p += (46 + 130 * decay(t, .028)) / SR; return Math.sin(TAU * p) * decay(t, .13) * fade(t, .001) + noise() * decay(t, .003) * .16; }, { gain: .8 * gain }); };
const clap = (at, gain = 1) => { const hp = highpass(900), lp = lowpass(); add(drums, at, .3, t => { const e = decay(t, .07) * .7 + (t < .03 ? decay(t % .01, .003) : 0); return lp(hp(noise()), 7500) * e; }, { gain: .42 * gain, send: .25 }); };
const hat = (at, gain = 1, open = false, pan = .2) => { const hp = highpass(7500); add(drums, at, open ? .2 : .06, t => hp(noise()) * decay(t, open ? .06 : .016), { gain: .3 * gain, pan }); };
const pluck = (at, m, { gain = 1, pan = 0, bright = 4200, d = .17, send = .35, target = music } = {}) => { const f = hz(m), lp = lowpass(); let p = 0, q = .3; add(target, at, d * 6, t => { p += f / SR; q += f * 1.004 / SR; return lp(saw(p, f / SR) + saw(q, f / SR) * .8, 260 + bright * decay(t, d * .5)) * decay(t, d) * fade(t, .002); }, { gain: .2 * gain, pan, send }); };
const bell = (at, m, { gain = 1, pan = 0, d = .5, target = sfx } = {}) => { const f = hz(m); add(target, at, d * 5, t => Math.sin(TAU * f * t + 1.6 * decay(t, d * .35) * Math.sin(TAU * f * 3.01 * t)) * decay(t, d) * fade(t, .002), { gain: .2 * gain, pan, send: .5 }); };
const pad = (at, length, notes, { gain = 1, from = 700, to = 1600 } = {}) => notes.forEach((m, k) => [-1, 0, 1].forEach(v => { const f = hz(m + v * .09), lp = lowpass(); let p = (k * .37 + v * .21 + 1) % 1; add(music, at, length + .5, t => { p += f / SR; return lp(saw(p, f / SR), from + (to - from) * t / length) * fade(t, .12) * Math.min(1, Math.max(0, (length + .5 - t) / .5)); }, { gain: .045 * gain, pan: v * .75, send: .25 }); }));
const bass = (at, length, m, gain = 1) => { const f = hz(m), lp = lowpass(); let p = 0; add(music, at, length, t => { p += f / SR; return (Math.sin(TAU * p) * .8 + lp(saw(p, f / SR), 420 + 500 * decay(t, .08)) * .55) * fade(t, .006) * Math.min(1, (length - t) / .03); }, { gain: .3 * gain }); };
const whoosh = (at, length, { gain = 1, from = 300, to = 5000, pan = 0, peak = .5 } = {}) => { const a = lowpass(), b = lowpass(); add(sfx, at, length, t => { const x = t / length, f = from * (to / from) ** x, n = noise(); const e = x < peak ? (x / peak) ** 2 : ((1 - x) / (1 - peak)) ** 1.5; return (a(n, f) - b(n, f * .35)) * e; }, { gain: .8 * gain, pan, send: .3 }); };
const key = (at, gain = 1) => { const f = 1700 + 900 * Math.abs(noise()), hp = highpass(700), lp = lowpass(); add(sfx, at, .05, t => lp(hp(noise()), 5200) * decay(t, .007) + Math.sin(TAU * f * t) * decay(t, .005) * .3 + Math.sin(TAU * 190 * t) * decay(t, .012) * .35, { gain: .30 * gain, pan: noise() * .25, send: .05 }); };
const click = at => { for (const [d, f] of [[0, 2600], [.055, 3300]]) add(sfx, at + d, .03, t => Math.sin(TAU * f * t) * decay(t, .004) + noise() * decay(t, .002) * .5, { gain: .26, send: .06 }); };

// --- the hook is typed over a dark drone
add(music, 0, FREEZE, (() => { const lp = lowpass(); let p = 0, q = 0; return t => { p += hz(33) / SR; q += hz(33.07) / SR; return lp(saw(p, .001) + saw(q, .001), 160 + 620 * (t / FREEZE) ** 2.4) * fade(t, .4) * Math.min(1, (FREEZE - t) / .015); }; })(), { gain: .19 });
for (let t = .06; t < TYPING + .03; t += .085) key(t, 1.1);
whoosh(HOOK - .45, .75, { gain: .7, from: 200, to: 4200, peak: .62 });
// --- a clock that keeps tightening, with a note on whichever side is being read
for (let b = HOOK; b < FREEZE; b += beat) { bass(b, .2, 33, .9); if (b >= HOOK + 2) bass(b + .25, .14, 33, .7); if (b >= HOOK + 4) { bass(b + .125, .09, 45, .55); bass(b + .375, .09, 45, .55); } }
for (let b = HOOK, k = 0; b < FREEZE; b += b < HOOK + 3 ? .5 : b < HOOK + 5 ? .25 : .125, k++) hat(b, .35 + .5 * (b - HOOK) / 6.5, false, k % 2 ? .5 : -.5);
for (let b = HOOK + 2; b < FREEZE; b += beat * 2) kick(b, .65);
GAZE.forEach((at, i) => { const side = i % 2 ? .85 : -.85, up = Math.floor(i / 2); whoosh(at - .2, .26, { gain: .28 + i * .02, from: 500, to: 3200, pan: side * .7, peak: .75 }); pluck(at, (i % 2 ? 76 : 69) + (i > 5 ? up - 2 : 0), { gain: 1.25, pan: side, bright: 2600 + i * 260, send: .4, target: sfx }); });
whoosh(FREEZE - 2.4, 2.4, { gain: 1.0, from: 180, to: 9000, peak: .985 });
// --- the freeze: nothing, then the breath before the two panes meet
whoosh(IMPACT - .55, .55, { gain: 1.1, from: 250, to: 8000, peak: .97 });
// --- impact, and the music opens into F major
{ let p = 0; add(sfx, IMPACT, 2.2, t => { p += (34 + 95 * decay(t, .07)) / SR; return Math.tanh(1.7 * Math.sin(TAU * p)) * decay(t, .42); }, { gain: .8 }); const lp = lowpass(); add(sfx, IMPACT, 1.8, t => lp(noise(), 400 + 11000 * decay(t, .16)) * decay(t, .28), { gain: .6, send: .7 }); }
[77, 81, 84, 88, 93].forEach((m, i) => bell(IMPACT + i * .045, m, { gain: .9, pan: (i - 2) * .3, d: .9 }));
const F = [41, [65, 69, 72, 76]], G = [43, [67, 71, 74, 76]], Em = [40, [64, 67, 71, 74]], Am = [45, [64, 69, 72, 76]], Dm = [38, [65, 69, 72, 74]];
// Two-second bars, plus one half bar that holds under the title card.
const bars = [F, G, [...G, 1], Em, Am, F, G, Em, Am, F, G, Em, Am, F, G, Dm, F, G];
const kicks = [IMPACT];
let at = IMPACT;
bars.forEach(([root, notes, length = 2], i) => {
  const full = i > 2, thin = at === 40; // one bar of air under the source scene
  pad(at, length, notes, { gain: full ? 1 : 1.25, from: full ? 1300 : 900, to: full ? 2300 : 2000 }); pad(at, length, [root + 12], { gain: .8 });
  for (let s = 0; s < length * 4; s++) if (full ? [0, 1, 3, 4, 6, 7].includes(s) : s === 0 || s === 5) bass(at + s * .25, full ? .21 : .5, root + (s === 7 ? 12 : 0), thin ? .6 : 1);
  const arp = [0, 2, 1, 3, 2, 0, 3, 1, 0, 2, 3, 1, 2, 3, 1, 2];
  for (let s = 0; s < length * 8; s++) if (full || s % 2 === 0) pluck(at + s * .125, notes[arp[s]] + (s % 8 === 6 ? 12 : 0), { gain: (s % 4 ? .62 : .85) * (thin ? .75 : 1), pan: s % 2 ? .55 : -.55, bright: 2200 + 2600 * (i / bars.length), d: .13 });
  if (full && !thin) for (let b = 0; b < 4; b++) { kicks.push(at + b * beat); if (b % 2) clap(at + b * beat); hat(at + b * beat + .25, .75, true); hat(at + b * beat + .125, .3); hat(at + b * beat + .375, .35); }
  at += length;
});
if (at !== END) throw new Error(`The score ends at ${at}s, not on the end card at ${END}s`);
kicks.forEach((k, i) => i && kick(k));
[[16.5, 81], [18, 84], [20, 88], [20.5, 86], [22, 83], [24, 79], [24.5, 83], [26, 84], [28, 88], [28.5, 91], [30, 86], [32, 83], [32.5, 86], [34, 88], [36, 84], [36.5, 88], [38, 86], [42, 84], [42.5, 88], [43, 91], [44, 86], [44.5, 91], [45, 95]].forEach(([t, m]) => bell(t, m, { gain: .55, d: .45, pan: .15, target: music }));
[84, 88, 91].forEach((m, i) => bell(TITLE + i * .07, m, { gain: .9, d: .7, pan: (i - 1) * .4 })); whoosh(OPEN - .55, .6, { gain: .6, peak: .7 });
for (let t = END - 1; t < END; t += .125) clap(t, .25 + (t - END + 1) * .6);
whoosh(END - 1.6, 1.6, { gain: .9, from: 300, to: 9000, peak: .97 });
// --- end card: home on C
kick(END, 1.1); clap(END, .8); pad(END, 3.2, [60, 64, 67, 71, 74], { gain: 1.3, from: 2600, to: 500 }); bass(END, 2.6, 36, 1);
[72, 76, 79, 83, 88].forEach((m, i) => bell(END + i * .06, m, { gain: .85, d: 1.1, pan: (i - 2) * .3 }));
{ const n = 21; for (let i = 0; i < n; i += 2) key(END + .9 + i * 1.05 / n, 1.1); } [79, 84, 88].forEach((m, i) => { key(END + 2.1 + i * .1, 1.3); bell(END + 2.1 + i * .1, m, { gain: .6, d: .6 }); });

// --- recorded interactions
for (const s of scenes) {
  if (s !== scenes[0]) whoosh(s.start - .06, .5, { gain: .55, from: 350, to: 3800, pan: ['write', 'math', 'source'].includes(s.id) ? -.4 : .4, peak: .45 });
  let last = -1;
  for (const e of [...s.events].sort((a, b) => a.at - b.at)) { const at = s.start + e.at; if (at >= s.end) continue;
    if (e.type === 'key' && at - last >= .068) { key(at); last = at; } if (e.type === 'click') click(at);
    if (e.type === 'pop') [76, 83, 88].forEach((m, i) => bell(at + i * .035, m, { gain: .5, d: .22, pan: (i - 1) * .3 })); if (e.type === 'wipe') whoosh(at, .6, { gain: .9, from: 400, to: 6000, peak: .4 }); }
}

// --- reverb (four damped combs and two allpasses per side), sidechain, master
for (let c = 0; c < 2; c++) {
  const x = wet[c], sum = new Float32Array(N);
  for (const d of [1557, 1617, 1491, 1422, 1277, 1356]) { const n = Math.round((d + c * 23) * SR / 44100 * 1.35), b = new Float32Array(n); let lp = 0; for (let i = 0, k = 0; i < N; i++, k = (k + 1) % n) { const v = b[k]; lp = v * .72 + lp * .28; b[k] = x[i] + lp * .82; sum[i] += v; } }
  for (const d of [225, 556]) { const n = Math.round((d + c * 23) * SR / 44100), b = new Float32Array(n); for (let i = 0, k = 0; i < N; i++, k = (k + 1) % n) { const v = b[k], y = v - sum[i] * .5; b[k] = sum[i] + v * .5; sum[i] = y; } }
  let next = 0, duck = 1, lp = 0;
  for (let i = 0; i < N; i++) {
    const t = i / SR; while (next + 1 < kicks.length && kicks[next + 1] <= t) next++;
    const since = t - kicks[next]; duck = since >= 0 && since < .5 ? 1 - .5 * Math.exp(-since / .09) : 1;
    // Only a trace of tail survives the freeze, so the silence reads as silence.
    const hush = t > FREEZE && t < IMPACT - .55 ? Math.exp(-(t - FREEZE) / .06) : 1, end = Math.min(1, (DURATION - t) / 1.1);
    const v = (music[c][i] * duck * .9 + drums[c][i] + sfx[c][i] * .95 + sum[i] * .085 * duck) * hush * Math.max(0, end);
    lp += (v - lp) * .0015; music[c][i] = Math.tanh((v - lp) * .95);
  }
}
const pcm = Buffer.alloc(44 + N * 8); pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + N * 8, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(3, 20); pcm.writeUInt16LE(2, 22); pcm.writeUInt32LE(SR, 24); pcm.writeUInt32LE(SR * 8, 28); pcm.writeUInt16LE(8, 32); pcm.writeUInt16LE(32, 34); pcm.write('data', 36); pcm.writeUInt32LE(N * 8, 40);
for (let i = 0; i < N; i++) { pcm.writeFloatLE(music[0][i], 44 + i * 8); pcm.writeFloatLE(music[1][i], 48 + i * 8); }
const raw = path.join(work, `audio-${id}.raw.wav`), final = path.join(work, `audio-${id}.wav`); await writeFile(raw, pcm);
const measure = file => { const r = spawnSync(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr; const tail = r.slice(r.lastIndexOf('Summary:')); return { I: Number(/I:\s+(-?[\d.]+)/.exec(tail)[1]), peak: Number(/Peak:\s+(-?[\d.]+)/.exec(tail)[1]) }; };
let gain = -14 - measure(raw).I, result;
for (let pass = 0; pass < 3; pass++) {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', raw, '-af', `volume=${gain}dB,aresample=192000,alimiter=limit=0.82:attack=2:release=60:level=false,aresample=48000`, '-c:a', 'pcm_s24le', final], { stdio: 'inherit' }); if (r.status) throw new Error('Master failed');
  result = measure(final); if (Math.abs(result.I + 14) < .3) break; gain += -14 - result.I;
}
console.log(id, result);
