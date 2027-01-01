import { readGrunts } from './grunts.js';
import { encodeWav } from './engine.js';
import * as library from './library.js';
import { JOBS, lipsOf } from './pack-mods.js';
import { oggRate, readPack } from './pack-open.js';
import { MOMENTS, halfSpeed, files, zip, toOgg, tidyClip, loadPack, savePack } from './pack.js';
import { readModel } from './net.js';
import { t, num, MB, put, speak } from './words.js';
import { stored, missing, install, remove, forgetOld, sizeOf, SPEECH, NEEDS, CHAT, ALL } from './voice-store.js';
// The villager network. If it cannot be loaded, the page still works with the older voice engine.
let model = null, grunts = null, singer = null;
const loading = fetch(new URL('../model/villager.bin', import.meta.url)).then(async (r) => { if (!r.ok) throw new Error(r.status); model = readModel(await r.arrayBuffer()); }).catch((e) => console.warn('Villager network not loaded, using the basic voice.', e));
let goofyGrunts = null; const loadingGoofy = fetch(new URL('../model/goofy-grunts.bin', import.meta.url)).then(async (r) => { if (!r.ok) throw new Error(r.status); goofyGrunts = readGrunts(await r.arrayBuffer()); }).catch(() => {});
const loadingVoice = Promise.all(['js/voice.wasm', 'model/voice.bin'].map(async (f) => { const r = await fetch(new URL(`../${f}`, import.meta.url)); if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })).then(([wasm, model]) => { singer = { wasm, model }; }).catch((e) => console.warn('New voice not loaded, using the older one.', e));
const loadingGrunts = fetch(new URL('../model/grunts.bin', import.meta.url)).then(async (r) => { if (!r.ok) throw new Error(r.status); grunts = readGrunts(await r.arrayBuffer()); }).catch((e) => console.warn('Grunts not loaded, using synthetic ones.', e));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(({ active }) => {
  if (!self.crossOriginIsolated && !live && !busy && !tape && !input && !sessionStorage.getItem('cores')) { sessionStorage.setItem('cores', '1'); return location.reload(); } // once, before anything is started
  navigator.serviceWorker.onmessage = ({ data }) => { if (data.kept) { offline = true; appNote(); } }; active.postMessage({ keep: $('version').textContent }); // the whole page, for days without internet
}).catch(() => {});
let offline = false, offer = null;
let scene = null;
const $ = (id) => document.getElementById(id);
const SR = 48000, MAX = 120;
const VOICE = { hum: 0.1, pitch: 0, rasp: 1 }; // where the sliders start
const say = (t, bad) => { $('status').textContent = t; $('status').classList.toggle('bad', !!bad); };

// --- microphone -------------------------------------------------------------
// The browser's own voice clean-up is off: it fights with a voice that talks over you.
async function openMic() {
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) throw new Error(t('This browser cannot use the microphone here. Open the page over https in a current browser.'));
  const id = $('mic').value;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: {
    deviceId: id ? { exact: id } : undefined, channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  let ctx, src;
  try {
    try { ctx = new AudioContext({ sampleRate: SR, latencyHint: 'interactive' }); src = ctx.createMediaStreamSource(stream); }
    catch { ctx?.close(); ctx = new AudioContext({ latencyHint: 'interactive' }); src = ctx.createMediaStreamSource(stream); }
    await ctx.audioWorklet.addModule(new URL('./worklet.js', import.meta.url));
    await ctx.resume();
  } catch (e) { stream.getTracks().forEach((t) => t.stop()); ctx?.close(); throw e; }
  listDevices();
  return { ctx, src, stream, close() { stream.getTracks().forEach((t) => t.stop()); return ctx.close(); } };
}
function why(e) {
  if (e.name === 'NotAllowedError') return t('The microphone is blocked. Allow it for this site in your browser, then try again.');
  if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') return t('That microphone was not found. Plug it in or pick another one.');
  if (e.name === 'NotReadableError') return t('Another program is using the microphone. Close it and try again.');
  return e.message;
}
async function listDevices() {
  const all = await navigator.mediaDevices.enumerateDevices();
  for (const [el, kind] of [[$('mic'), 'audioinput'], [$('sink'), 'audiooutput']]) {
    const was = el.value;
    el.replaceChildren(new Option(t('Default'), ''), ...all.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default').map((d) => new Option(d.label || t('Unnamed device'), d.deviceId)));
    el.value = was; if (el.selectedIndex < 0) el.value = '';
  }
}
const canSink = 'setSinkId' in (window.AudioContext?.prototype || {});
$('sinkrow').hidden = !canSink;

// --- instant ----------------------------------------------------------------
const REST = { level: 0, mouth: 0, f0: 103 };
let ready = '';
const brain = () => model; // null until it has loaded: then the older engine steps in
const onSpeakers = () => document.querySelector('[name=ears]:checked').value === 'speakers';
const earHint = () => { put($('earhint'), onSpeakers() ? 'He says hello first, to learn how your room echoes. Stay quiet for two seconds.' : 'Clearest sound and no waiting.'); };
let live = null, busy = false, face = REST;
const voice = () => ({ hum: +$('hum').value, pitch: +$('pitch').value, rasp: +$('rasp').value });
async function startLive() {
  if (busy || live) return; busy = true; $('go').disabled = true; say(t('Waking the villager…'));
  try {
    const m = await openMic(); await loading; await loadingGrunts; await loadingVoice;
    m.node = new AudioWorkletNode(m.ctx, 'villager', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { model: brain(), grunts, voice: singer } });
    m.node.port.postMessage(voice()); m.node.port.postMessage({ start: true, speakers: onSpeakers() });
    let hi = onSpeakers(), late = 0; m.node.port.onmessage = (e) => { if (live !== m) return; face = e.data;
      if (!late) { late = e.data.late; const ms = Math.round(((m.ctx.baseLatency || 0) + (m.ctx.outputLatency || 0) + late / m.ctx.sampleRate) * 1000); ready = t('Live. About {n} ms behind you.', { n: ms }); if (!hi) say(ready); } if (hi && !e.data.greeting) { hi = false; say(ready); } };
    m.node.onprocessorerror = () => { stopLive(); say(t('The voice engine stopped. Start it again.'), true); };
    m.stream.getTracks()[0].onended = () => { if (live === m) { stopLive(); say(t('The microphone was disconnected.'), true); } };
    if (canSink && $('sink').value) await m.ctx.setSinkId($('sink').value).catch(() => say(t('Could not use that output, so the default is playing.'), true));
    m.src.connect(m.node).connect(m.ctx.destination); live = m;
    put($('go'), 'Stop'); $('go').classList.add('on'); ready = t('Live.'); say(hi ? t('Shh: he says hello and listens to your room.') : ready);
  } catch (e) { say(why(e), true); }
  busy = false; $('go').disabled = false;
}
// Calls: his voice goes into a virtual cable, which other programs see as a microphone.
const CABLE = /cable (?:in|out)put|cable-[a-d]|vb-audio|blackhole|voicemeeter/i, apple = /Mac/.test(navigator.platform), phone = /Android|iPhone|iPad/i.test(navigator.userAgent) || (apple && navigator.maxTouchPoints > 1);
$('calls-pc').hidden = phone || !canSink; $('calls-phone').hidden = !$('calls-pc').hidden;
if (apple) { $('cable-link').textContent = 'BlackHole 2ch'; $('cable-link').href = 'https://existential.audio/blackhole/'; $('cable-mic').textContent = 'BlackHole 2ch'; }
$('call').onclick = async () => {
  if (busy) return; stopLive(); const note = (en, bad, vars) => { put($('call-note'), en, vars); $('call-note').classList.toggle('bad', !!bad); };
  try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((k) => k.stop()); } catch (e) { return say(why(e), true); } // device names stay hidden until the microphone is allowed
  await listDevices(); const all = await navigator.mediaDevices.enumerateDevices(), cable = [...$('sink').options].find((o) => o.value && CABLE.test(o.text));
  if (!cable) return note('No cable found yet. Install it with step 1, restart the browser, then press again.', true);
  $('sink').value = cable.value; const usual = all.find((d) => d.kind === 'audioinput' && d.deviceId === 'default') ?? all.find((d) => d.kind === 'audioinput');
  // installing a cable often makes it the default microphone: then pick a real one
  if (CABLE.test($('mic').selectedOptions[0]?.text) || (!$('mic').value && CABLE.test(usual?.label ?? ''))) { const real = [...$('mic').options].find((o) => o.value && !CABLE.test(o.text)); if (!real) return note('Only the cable was found as a microphone. Plug in a real microphone and press again.', true); $('mic').value = real.value; }
  document.querySelector('[value=headphones]').checked = true; earHint(); await startLive(); if (!live) return note('Could not start. Read what he says in his bubble.', true);
  note('Connected. You will not hear him here, only the people in your call will.');
};
function stopLive() { if (!live) return; $('call-note').textContent = ''; live.close(); live = null; face = REST; put($('go'), 'Start talking'); $('go').classList.remove('on'); say(''); }
$('go').onclick = () => (live ? stopLive() : startLive());
const restart = () => { if (live) { stopLive(); startLive(); } };
$('mic').onchange = restart;
for (const r of document.querySelectorAll('[name=who]')) r.onchange = () => { keep('hrmm-who', r.value); scene?.who(r.value); convert(); };
const who = () => document.querySelector('[name=who]:checked').value;
for (const r of document.querySelectorAll('[name=ears]')) r.onchange = () => { keep('hrmm-ears', r.value); earHint(); restart(); };
$('sink').onchange = () => live?.ctx.setSinkId($('sink').value).catch(() => say(t('Could not use that output.'), true));

