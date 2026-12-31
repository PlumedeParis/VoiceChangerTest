// Text to speech: turns typed words into a plain voice, which Studio then turns into the villager.
// The model is Supertonic 2 by Supertone (shrunk to 8 bits here). Its licence is in model/studio/SPEECH-LICENSE.txt.
export const SAY_RATE = 44100;
const CHUNK = 512 * 6, WIDTH = 144, STEPS = 8, PAUSE = 0.3, PACE = 1.15; // PACE: 1 is the model's own, rather slow reading

export function tidy(text) { // only what the model can read
  let t = text.normalize('NFC').replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '').replace(/[–‑—]/g, '-').replace(/[“”«»]/g, '"').replace(/[‘’´`]/g, "'").replace(/…/g, '...').replace(/[_[\]|/#→←♥☆♡©\\<>{}*~^]/g, ' ').replace(/\s+/g, ' ').replace(/ ([,.;:!?])/g, '$1').trim();
  if (t && !/[.!?;:,'")]$/.test(t)) t += '.'; return /[\p{L}\p{N}]/u.test(t) ? t : '';
}
export function sentences(text, most = 220) { // short enough to say in one breath
  const out = []; for (const line of text.split(/\n+/)) for (const s of tidy(line).match(/[^.!?]+[.!?]*["')]*\s*|[.!?]+/g) || []) {
    let rest = s.trim(); while (rest.length > most) { let cut = Math.max(rest.lastIndexOf(', ', most), rest.lastIndexOf('; ', most)); if (cut < 40) cut = rest.lastIndexOf(' ', most); if (cut < 1) cut = most; out.push(rest.slice(0, cut + 1).trim()); rest = rest.slice(cut + 1).trim(); }
    if (/[\p{L}\p{N}]/u.test(rest)) out.push(rest);
  } return out;
}
// parts: { ort, open(name), style } - one model is held at a time, for phones
// Very short sentences read alone lose words, so they are read together with their neighbours.
export function together(list, least = 60, most = 220) { const out = []; for (const s of list) { const l = out[out.length - 1]; if (l && (l.length < least || s.length < least) && l.length + s.length < most) out[out.length - 1] += ` ${s}`; else out.push(s); } return out; }
// A short sentence read on its own loses words ("want to" is gone), so he first says another one, which is cut off again.
const SHORT = 60, LEAD = { en: 'I have something very important to tell you now.', fr: 'J’ai quelque chose de très important à te dire maintenant.' };
export function afterLead(x, share, sr = SAY_RATE) { // where the first sentence ends: the clearest silence near where its share of the letters says it is
  const w = Math.round(sr / 100), n = Math.floor(x.length / w), e = Float32Array.from({ length: n }, (_, i) => { let s = 0; for (let j = i * w; j < (i + 1) * w; j++) s += x[j] * x[j]; return Math.sqrt(s / w); }), top = Math.max(...e) * 0.025, near = share * n;
  let best = 0, cut = Math.round(near); for (let i = Math.round(near * 0.65); i < Math.min(n, near * 1.35); i++) if (e[i] < top) { let j = i; while (j < n && e[j] < top) j++; const good = (j - i) * (1 - 0.8 * Math.abs((i + j) / 2 - near) / (0.35 * near + 1)); if (j < n - 8 && good > best) { best = good; cut = j; } i = j; } return Math.max(0, cut - 6) * w;
}
export async function speak(text, lang, { ort, open, style, pace = PACE }, tell = () => {}) {
  const f32 = (d, dims) => new ort.Tensor('float32', d instanceof Float32Array ? d : Float32Array.from(d), dims), ttl = f32(style.ttl, style.ttlDims), dp = f32(style.dp, style.dpDims);
  const lead = LEAD[lang] ?? LEAD.en, list = together(sentences(text)).flatMap((s) => (s.length < SHORT ? [{ s: `${lead} ${s}`, cut: (lead.length + 1) / (lead.length + s.length + 1) }] : [{ s }])).map(({ s, cut }) => { const t = `<${lang}>${s.normalize('NFKD')}</${lang}>`, ids = BigInt64Array.from(Array.from({ length: t.length }, (_, i) => BigInt(style.index[t.charCodeAt(i)] ?? -1))); return { cut, ids: new ort.Tensor('int64', ids, [1, t.length]), mask: f32(new Float32Array(t.length).fill(1), [1, 1, t.length]) }; });
  if (!list.length) throw new Error('Nothing to say');
  const time = await open('say-time'); for (const s of list) s.n = Math.floor((await time.run({ text_ids: s.ids, style_dp: dp, text_mask: s.mask })).duration.data[0] / pace * SAY_RATE); await time.release(); tell(0.05);
  const read = await open('say-text'); for (const s of list) s.emb = (await read.run({ text_ids: s.ids, style_ttl: ttl, text_mask: s.mask })).text_emb; await read.release(); tell(0.15);
  const flow = await open('say-flow'); let done = 0;
  for (const s of list) {
    s.L = Math.ceil(s.n / CHUNK); let x = Float32Array.from({ length: WIDTH * s.L }, () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random())); const lm = f32(new Float32Array(s.L).fill(1), [1, 1, s.L]);
    for (let i = 0; i < STEPS; i++) { x = (await flow.run({ noisy_latent: f32(x, [1, WIDTH, s.L]), text_emb: s.emb, style_ttl: ttl, latent_mask: lm, text_mask: s.mask, current_step: f32([i], [1]), total_step: f32([STEPS], [1]) })).denoised_latent.data; tell(0.15 + 0.65 * ++done / (STEPS * list.length)); }
    s.x = x;
  }
  await flow.release(); const mouth = await open('say-sound'), gap = Math.round(PAUSE * SAY_RATE), out = new Float32Array(list.reduce((a, s) => a + s.n + gap, gap)); let at = gap;
  for (const s of list) { const w = (await mouth.run({ latent: f32(s.x, [1, WIDTH, s.L]) })).wav_tts.data; const y = s.cut ? w.subarray(afterLead(w.subarray(0, s.n), s.cut), s.n) : w.subarray(0, s.n); out.set(y, at); at += y.length + gap; }
  await mouth.release(); tell(1); return out.slice(0, at);
}
