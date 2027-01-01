import { gruntOver } from './grunts.js';
import { renderHd, readMemory, understand } from './hd.js';
import { Mouth, build, readWeights } from './mouth.js';
import { speak, SAY_RATE } from './say.js';
import { STORE, FILES, FULL, NEEDS, SPEECH, CHAT, sizeOf, place, forgetOld, whole } from './voice-store.js';

async function fetchParts(names, tell) {
  await forgetOld().catch(() => {});
  const store = await caches.open(STORE).catch(() => null), spare = {}; let got = 0;
  const total = sizeOf(names);
  for (const name of names) for (let i = 0; i < FILES[name].length; i++) {
    const url = place(name, i); if (await store?.match(url)) { got += FILES[name][i]; continue; }
    const r = await fetch(url, { cache: 'no-store' }); /* one copy only, so deleting it really deletes it */ if (!r.ok) throw new Error(`${url}: ${r.status}`);
    const bytes = new Uint8Array(FILES[name][i]), from = r.body.getReader(); let at = 0;
    for (;;) { const { done, value } = await from.read(); if (done) break; bytes.set(value, at); at += value.length; tell((got + at) / total); }
    if (at !== FILES[name][i]) throw new Error(`${url} is incomplete`);
    got += at; await store?.put(url, whole(bytes)).catch(() => { spare[url] = bytes; }); if (!store) spare[url] = bytes;
  }
  return async (name) => { // unzip straight into place, one piece at a time, to stay light on phones
    let i = 0; const zipped = new ReadableStream({ async pull(c) { if (i === FILES[name].length) return c.close(); const url = place(name, i++); c.enqueue(spare[url] ?? new Uint8Array(await (await store.match(url)).arrayBuffer())); } }, { highWaterMark: 0 });
    const all = new Uint8Array(FULL[name]), from = zipped.pipeThrough(new DecompressionStream('gzip')).getReader(); let at = 0;
    for (;;) { const { done, value } = await from.read(); if (done) break; all.set(value, at); at += value.length; } if (at !== all.length) throw new Error(`${name} did not unzip fully`); return all;
  };
}
async function engine(names) { // the parts, and the program that runs them
  const read = await fetchParts(names, (p) => postMessage({ stage: 'fetch', progress: p, mb: Math.round(sizeOf(names) / 1e6) }));
  const ort = await import('../vendor/ort/ort.wasm.min.mjs'); ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href; ort.env.wasm.wasmBinary = (await read('engine')).buffer; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(6, Math.max(1, navigator.hardwareConcurrency - 1 || 1)) : 1;
  return { ort, read, open: async (name) => ort.InferenceSession.create(await read(name), { executionProviders: ['wasm'] }) };
}
// Everything the full voice needs, made once and kept while this worker lives.
let kit = null, whose = null, heard = null;
const prepare = (who) => { if (whose !== who) { kit = null; whose = who; } return (kit ??= (async () => {
  const own = who === 'news' ? '' : `${who}-`, { ort, read, open } = await engine(NEEDS[who]), memory = own ? null : readMemory((await read('memory')).buffer), sound = await choir(readWeights(await read(`${own}sound`)), ort.env.wasm.numThreads, memory); let early = open('content');
  return { ort, memory, sound, open: (name) => { if (name === 'content' && early) { const e = early; early = null; return e; } return open(name === 'tune' ? `${own}tune` : name); } };
})().catch((e) => { kit = null; throw e; })); };
async function choir(weights, most, memory) { // one mouth per core, sharing one copy of the weights
  const cores = most > 1, module = await build(cores), first = new Mouth(module, { weights, workers: most, cores }), cord = weights.cord; let crew = [];
  if (cores && self.Worker) { const all = Array.from({ length: most }, (_, id) => new Promise((ok) => { const w = new Worker(new URL('./mouth-worker.js', import.meta.url), { type: 'module' }); w.onmessage = () => ok(w); w.onerror = () => { w.terminate(); ok(null); }; w.postMessage({ module, shared: first.share(), id }); setTimeout(ok, 8000, null); })); crew = (await Promise.all(all)).filter(Boolean); }
  first.use(crew.length ? most : 0);
  return { cord, alike: memory && first.remember(memory.c, 768), async make(jobs, tell) {
    let next = 0, done = 0; const out = [], got = (at, audio) => { out.push({ at, audio }); tell(++done / jobs.length); };
    if (!crew.length) for (const j of jobs) { got(j.at, first.run(j.z, j.src)); await 0; }
    else await Promise.all(crew.map((w) => new Promise((ok, no) => { const go = () => { const j = jobs[next++]; if (!j) return ok(); w.onmessage = ({ data }) => { got(j.at, data); go(); }; w.onerror = no; w.postMessage(j, [j.z.buffer, j.src.buffer]); }; go(); })));
    return out;
  } };
}
async function full({ audio, sr, opts, model, clip }) {
  const who = opts.who in NEEDS ? opts.who : 'news', parts = await prepare(who), tell = (p) => postMessage({ stage: 'voice', progress: p }), key = `${clip} ${opts.lang === 'fr'} ${who}`;
  if (heard?.key !== key) { heard = null; heard = { key, ...await understand(audio, sr, model, parts, opts.lang, (p) => tell(p * 0.35)) }; }
  return renderHd(audio, sr, model, parts, opts, tell, heard);
}
// The reading voice, also kept: all its parts are opened at once, and stay open for the next words.
let reader = null;
const readerReady = () => (reader ??= (async () => {
  const { ort, read, open } = await engine(SPEECH), had = {}; for (const n of SPEECH) if (/^say-(text|time|flow|sound)$/.test(n)) (had[n] = open(n)).catch(() => {});
  return { ort, style: JSON.parse(new TextDecoder().decode(await read('say-style'))), open: async (n) => { const s = await had[n]; return { run: (x) => s.run(x), release() {} }; } };
})().catch((e) => { reader = null; throw e; }));
async function say({ text, lang }) {
  const [kit, { script, tighten }] = await Promise.all([readerReady(), import('./chat-voice.js')]);
  const parts = script(text, 1e4), words = parts.filter((p) => p.say), out = []; let done = 0;
  for (const p of parts) out.push(tighten(await speak(p.say, lang, kit, (q) => postMessage({ stage: 'say', progress: (done + q) / words.length })), SAY_RATE, 0.3, 0.08)), done++;
  const audio = new Float32Array(out.reduce((n, x) => n + x.length, 0) + SAY_RATE * 0.3); let at = SAY_RATE * 0.15; for (const x of out) { audio.set(x, at); at += x.length; } postMessage({ done: true, audio, sr: SAY_RATE }, [audio.buffer]);
}
// The chat keeps its parts open between answers. Each answer is cut into breaths, so he starts talking early, and his fixed answers were recorded ahead.
let talker = null, turn = 0;
const wake = (d) => (talker ??= (async () => {
  const [{ readWords, meaning }, { Villager, tidy }, voice, { lookUp }, { ort, read, open }, bank] = await Promise.all([import('./understand.js'), import('./chat.js'), import('./chat-voice.js'), import('./wiki.js'), engine(CHAT.en), fetch(new URL('../model/chat-bank.bin', import.meta.url)).then(async (r) => { if (!r.ok) throw new Error(r.status); return new Int8Array(await r.arrayBuffer()); })]);
  const words = readWords(new TextDecoder().decode(await read('chat-words'))), net = await open('chat-brain'), had = {}, style = JSON.parse(new TextDecoder().decode(await read('say-style')));
  const kit = { ort, style, open: async (n) => { const s = await (had[n] ??= open(n)); return { run: (x) => s.run(x), release() {} }; } };
  const books = {}, lines = (fr) => (books[fr] ??= read(fr ? 'chat-lines-fr' : 'chat-lines-en').then(voice.readLines).catch(() => null));
  return { tidy, voice, lookUp, lines, pace: 60, kit, model: d.model, singer: d.singer, him: new Villager(bank, d.bag ? { bag: d.bag } : {}), think: (t) => meaning(t, words, net, ort) };
})().catch((e) => { talker = null; throw e; }));
async function chat(d) {
  const me = ++turn, c = await wake(d), fr = d.lang === 'fr', send = (m, move = []) => me === turn && postMessage({ id: d.id, ...m }, move); if (d.chat === 'wake') return postMessage({ awake: true }); let text = d.read, look = null, cut = null;
  if (d.chat === 'ask') { const { him } = c, r = him.reply(d.ask, await c.think(c.tidy(d.ask)), fr); text = r.say; cut = r.cut; send({ reply: r, bag: him.bag, offer: him.offer && { take: him.offer.take, give: him.offer.give } }); if (r.search) look = search(r, c, fr); }
  await tell(text, d, c, fr, () => me === turn, send, cut); if (!look) return;
  const found = await look; if (me !== turn) return; const say = found.say; send({ reply: { say, from: found.from, chips: c.him.answer('', fr, found.from ? 'done' : 'lost').chips }, bag: c.him.bag, more: true }); await tell(say, d, c, fr, () => me === turn, send);
}
async function search(r, c, fr) { // the whole wiki; without internet, what he knows himself
  let page = null, bad = false; try { page = await c.lookUp(r.search, fr, c.think); } catch (e) { console.warn('The wiki did not answer.', e); bad = true; }
  return page ? { say: `${fr ? 'Le livre dit :' : 'The book says:'} ${page.text}`, from: { title: page.title, url: page.url } } : { say: r.backup ?? c.him.line(bad ? 'closed' : 'nothing', fr) };
}
let noStudio = false; // French is much clearer in the Studio voice; the Instant voice is the backup
async function studio(x, c) { if (noStudio) return null; try { const p = await prepare('news'), opts = { hum: 0.1, pitch: 0, rasp: 1, act: 1, drawl: 1, who: 'news', lang: 'fr' }, y = await renderHd(x, SAY_RATE, c.model, p, opts, () => {}, await understand(x, SAY_RATE, c.model, p, 'fr', () => {})); y.sr = SAY_RATE; return y; } catch (e) { console.warn('French answers use the Instant voice.', e); noStudio = true; return null; } }
async function tell(text, d, c, fr, still, send, cut) {
  const book = !d.live && await c.lines(fr), some = book && cut?.map((x) => book[x] ?? book[x.replace(/ ?[.,!?:]+$/, '')]);
  if (some?.every(Boolean)) return some.forEach((q, i) => send({ clip: q.bytes.slice().buffer, track: q.track, text, last: i === some.length - 1 })); // a trade, put together from recorded phrases
  const ready = book && book[text]; if (ready) return send({ clip: ready.bytes.slice().buffer, track: ready.track, text, last: true }); // recorded ahead
  send({ making: true }); const rich = fr, parts = c.voice.script(text); let left = parts.reduce((n, p) => n + (p.say?.length ?? 0), 0);
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i], last = i === parts.length - 1;
    const t = performance.now(), x = c.voice.tighten(await speak(p.say, d.lang, c.kit), SAY_RATE); await new Promise((ok) => setTimeout(ok)); if (!still()) return;
    const y = (rich && await studio(x, c)) || c.voice.villager(x, SAY_RATE, c.model, c.singer, d.voice); if (!still()) return; left -= p.say.length; c.pace = (performance.now() - t) / p.say.length; send({ part: { x: y.audio, sr: y.sr ?? c.voice.CHAT_RATE, track: y.track }, wait: left * c.pace, last }, [y.audio.buffer]);
  }
}
onmessage = async ({ data }) => {
  if (data.chat) { try { await chat(data); } catch (e) { console.warn('The chat failed.', e); postMessage({ failed: true, id: data.id }); } return; }
  if (data.text) { try { await say(data); } catch (e) { console.warn('Could not say it.', e); postMessage({ failed: true }); } return; }
  if (data.warm === 'reader') { readerReady().catch(() => {}); return; }
  if (data.warm) { prepare(data.warm).catch(() => {}); return; } // the real try reports what went wrong
  const { audio, sr, model, grunts } = data, { hum, pitch, chatter } = data.opts, opts = data.opts = grunts ? { ...data.opts, hum: Math.min(0.1, hum), chatter: false } : data.opts;
  let r; try { r = await full(data); } catch (e) { console.warn('The voice failed.', e); return postMessage({ failed: true }); }
  r.audio = gruntOver(r.audio, sr, grunts, { hum, pitch, pauses: chatter }, r.track);
  postMessage({ done: true, audio: r.audio, track: r.track }, [r.audio.buffer]);
};