// --- studio -----------------------------------------------------------------
let tape = null, input = null, output = null, worker = null, player = null, take = 'villager';
// A worker that is done stays a while: it still has the models open and remembers the clip.
let idle = null, idleFor = 0, clips = 0;
const rest = (w) => { dismiss(); w.onmessage = w.onerror = null; idle = w; idleFor = setTimeout(dismiss, 90e3); };
const dismiss = () => { clearTimeout(idleFor); idle?.terminate(); idle = null; };
const hire = () => { const w = idle ?? new Worker(new URL('./studio-worker.js', import.meta.url), { type: 'module' }); clearTimeout(idleFor); idle = null; return w; };
async function wake() { // get the models ready while you talk, if they are already on this device
  const need = NEEDS[who()]; if (idle || worker || !brain() || (await stored(need).catch(() => 0)) < sizeOf(need) || idle || worker) return; const w = hire(); w.postMessage({ warm: who() }); rest(w); clearTimeout(idleFor); idleFor = setTimeout(dismiss, 200e3);
}
async function record() {
  if (busy) return; busy = true; $('rec').disabled = true; stopPlay(); wake();
  try {
    const m = await openMic(), chunks = []; let n = 0;
    const node = new AudioWorkletNode(m.ctx, 'tape', { numberOfOutputs: 0 });
    node.port.onmessage = ({ data }) => {
      if (tape !== m) return; chunks.push(data); n += data.length;
      let s = 0; for (const v of data) s = Math.max(s, Math.abs(v)); face = { level: Math.max(face.level * 0.97, Math.min(1, s * 2)), mouth: 0.4, f0: 103 };
      const s2 = n / m.ctx.sampleRate; say(t('Recording {n} s', { n: num(s2, 1) })); if (s2 >= MAX) stopRec();
    };
    m.finish = () => { const x = new Float32Array(n); let o = 0; for (const c of chunks) { x.set(c, o); o += c.length; } return { x, sr: m.ctx.sampleRate }; };
    m.src.connect(node); tape = m; put($('rec'), 'Stop'); $('rec').classList.add('on');
  } catch (e) { say(why(e), true); }
  busy = false; $('rec').disabled = false;
}
function stopRec(use = true) {
  if (!tape) return; const m = tape; tape = null; const { x, sr } = m.finish(); m.close(); face = REST;
  put($('rec'), 'Record again'); $('rec').classList.remove('on'); say(''); if (use) load(x, sr, 'villager');
}
$('rec').onclick = () => (tape ? stopRec() : record());
$('open').onclick = () => { wake(); $('file').click(); };
$('file').onchange = () => { const f = $('file').files[0]; $('file').value = ''; if (f) openFile(f); };
async function openFile(f) {
  stopRec(false); how('file'); say(t('Opening {n}…', { n: f.name }));
  try {
    const b = await new OfflineAudioContext(1, 1, SR).decodeAudioData(await f.arrayBuffer());
    const n = Math.min(b.length, MAX * SR), x = new Float32Array(n);
    for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) x[i] += d[i] / b.numberOfChannels; }
    load(x, SR, f.name.replace(/\.[^.]+$/, '') + '-villager'); if (b.length > n) say(t('Only the first {n} minutes were used.', { n: MAX / 60 }));
  } catch { say(t('That file could not be read as audio. Try a WAV, MP3 or M4A.'), true); }
}
function load(x, sr, name) {
  let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v));
  if (x.length < sr * 0.2 || pk < 0.003) return say(t('Nothing was heard in that clip. Check the microphone and try again.'), true);
  for (let i = 0; i < x.length; i++) x[i] *= 0.7 / pk;
  input = { x, sr, id: ++clips }; take = name; suggest(name); $('trade').hidden = false; if (innerWidth <= 900) $('trade').scrollIntoView({ block: 'nearest' }); draw($('w-in'), input); convert();
}
// Typed words: a plain voice says them first, and that clip goes through the same steps as a recording.
const lang = () => document.querySelector('[name=lang]:checked').value;
// On devices with enough memory the reading voice stays ready for a while, next to the villager's.
const roomy = (navigator.deviceMemory ?? (/Android|iPhone|iPad/.test(navigator.userAgent) ? 2 : 8)) >= 4; let book = null, bookFor = 0;
const shutBook = () => { clearTimeout(bookFor); book?.terminate(); book = null; }, keepBook = (w) => { shutBook(); w.onmessage = w.onerror = null; book = w; bookFor = setTimeout(shutBook, 120e3); };
const openBook = () => { clearTimeout(bookFor); const w = book ?? new Worker(new URL('./studio-worker.js', import.meta.url), { type: 'module' }); book = null; return w; };
let opening = false;
async function getReady() { // while you are still typing
  if (!roomy || opening || busy || worker) return; opening = true;
  try { await wake(); if (!book && (await stored(SPEECH).catch(() => 0)) >= sizeOf(SPEECH) && !book && !worker) { const w = openBook(); w.postMessage({ warm: 'reader' }); keepBook(w); } } finally { opening = false; }
}
async function speakWords() {
  const text = $('words').value.trim(); if (!text || busy || tape || !await installed(SPEECH, speakWords)) return;
  stopPlay(); $('say').disabled = true; worker?.terminate(); worker = null; if (roomy) await wake(); else dismiss(); if (worker || busy) return canSay(); $('bar').style.width = 0; const w = worker = openBook(); $('say').disabled = true; say(t('He is reading your words…'));
  const end = (good) => { const mine = worker === w; if (mine) worker = null; if (good && mine && roomy) keepBook(w); else w.terminate(); canSay(); }, fail = () => { end(); say(t('Those words could not be spoken here. Check your connection and try again.'), true); }; w.onerror = fail;
  w.onmessage = ({ data: d }) => {
    if (d.failed) return fail(); if (d.stage === 'fetch') return say(t('Fetching the speaking part, only this once: {a} of {b}', { a: Math.round(d.progress * d.mb), b: MB(d.mb * 1e6) })); if (d.stage) return say(t('Reading your words: {n}%', { n: Math.round(d.progress * 100) }));
    end(true); showStored(); load(d.audio.subarray(0, MAX * d.sr), d.sr, 'villager-says');
  };
  w.postMessage({ text, lang: lang() });
}
const canSay = () => { $('say').disabled = !/[\p{L}\p{N}]/u.test($('words').value); };
$('words').oninput = () => { canSay(); getReady(); }; $('words').onfocus = getReady; $('say').onclick = speakWords;
$('words').onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !$('say').disabled) { e.preventDefault(); speakWords(); } };
// Your language is also the page's language.
const langHint = () => { speak(lang()); $('words').lang = lang(); for (const id of ['hum', 'pitch', 'rasp', 'speed', 'act']) paint(id); showStored(); checkSetup(); };
for (const r of document.querySelectorAll('[name=lang]')) r.onchange = () => { keep('hrmm-lang', r.value); if (!tape && !live) say(''); langHint(); if (!$('pack').hidden) drawPack(); if (!$('library').hidden) drawLibrary(); paintKeep(); if (!$('chat').hidden) { leaveChat(); $('log').replaceChildren(); enterChat(); } else { $('log').replaceChildren(); if (brain() && !live) convert(); } };
async function convert(again = false) {
  if (!input) return;
  const mine = input; if (!await installed(NEEDS[who()], convert) || input !== mine) return;
  if (!model || !grunts) { await loading; await loadingGrunts; await loadingGoofy; if (input !== mine) return; if (!model) return say(t('A part of this page did not load. Check your connection and reload the page.'), true); } stopPlay(); if (worker) { worker.terminate(); worker = null; } output = null; $('play-out').disabled = true; kept = null; paintKeep(); $('save').disabled = $('share').disabled = $('to-pack').disabled = true; $('to-which').hidden = true; draw($('w-out'), null);
  const w = worker = hire(); say(t('He is thinking it over…'));
  const fail = () => { w.terminate(); if (worker === w) worker = null; $('bar').style.width = 0; shutBook(); if (again !== true) return convert(true); /* a fresh start frees memory */ say(t('This device ran out of room for the AI. Close other tabs and apps, or try a shorter clip.'), true); };
  worker.onerror = fail;
  worker.onmessage = ({ data: d }) => {
    if (d.failed) return fail(); if (d.stage === 'fetch') say(t('Fetching the full villager voice, only this once: {a} of {b}', { a: Math.round(d.progress * d.mb), b: MB(d.mb * 1e6) })); else if (d.stage) say(t(d.progress < 0.35 ? 'He is listening to your words…' : d.progress < 0.95 ? 'He is saying it his way…' : 'Polishing…'));
    if (d.progress != null) { $('bar').style.width = `${d.progress * 100}%`; return; }
    output = { x: d.audio, sr: input.sr, track: d.track }; draw($('w-out'), output); showStored(); $('play-out').disabled = false; paintKeep(); $('save').disabled = $('share').disabled = $('to-pack').disabled = false; $('bar').style.width = 0; say(t('Ready: {n} s of villager.', { n: num(d.audio.length / input.sr, 1) })); scene?.cheer(); worker = null; rest(w);
  };
  worker.postMessage({ clip: input.id, audio: input.x, sr: input.sr, opts: { ...voice(), drawl: 1 / $('speed').value, act: +$('act').value, lang: lang(), who: who(), chatter: $('chatter').checked }, model: brain(), grunts: (who() === 'goofy' && goofyGrunts) || grunts });
}
// Your clip shows loudness; the villager's shows his tune, bar by bar.
function draw(c, clip, head = 0) {
  const g = c.getContext('2d'), B = 12, n = c.width / B, H = c.height; g.clearRect(0, 0, c.width, H); if (!clip) return;
  const css = getComputedStyle(c), ink = css.getPropertyValue('color'), rest = getComputedStyle(clip.track ? $('keep') : $('bar')).backgroundColor;
  for (let i = 0; i < n; i++) {
    g.globalAlpha = clip.track ? 1 : 0.55; g.fillStyle = i / n < head ? ink : rest;
    if (clip.track) {
      const { f0, level } = clip.track, a = Math.floor(i * f0.length / n), b = Math.max(a + 1, Math.floor((i + 1) * f0.length / n)); let l = 0, f = 0;
      for (let j = a; j < b; j++) if (level[j] > l) { l = level[j]; f = f0[j]; }
      block(g, i * B, f, l, H, B);
    } else {
      let p = 0; const a = Math.floor(i * clip.x.length / n), b = Math.floor((i + 1) * clip.x.length / n); for (let j = a; j < b; j += 4) p = Math.max(p, Math.abs(clip.x[j]));
      bar(g, i * B, H / 2, Math.max(8, p / 0.7 * H * 0.95), B);
    }
  }
  g.globalAlpha = 1;
}
function bar(g, x, y, h, B) { const w = B * 0.62; g.beginPath(); if (g.roundRect) g.roundRect(x + (B - w) / 2, y - h / 2, w, h, w / 2); else g.rect(x + (B - w) / 2, y - h / 2, w, h); g.fill(); }
const tone = (f) => Math.max(0, Math.min(1, Math.log2((f || 103) / 65) / 3.3));
function block(g, x, f0, level, H, B) { // height on the page: his pitch; length: how loud
  if (level < 0.05) { const a = g.globalAlpha; g.globalAlpha = a * 0.3; bar(g, x, H / 2, B * 0.62, B); g.globalAlpha = a; return; }
  const h = H * (0.12 + 0.4 * Math.min(1, level)); bar(g, x, Math.max(h / 2, Math.min(H - h / 2, (1.12 - tone(f0) * 1.05) * H)), h, B);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { draw($('w-in'), input); draw($('w-out'), output); });
function stopPlay() {
  if (!player) return; const p = player; player = null; p.src.onended = null; p.src.stop(); p.ctx.close(); p.btn.classList.remove('on'); draw(p.canvas, p.clip); face = REST;
}
function play(clip, btn, canvas, from = 0) {
  stopPlay(); if (!clip) return;
  const ctx = new AudioContext(), buf = ctx.createBuffer(1, clip.x.length, clip.sr), src = ctx.createBufferSource(); buf.copyToChannel(clip.x, 0);
  src.buffer = buf; src.connect(ctx.destination); src.onended = stopPlay; const p = player = { ctx, src, btn, canvas, clip }; btn.classList.add('on'); src.start(0, from * buf.duration); const t0 = ctx.currentTime - from * buf.duration;
  (function tick() {
    if (player !== p) return; const at = ctx.currentTime - t0, k = clip.track;
    if (k) { const i = Math.min(k.f0.length - 1, Math.floor(at / k.step)); face = { level: k.level[i], mouth: k.mouth[i], f0: k.f0[i] }; }
    draw(canvas, clip, at / buf.duration); requestAnimationFrame(tick);
  })();
}
for (const [k, get] of [['in', () => input], ['out', () => output]]) {
  const btn = $(`play-${k}`), c = $(`w-${k}`);
  btn.onclick = () => (player?.btn === btn ? stopPlay() : play(get(), btn, c));
  c.onclick = (e) => play(get(), btn, c, Math.min(0.99, e.offsetX / c.clientWidth));
}
// Its name: what he says, the file it came from, or a number. Yours once you type one.
const named4 = () => $('sound-name').value.trim() || $('sound-name').placeholder || t('Villager'), toFile = (clip, name) => new File([encodeWav(clip.x, clip.sr)], `${library.fileName(name)}.wav`, { type: 'audio/wav' });
let kept = null, keeping = false; // the card of the sound on screen, once it is saved
function suggest(from) {
  const mine = input; $('sound-name').value = from === 'villager-says' ? $('words').value.replace(/\s+/g, ' ').trim().slice(0, 40).trim() : from === 'villager' ? '' : from.replace(/-villager$/, '').slice(0, 60); $('sound-name').placeholder = t('Villager');
  if (from === 'villager') library.cards().then((l) => { if (input === mine && !$('sound-name').value) $('sound-name').value = t('Recording {n}', { n: l.length + 1 }); }).catch(() => {});
}
function paintKeep() { const done = kept && kept.name === named4(); put($('keep'), done ? 'Saved' : kept ? 'Save the new name' : 'Save to my library'); $('keep').disabled = !output || keeping || !!done; }
$('sound-name').oninput = paintKeep; $('sound-name').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('sound-name').blur(); } };
$('keep').onclick = async () => {
  if (!output || keeping) return; const mine = output, name = named4(); keeping = true; paintKeep();
  try { let card; if (kept) { await library.rename(kept, name); card = { ...kept, name }; } else { navigator.storage?.persist?.().catch(() => {}); card = await library.put(name, mine); } if (output === mine) { kept = card; $('sound-name').value = name; } say(t('Saved in your library: {n}', { n: name })); }
  catch (e) { console.warn('Not saved.', e); say(t('It could not be saved here. Use Download WAV instead.'), true); } keeping = false; paintKeep();
};
const wav = () => toFile(output, named4());
function download(file) { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); }
const canShare = !!navigator.canShare?.({ files: [new File([''], 'villager.wav', { type: 'audio/wav' })] });
const shareIt = (file) => navigator.share({ files: [file] }).catch((e) => { if (e.name !== 'AbortError') say(t('Sharing did not work here. Use Download WAV instead.'), true); });
async function drawLibrary() {
  let list = []; try { list = await library.cards(); } catch (e) { console.warn('No library.', e); return put($('library-note'), 'This browser does not let the page keep sounds.'); }
  put($('library-note'), list.length ? 'Only on this device. Press a name to change it.' : 'Nothing here yet. Make a sound in Studio, then press Save.');
  $('sounds').replaceChildren(...list.map((card) => {
    const li = document.createElement('li'), top = document.createElement('div'), low = document.createElement('div'), ear = document.createElement('button'), name = document.createElement('input'), long = document.createElement('small'), face = document.createElement('canvas'); let card4 = card, clip = null; face.width = 960; face.height = 192; face.hidden = true;
    const get = async () => (clip ??= await library.sound(card.id)), lost = () => say(t('This sound could not be opened.'), true);
    top.className = 'top'; low.className = 'row'; ear.className = 'play'; ear.setAttribute('aria-label', t('Play {n}', { n: card.name })); name.value = card.name; name.maxLength = 60; name.setAttribute('aria-label', t('Name')); long.textContent = `${num(card.seconds, 1)} s`;
    ear.onclick = async () => { if (player?.btn === ear) return stopPlay(); try { const c = await get(); if (!ear.isConnected) return; face.hidden = false; play(c, ear, face); } catch { lost(); } };
    name.onkeydown = (e) => { if (e.key === 'Enter') name.blur(); }; name.onchange = async () => { const n = name.value.trim(); if (!n) { name.value = card4.name; return; } try { await library.rename(card4, n); card4 = { ...card4, name: n }; if (kept?.id === card.id) { kept = card4; $('sound-name').value = n; paintKeep(); } ear.setAttribute('aria-label', t('Play {n}', { n })); say(t('Name changed.')); } catch { name.value = card4.name; lost(); } };
    const send = button('Share', async () => { try { shareIt(toFile(await get(), card4.name)); } catch { lost(); } }, 'main'), down = button('Download', async () => { try { download(toFile(await get(), card4.name)); } catch { lost(); } }, canShare ? '' : 'main'), gone = button('Delete', async () => { if (!confirm(t('Delete "{n}" from your library?', { n: card4.name }))) return; stopPlay(); try { await library.drop(card.id); } catch { return lost(); } if (kept?.id === card.id) { kept = null; paintKeep(); } drawLibrary(); }, 'bad');
    send.hidden = !canShare; top.append(ear, name, long); low.append(send, down, gone); li.append(top, face, low); return li;
  }));
}
$('share').hidden = !canShare;
$('share').onclick = () => shareIt(wav());
$('save').onclick = () => download(wav());

// --- shared controls ----------------------------------------------------------
const TEXT = {
  act: (v) => (v < 0.15 ? 'calm' : v < 0.75 ? 'a little' : v < 1.25 ? 'like the news' : 'over the top'),
  hum: (v) => (v < 0.15 ? 'only words' : v < 0.5 ? 'some in pauses' : v < 0.9 ? 'in every pause' : 'no words, only hummm'),
  pitch: (v) => (v ? `${v > 0 ? '+' : ''}${v}` : 'normal'), rasp: (v) => (v < 0.4 ? 'smooth' : v < 1.4 ? 'normal' : 'gravelly'), speed: (v) => (Math.abs(v - 1) < 0.02 ? 'like you' : t(v > 1 ? '{n}% faster' : '{n}% slower', { n: Math.round(Math.abs(v - 1) * 100) })),
};
function paint(id) { const e = $(id); e.style.setProperty('--v', `${(e.value - e.min) / (e.max - e.min) * 100}%`); const now = t(TEXT[id](+e.value)); e.previousElementSibling.querySelector('output').textContent = now; e.setAttribute('aria-valuetext', now); }
const send = () => live?.node.port.postMessage(voice());
for (const id of ['hum', 'pitch', 'rasp', 'speed', 'act']) { $(id).oninput = () => { paint(id); send(); }; $(id).onchange = () => convert(); }
$('chatter').onchange = () => convert();
const normal = () => { for (const k in VOICE) $(k).value = VOICE[k]; $('speed').value = $('act').value = 1; $('chatter').checked = false; for (const k of ['hum', 'pitch', 'rasp', 'speed', 'act']) paint(k); };
$('reset').onclick = () => { normal(); send(); convert(); };

// --- the downloaded AI --------------------------------------------------------
// One button fetches everything. The page looks for missing parts at every visit and offers to finish.
let unfinished = false; // stopped halfway, often because the phone paused this tab
document.addEventListener('visibilitychange', () => { if (!document.hidden && unfinished && !setting) $('setup-go').click(); });
let setting = null, waiting = null; // the download that is running; what to do once it is done
const canKeep = !!self.caches;
async function installed(names, then) { // are these parts here? If not, `then` runs once they are
  if (!canKeep || !(await missing(names).catch(() => [])).length) return true;
  waiting = then; say(t(setting ? 'Saved. He starts by himself when everything is installed.' : 'Saved. First press "{n}" at the top.', { n: t($('setup-go').textContent === t('Finish installing') ? 'Finish installing' : 'Start using the voice changer') })); if (!setting) { await checkSetup(); $('setup-go').scrollIntoView({ block: 'center' }); $('setup-go').focus({ preventScroll: true }); } return false;
}
async function checkSetup(broke) {
  if (setting || !canKeep) return; const need = (await missing().catch(() => [])).reduce((n, p) => n + p.size, 0), all = sizeOf(ALL); $('setup').hidden = !need; $('setup-track').hidden = true; if (!need) return;
  put($('setup-go'), need < all ? 'Finish installing' : 'Start using the voice changer'); $('setup-go').disabled = false;
  if (broke) put($('setup-note'), broke, { n: MB(need) }); else if (need < all) put($('setup-note'), 'Some parts are missing: {n} left to download.', { n: MB(need) });
  else put($('setup-note'), 'Downloads everything once ({n}): both villagers, typed words, the chat, English and French. Wi-Fi is best.', { n: MB(need) });
}
$('setup-go').onclick = () => (setting ??= (async () => {
  $('setup-go').disabled = true; put($('setup-go'), 'Installing…'); $('setup-track').hidden = false; let broke = null; say(waiting ? t('Saved. He starts by himself when everything is installed.') : '');
  try { await install((a, b) => { $('setup-track').firstElementChild.style.width = `${a / b * 100}%`; put($('setup-note'), '{a} of {b}. Keep this page open.', { a: MB(a), b: MB(b) }); }); }
  catch (e) { console.warn('Installing stopped.', e); broke = e.name === 'QuotaExceededError' ? 'Not enough free space on this device: {n} more needed.' : 'The download stopped. Check your connection and press again: {n} left, the rest is kept.'; }
  setting = null; unfinished = !!broke; await checkSetup(broke); appNote(); showStored(); if (broke) return; if (!(await missing()).length) say(t('Everything is installed. Record, open a file or type some words.')); const go = waiting; waiting = null; go?.();
})());
async function showStored() {
  const n = await stored().catch(() => 0); $('ai-size').textContent = t('On this device: {n}', { n: MB(n) }); $('ai-delete').disabled = !n; return n;
}
$('ai-delete').onclick = async () => {
  if (!confirm(t('Delete the AI from this device? Using Studio again will download {n}.', { n: MB(sizeOf(ALL)) }))) return;
  const working = !!worker; dismiss(); shutBook(); worker?.terminate(); worker = null; $('bar').style.width = 0; $('ai-delete').disabled = true;
  const left = await remove().catch(() => -1); await showStored(); checkSetup(); if (!$('settings').open) $('settings').showModal(); $('ai').open = true; $('ai-check').hidden = false; $('ai-check').open = true;
  put($('ai-result'), left === 0 ? 'Deleted. The page looked again and found none of it left.' : 'Some of it could not be deleted. Close other tabs of this site and try again.'); $('ai-result').classList.toggle('bad', left !== 0);
  if (working) say(t('Stopped, because the AI was deleted.'));
};
// --- as an app ------------------------------------------------------------------
const appNote = async () => { const all = canKeep && !(await missing().catch(() => [1])).length; put($('app-note'), offline && all ? 'Ready to work without internet.' : offline ? 'To use Studio without internet, press the green button at the top once.' : 'Not ready for use without internet yet. Keep the page open a moment.'); };
$('gear').onclick = () => $('settings').showModal(); $('settings-close').onclick = () => $('settings').close(); for (const d of document.querySelectorAll('dialog')) d.onclick = (e) => { if (e.target === d) d.close(); }; // a press next to it closes it
$('app').hidden = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; $('app-go').hidden = false; $('app-steps').hidden = true; });
$('app-go').onclick = async () => { const e = offer; offer = null; if (!e) return; e.prompt(); await e.userChoice; $('app-go').hidden = true; $('app-steps').hidden = false; };
addEventListener('appinstalled', () => { $('app').hidden = true; say(t('Installed. Look for the villager-talker icon.')); });

$('ai-site').textContent = location.hostname; forgetOld().catch(() => {});

function keep(k, v) { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } }
normal(); $('tune').open = innerWidth > 900;

if (keep('hrmm-ears') === 'headphones') document.querySelector('[value=headphones]').checked = true;
if (keep('hrmm-who') === 'goofy') document.querySelector('[value=goofy]').checked = true;
if (keep('hrmm-lang') === 'fr') document.querySelector('[value=fr]').checked = true;
earHint(); langHint(); canSay(); appNote();

// --- chat ---------------------------------------------------------------------
// You write, he answers with his own voice. All of it runs here, except a search in the wiki.
let clerk = null, asked = 0, speaker = null, thinking = false;
const bagOf = () => { try { return JSON.parse(keep('hrmm-bag')); } catch { return null; } };
let named = null; const names = import('./chat.js').then((m) => { named = m.count; }).catch(() => {});
function hush() { asked++; thinking = false; if (!speaker) return; const s = speaker; speaker = null; for (const n of s.on) { n.onended = null; n.stop(); } s.ctx.close(); face = REST; }
function leaveChat() { hush(); clerk?.terminate(); clerk = null; $('offer').hidden = true; }
function bubble(who, text, more) { const li = document.createElement('li'); li.className = who; li.lang = lang(); li.textContent = text; if (more) li.append(more); $('log').append(li); while ($('log').children.length > 60) $('log').firstChild.remove(); $('log').scrollTop = 1e6; return li; }
function chips(list) { $('chips').replaceChildren(...list.map((s) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = s; b.onclick = () => ask(s); return b; })); }
function showBag(bag) { const b = bag ?? bagOf() ?? { emerald: 10, wheat: 60, stick: 64, coal: 30, paper: 48 }; if (named) $('bag-list').replaceChildren(...Object.entries(b).map(([k, n]) => { const li = document.createElement('li'); li.textContent = named(n, k, lang() === 'fr'); return li; })); }
function showOffer(o) { $('offer').hidden = !o; if (!o || !named) return; const fr = lang() === 'fr'; $('offer-take').textContent = named(...o.take, fr); $('offer-give').textContent = named(...o.give, fr); }
// What he says comes in pieces. He starts once the rest will surely be ready in time, so he never stops halfway.
function follow(s, from, long, k) { (function tick() { if (speaker !== s || s.ctx.currentTime >= from + long) return; const at = s.ctx.currentTime - from; if (at >= 0) { const i = Math.min(k.f0.length - 1, Math.floor(at / k.step)); face = { level: k.level[i], mouth: k.mouth[i], f0: k.f0[i] }; } requestAnimationFrame(tick); })(); }
async function hear(d, id) {
  const s = speaker; if (!s || id !== asked || s.broken && d.clip) return; $('counter').dataset.said = d.last ? 'all' : 'part'; const slot = { wait: d.wait ?? 0, last: !!d.last }; s.line.push(slot);
  if (d.clip) { try { slot.buf = await s.ctx.decodeAudioData(d.clip); slot.track = d.track; } catch { if (!s.broken && id === asked) { s.broken = true; s.line = []; clerk?.postMessage({ chat: 'read', live: true, read: d.text, id, lang: lang(), voice: chatVoice() }); } return; } } // a browser that cannot open the recording: said live
  else { const p = d.part; if (p) { slot.buf = s.ctx.createBuffer(1, p.x.length, p.sr); slot.buf.copyToChannel(p.x, 0); slot.track = p.track; } }
  slot.done = true; if (speaker !== s || id !== asked) return; s.ctx.resume(); const wait = s.line.findIndex((q) => !q.done), ready = wait < 0 ? s.line : s.line.slice(0, wait); if (!ready.length) return; // always in order
  const { last, wait: rest } = ready[ready.length - 1], have = ready.reduce((n, q) => n + (q.buf?.duration ?? 0), 0) + (s.going ? Math.max(0, s.end - s.ctx.currentTime) : 0); if (!last && !s.going && have * 1000 < rest * 1.2 + 150) return; s.going = !last;
  say(''); for (const q of s.line.splice(0, ready.length)) { if (!q.buf) continue; const n = s.ctx.createBufferSource(); n.buffer = q.buf; n.connect(s.ctx.destination); const from = Math.max(s.end, s.ctx.currentTime + 0.05); s.end = from + q.buf.duration + (q.last ? 0.35 : 0.05); s.on.add(n); n.start(from); n.onended = () => { s.on.delete(n); if (!s.on.size) face = REST; }; follow(s, from, q.buf.duration, q.track); }
}
const mouthpiece = () => ({ ctx: new AudioContext(), on: new Set(), line: [], end: 0, going: false });
async function openShop() {
  if (clerk) return clerk; await Promise.all([loading, loadingVoice, names]); if (clerk || $('chat').hidden) return clerk; if (!model || !singer) { say(t('A part of this page did not load. Check your connection and reload the page.'), true); return null; }
  shutBook(); const w = clerk = new Worker(new URL('./studio-worker.js', import.meta.url), { type: 'module' }); say(t('He is walking to the counter…'));
  const broke = () => { if (clerk !== w) return; leaveChat(); say(t('He could not answer here. Close other tabs and apps, then try again.'), true); }; w.onerror = broke;
  w.onmessage = ({ data: d }) => {
    if (d.failed) return broke(); if (d.awake) { if (!thinking) { say(''); if ($('log').children.length === 1 && !speaker) { speaker = mouthpiece(); w.postMessage({ chat: 'read', read: $('log').textContent, id: asked, lang: lang(), voice: chatVoice() }); } } return; } if (d.stage || d.id !== asked) return;
    if (d.reply) { $('counter').dataset.said = 'part'; thinking = false; say(''); document.querySelector('#log .wait')?.remove(); bubble('him', d.reply.say, source(d.reply.from)); chips(d.reply.chips); showOffer(d.offer); keep('hrmm-bag', JSON.stringify(d.bag)); showBag(d.bag); if (d.reply.traded) scene?.cheer(); if (d.reply.search) bubble('him wait', '…'); }
    if (d.making) say(t('His voice is loading…')); if (d.part || d.clip) hear(d, d.id);
  };
  w.postMessage({ chat: 'wake', lang: lang(), model, singer, bag: bagOf() }); return w;
}
function source(from) { // where looked-up text comes from
  if (!from || !/^https:\/\/(fr\.)?minecraft\.wiki\//.test(from.url)) return null; const a = document.createElement('a'); a.href = from.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = `${from.title}, Minecraft Wiki (CC BY-NC-SA)`; return a;
}
const chatVoice = () => { const { pitch, rasp } = voice(); return { pitch, rasp }; };
async function ask(text) {
  text = text.trim(); if (!text || !clerk && !await installed(CHAT[lang()], () => { if (!$('chat').hidden) ask(text); })) return;
  hush(); const id = asked; speaker = mouthpiece(); document.querySelector('#log .wait')?.remove(); bubble('you', text); chips([]); thinking = true; bubble('him wait', '…'); // the sound is opened here, while your press still counts
  const w = await openShop(); if (!w || id !== asked) return; w.postMessage({ chat: 'ask', ask: text, id, lang: lang(), voice: chatVoice() });
}
$('ask').onsubmit = (e) => { e.preventDefault(); const v = $('ask-text').value; if (!v.trim()) return; $('ask-text').value = ''; ask(v); };
$('bag-reset').onclick = () => { try { localStorage.removeItem('hrmm-bag'); } catch { /* private window */ } leaveChat(); showBag(); openShop(); };
async function enterChat() {
  await names; showBag(); if (!$('log').children.length) { bubble('him', t('Hummm! A customer! Buying or selling? You can also ask me about Minecraft.')); chips([t('Show me your trades'), t('What do you buy?'), t('How do I find diamonds?')]); }
  if (canKeep && !(await missing(CHAT[lang()]).catch(() => [])).length && !$('chat').hidden) openShop();
}

const tabs = ['studio', 'library', 'live', 'chat', 'pack'];
const sky = (to) => { document.documentElement.dataset.mode = to; document.querySelector('[name=theme-color]').content = getComputedStyle(document.documentElement).backgroundColor; };
const how = (to) => { for (const r of document.querySelectorAll('[name=how]')) { r.checked = r.value === to; $(`how-${r.value}`).hidden = r.value !== to; } };
for (const r of document.querySelectorAll('[name=how]')) r.onchange = () => { stopRec(); how(r.value); };
function show(to) {
  stopLive(); stopRec(); stopPlay(); leaveChat(); if (!busy) say(''); sky(to); scene?.place(to); scene?.who(to === 'studio' ? who() : 'news'); $('extra').hidden = to !== 'studio'; $('tune').hidden = !['studio', 'live'].includes(to); if (to !== 'studio') wanted(null);
  for (const k of tabs) { const on = k === to; $(k).hidden = !on; $(`tab-${k}`).setAttribute('aria-selected', on); $(`tab-${k}`).tabIndex = on ? 0 : -1; }
  if (to === 'chat') enterChat(); if (to === 'pack') drawPack(); if (to === 'library') drawLibrary();
}
for (const k of tabs) {
  $(`tab-${k}`).onclick = () => { if ($(k).hidden) show(k); scrollTo(0, 0); };
  $(`tab-${k}`).onkeydown = (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const o = tabs[(tabs.indexOf(k) + (e.key === 'ArrowLeft' ? tabs.length - 1 : 1)) % tabs.length]; show(o); $(`tab-${o}`).focus(); } };
}
// --- your Minecraft pack ------------------------------------------------------
const JOB = { armorer: 'Armorer', butcher: 'Butcher', cartographer: 'Cartographer', cleric: 'Cleric', farmer: 'Farmer', fisherman: 'Fisherman', fletcher: 'Fletcher', leatherworker: 'Leatherworker', librarian: 'Librarian', mason: 'Mason', shepherd: 'Shepherd', toolsmith: 'Toolsmith', weaponsmith: 'Weaponsmith', nitwit: 'Nitwit (green robe)', none: 'No job yet' };
const whose = (c) => (c.jobs?.length ? c.jobs.map((j) => t(JOB[j])).join(', ') : t('Everyone'));
function jobPicker(c) { // who says it: everyone, or the jobs you tick
  const box = document.createElement('details'), top = document.createElement('summary'), all = button('Everyone', () => { c.jobs = []; paint(); }), grid = document.createElement('div'), chips = JOBS.map((j) => [j, button(JOB[j], () => { const has = c.jobs?.includes(j); c.jobs = has ? c.jobs.filter((k) => k !== j) : [...(c.jobs ?? []), j]; paint(); })]);
  const draw4 = () => { top.textContent = t('Who: {n}', { n: whose(c) }); all.setAttribute('aria-pressed', !c.jobs?.length); for (const [j, b] of chips) b.setAttribute('aria-pressed', !!c.jobs?.includes(j)); }, paint = () => { draw4(); stale(); saved(); };
  box.className = 'who'; grid.className = 'jobs'; grid.append(all, ...chips.map(([, b]) => b)); box.append(top, grid); draw4(); return box;
}
const SET = { lips: true, style: 'lively', often: 'normal' }; // how the pack is made
$('pack-set').onchange = async (e) => { await ready4(); const r = e.target; pack.set = { ...SET, ...pack.set, ...(r.id === 'set-lips' ? { lips: r.checked } : { [r.name.slice(4)]: r.value }) }; saved(); drawPack(); };
const stale = () => { made = null; $('pack-share').hidden = true; };
let pack = null, target = null, addTo = null, made = null, shown = MOMENTS[0];
const fresh = () => ({ name: t('My Villager Pack'), off: [], clips: [] }), ready4 = () => (pack ? Promise.resolve() : loadPack().catch(() => null).then((p) => { pack ??= p ?? fresh(); }));
const saved = () => savePack(pack).catch((e) => console.warn('The pack could not be kept.', e));
function wanted(m) { target = m; $('for-pack').hidden = !m; if (m) put($('for-name'), m.name); put($('to-pack'), m ? 'Add to my pack' : 'Add to my Minecraft pack'); $('to-pack').classList.toggle('main', !!m); }
$('for-stop').onclick = () => show('pack');
const button = (text, fn, cls = '') => { const b = document.createElement('button'); put(b, text); b.className = cls; b.onclick = fn; return b; };
async function drawPack() {
  await ready4(); $('pack-name').value = pack.name; stale(); pack.set = { ...SET, ...pack.set }; $('set-lips').checked = pack.set.lips; for (const k of ['style', 'often']) for (const r of document.querySelectorAll(`[name=set-${k}]`)) { r.checked = r.value === pack.set[k]; r.disabled = !pack.set.lips; }
  $('picks').replaceChildren(...MOMENTS.map((m) => { const b = button(m.name, () => { shown = m; stopPlay(); drawPack(); }), n = pack.clips.filter((c) => c.to === m.id).length + m.old.filter((o) => !pack.off.includes(o)).length, s = document.createElement('small'); s.textContent = n > 1 ? t('{n} sounds', { n }) : n ? t('1 sound') : t('silent'); b.setAttribute('aria-pressed', m === shown); b.append(s); return b; }));
  $('moments').replaceChildren(...[shown].map((m) => {
    const card = document.createElement('div'), h = document.createElement('h3'), hint = document.createElement('p'), list = document.createElement('ul'), row = document.createElement('div'); card.className = 'card moment'; put(h, m.name); put(hint, m.hint); hint.className = 'hint'; row.className = 'row';
    for (const c of pack.clips.filter((k) => k.to === m.id)) {
      const li = document.createElement('li'), name = document.createElement('span'), ear = document.createElement('button'), gone = document.createElement('button'), face = document.createElement('canvas'); ear.className = 'play'; ear.setAttribute('aria-label', t('Play {n}', { n: c.name })); face.width = face.height = 1; name.textContent = c.name;
      ear.onclick = () => (player?.btn === ear ? stopPlay() : play({ x: Float32Array.from(c.pcm, (v) => v / 32767), sr: c.sr }, ear, face)); gone.className = 'gone'; gone.textContent = '×'; gone.setAttribute('aria-label', t('Remove {n}', { n: c.name })); gone.onclick = () => { stopPlay(); pack.clips = pack.clips.filter((k) => k !== c); saved(); drawPack(); }; li.className = 'mine'; li.append(ear, name, gone, jobPicker(c)); list.append(li);
    }
    m.old.forEach((o, i) => { const li = document.createElement('li'), off = pack.off.includes(o), name = document.createElement('span'), b = button(off ? 'Put back' : 'Remove', () => { pack.off = off ? pack.off.filter((x) => x !== o) : [...pack.off, o]; saved(); drawPack(); }); name.textContent = t('Minecraft sound {n}', { n: i + 1 }); li.className = off ? 'old off' : 'old'; b.setAttribute('aria-label', `${b.textContent}: ${t(m.name)}, ${name.textContent}`); li.append(name, b); list.append(li); });
    const on = pack.clips.some((c) => c.to === m.id) || m.old.some((o) => !pack.off.includes(o)); if (!on) { const li = document.createElement('li'); li.className = 'hint'; li.textContent = t('He will be silent here.'); list.append(li); }
    row.append(button('Create a sound', () => { show('studio'); wanted(m); scrollTo(0, 0); }, 'main'), button('From my library', () => openShelf(m)), button('Add a file', () => { addTo = m; $('pack-file').click(); })); card.append(h, hint, list, row); return card;
  }));
}
async function openShelf(m) { // your saved sounds, one press each
  let list = []; try { list = await library.cards(); } catch { /* said below */ } put($('shelf-note'), list.length ? 'Press Add. You can add several.' : 'Nothing saved yet. Make a sound in Studio, then press Save.');
  $('shelf-list').replaceChildren(...list.map((card) => { const li = document.createElement('li'), name = document.createElement('span'), ear = document.createElement('button'), face = document.createElement('canvas'); face.width = face.height = 1; name.textContent = card.name; ear.className = 'play'; ear.setAttribute('aria-label', t('Play {n}', { n: card.name }));
    ear.onclick = async () => { if (player?.btn === ear) return stopPlay(); try { play(await library.sound(card.id), ear, face); } catch { say(t('This sound could not be opened.'), true); } };
    const add = button('Add', async () => { add.disabled = true; try { const s = await library.sound(card.id); await addClip(m, card.name, s.x, s.sr); put(add, 'Added'); drawPack(); } catch { add.disabled = false; say(t('This sound could not be opened.'), true); } }, 'main'); li.append(ear, name, add); return li; }));
  $('shelf').showModal();
}
$('shelf-close').onclick = () => $('shelf').close(); $('shelf').onclose = stopPlay; $('mods-close').onclick = () => $('mods').close();
const showMods = (done = '') => { $('mods-done').hidden = !done; $('mods-done').textContent = done; $('mods').showModal(); $('mods').scrollTop = 0; }; $('mods-open').onclick = () => showMods();
function clipOf(to, name, x, sr) { // kept as whole numbers, so a pack stays small on the device
  const y = tidyClip(x, sr); if (!y) throw new Error('silent'); return { to, name: name.slice(0, 60), sr, pcm: Int16Array.from(y, (v) => Math.max(-1, Math.min(1, v)) * 32767) };
}
async function addClip(m, name, x, sr) { await ready4(); pack.clips.push(clipOf(m.id, name, x, sr)); await saved(); }
async function openPack(f) { // an older pack: its sounds come back here, ready to be built the new way
  const b = $('pack-old'); b.disabled = true; say(t('Opening {n}…', { n: f.name }));
  try {
    await ready4(); const old = await readPack(new Uint8Array(await f.arrayBuffer())), clips = []; let bad = 0; if (!old.clips.length && !old.off.length) return say(t('No villager sounds found in this pack.'), true);
    for (const [i, c] of old.clips.entries()) { say(t('Taking out sound {a} of {b}…', { a: i + 1, b: old.clips.length })); try { const raw = await c.get(), sr = oggRate(raw), a = await new OfflineAudioContext(1, 1, sr).decodeAudioData(raw.slice().buffer), n = Math.min(a.length, Math.round(60 * sr * c.speed)), x = new Float32Array(n); for (let k = 0; k < a.numberOfChannels; k++) { const d = a.getChannelData(k); for (let j = 0; j < n; j++) x[j] += d[j] / a.numberOfChannels; } clips.push({ ...clipOf(c.to, c.name, x, Math.round(sr * c.speed)), jobs: c.jobs }); } catch (e) { console.warn('A sound was left out.', c.name, e); bad++; } }
    if (!clips.length && bad) return say(t('The sounds in this pack could not be read.'), true); if ((pack.clips.length || pack.off.length) && !confirm(t('Replace the pack you are making now with this one?'))) return say(t('Nothing was changed.'));
    stopPlay(); pack = { name: old.name || fresh().name, off: old.off, clips, set: { ...SET, ...old.set } }; shown = MOMENTS.find((m) => clips.some((c) => c.to === m.id)) ?? MOMENTS[0]; await saved(); await drawPack();
    say(bad ? t('{n} sounds are back, {bad} could not be read. Press "Create the pack" to rebuild it.', { n: clips.length, bad }) : clips.length === 1 ? t('1 sound is back. Press "Create the pack" to rebuild it.') : t('{n} sounds are back. Press "Create the pack" to rebuild it.', { n: clips.length }), !!bad);
  } catch (e) { console.warn('The pack did not open.', e); say(t('This file could not be opened. Choose the .zip of a Minecraft pack.'), true); } finally { b.disabled = false; }
}
$('pack-old').onclick = () => $('pack-zip').click(); $('pack-zip').onchange = () => { const [f] = $('pack-zip').files; $('pack-zip').value = ''; if (f) openPack(f); };
$('to-which').querySelector('.picks').append(...MOMENTS.map((m) => button(m.name, () => keepFor(m))));
$('to-pack').onclick = () => { if (target) keepFor(target); else $('to-which').hidden = !$('to-which').hidden; };
async function keepFor(m) {
  if (!output) return; await ready4(); const name = named4();
  try { await addClip(m, name, output.x, output.sr); shown = m; show('pack'); say(t('Added to your pack.')); } catch { say(t('This sound is empty.'), true); }
}
$('pack-file').onchange = async () => {
  const list = [...$('pack-file').files], m = addTo; $('pack-file').value = ''; let bad = 0; shown = m ?? shown; if (!m || !list.length) return; say(t('Opening {n}…', { n: list[0].name }));
  for (const f of list) try { const b = await new OfflineAudioContext(1, 1, SR).decodeAudioData(await f.arrayBuffer()), n = Math.min(b.length, 60 * b.sampleRate), x = new Float32Array(n); for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) x[i] += d[i] / b.numberOfChannels; } await addClip(m, f.name.replace(/\.[^.]+$/, ''), x, b.sampleRate); } catch { bad++; }
  await drawPack(); say(bad ? t('That file could not be read as audio. Try a WAV, MP3 or M4A.') : t('Added to your pack.'), !!bad);
};
$('pack-name').onchange = async () => { await ready4(); pack.name = $('pack-name').value.trim() || t('My Villager Pack'); $('pack-name').value = pack.name; made = null; $('pack-share').hidden = true; saved(); };
$('pack-new').onclick = () => { if (!confirm(t('Remove all your sounds from this pack and start over?'))) return; stopPlay(); pack = fresh(); saved(); drawPack(); };
$('pack-go').onclick = async () => {
  await ready4(); if (!pack.clips.length && !pack.off.length) return say(t('Add or remove a sound first.'), true); $('pack-go').disabled = true;
  try {
    const clips = []; for (const [i, c] of pack.clips.entries()) { say(t('Packing sound {a} of {b}…', { a: i + 1, b: pack.clips.length })); await new Promise((ok) => setTimeout(ok)); const x = Float32Array.from(c.pcm, (v) => v / 32767); clips.push({ to: c.to, name: c.name, jobs: c.jobs ?? [], seconds: x.length / c.sr, lips: lipsOf(x, c.sr), ogg: await (({ x: y, sr }) => toOgg(y, sr))(halfSpeed(x, c.sr)) }); }
    const quiet = await toOgg(new Float32Array(4410), 44100);
    const all = files({ name: pack.name, off: pack.off, clips, set: pack.set }, t('Made with villager-talker'), quiet), icon = await fetch('icons/192.png').then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null); if (icon) all['pack.png'] = new Uint8Array(icon);
    made = new File([zip(all)], `${pack.name.normalize('NFD').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '_') || 'Villager_Pack'}.zip`, { type: 'application/zip' }); $('pack-share').hidden = !navigator.canShare?.({ files: [made] });
    const a = document.createElement('a'); a.href = URL.createObjectURL(made); a.download = made.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); $('pack-how').open = true; say(t('Your pack is ready: {n}', { n: made.name })); scene?.cheer(); showMods(t('Your pack is ready: {n}', { n: made.name }));
  } catch (e) { console.warn('The pack failed.', e); say(t('The pack could not be made here. Reload the page and try again.'), true); }
  $('pack-go').disabled = false;
};
$('pack-share').onclick = () => made && navigator.share({ files: [made] }).catch((e) => { if (e.name !== 'AbortError') say(t('Sharing did not work here.'), true); });

let over = 0;
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drag'); clearTimeout(over); over = setTimeout(() => document.body.classList.remove('drag'), 200); });
addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (/\.zip$/i.test(f?.name)) { show('pack'); openPack(f); } else if (f) { if ($('studio').hidden) show('studio'); openFile(f); } });

sky('studio');

// --- stage --------------------------------------------------------------------
const sense = () => ({ level: face.level || 0, mouth: face.mouth || 0, pitch: tone(face.f0) * 2 - 0.9, busy: !!worker || thinking });
// The page works without 3D; a browser that lacks it just gets the plain sky.
import('./scene.js').then((m) => { scene = m.startScene($('world'), sense); scene.place(tabs.find((k) => !$(k).hidden)); scene.who(who()); }).catch((e) => console.warn('No 3D scene:', e.message));
const rib = $('ribbon'), rg = rib.getContext('2d'), past = Array(90).fill(null); let tickAt = 0;
(function roll(now) {
  requestAnimationFrame(roll); if (now - tickAt < 33) return; tickAt = now;
  past.push(face.level > 0.05 ? { ...face } : null); past.shift(); rg.clearRect(0, 0, rib.width, rib.height);
  if (past.some(Boolean)) past.forEach((f, i) => { if (f) { rg.globalAlpha = 0.25 + 0.75 * i / 90; rg.fillStyle = '#fff'; block(rg, i * 8, f.f0, f.level, rib.height, 8); rg.globalAlpha = 1; } });
})(0);
