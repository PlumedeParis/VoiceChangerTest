// The full Studio voice on this device: what it is made of, where it is kept, and how to remove it.
export const STORE = 'hrmm-voice-3', OLD = ['hrmm-voice-1', 'hrmm-voice-2'];
// Zipped, in pieces small enough for GitHub: bytes per piece, and bytes once unzipped.
export const FILES = {content: [25000000, 23697814], tune: [7602177], sound: [8770313], memory: [2416409], engine: [3792479],
  'goofy-tune': [8150742], 'goofy-sound': [9053061],
  'say-time': [646946], 'say-text': [4098165], 'say-flow': [19875173], 'say-sound': [14197971], 'say-style': [33426], 'chat-brain': [17620794], 'chat-words': [131063], 'chat-lines-en': [7508485], 'chat-lines-fr': [7221280]};
export const FULL = {content: 98475251, tune: 16136375, sound: 14429364, memory: 3162120, engine: 14848852,
  'goofy-tune': 16029145, 'goofy-sound': 14429364,
  'say-time': 796989, 'say-text': 7185496, 'say-flow': 33968066, 'say-sound': 25642643, 'say-style': 304784, 'chat-brain': 19238561, 'chat-words': 375923, 'chat-lines-en': 7926335, 'chat-lines-fr': 7627068};
// What each job needs. The engine is shared, so it is only fetched once.
export const NEEDS = { news: ['content', 'tune', 'sound', 'memory', 'engine'], goofy: ['content', 'goofy-tune', 'goofy-sound', 'engine'] };
export const SPEECH = ['engine', 'say-time', 'say-text', 'say-flow', 'say-sound', 'say-style'];
// The chat: his understanding, a reading voice, and his recorded answers.
export const CHAT = { en: [...SPEECH, 'chat-brain', 'chat-words', 'chat-lines-en'], fr: [...new Set([...NEEDS.news, ...SPEECH, 'chat-brain', 'chat-words', 'chat-lines-fr'])] };
export const sizeOf = (names) => names.flatMap((n) => FILES[n]).reduce((a, b) => a + b, 0);
// A replaced voice gets a new file name, so a device never mixes the old one with the new one.
export const place = (name, i) => new URL(`../model/studio/${name.replace('goofy-', 'goofy-g-')}.${i}`, import.meta.url).href;
const pieces = Object.entries(FILES).flatMap(([name, sizes]) => sizes.map((size, i) => ({ name, url: place(name, i), size })));

export const ALL = Object.keys(FILES);
// The pieces that are not on this device, or not whole.
export async function missing(names = ALL) {
  const want = pieces.filter((p) => names.includes(p.name)); if (!self.caches || !await caches.has(STORE)) return want;
  const c = await caches.open(STORE), out = []; for (const p of want) { const r = await c.match(p.url), n = r?.headers.get('content-length'); if (!r || (n && +n !== p.size)) out.push(p); } return out;
}
// Fetch what is missing. Finished pieces are kept, so a broken download goes on where it stopped.
export async function install(tell = () => {}) {
  await forgetOld(); const list = await missing(), total = sizeOf(ALL); let got = total - list.reduce((n, p) => n + p.size, 0); tell(got, total); if (!list.length) return;
  navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear it by itself
  const store = await caches.open(STORE);
  for (const p of list) for (let go = 1; ; go++) {
    let at = 0; try {
      const r = await fetch(p.url, { cache: 'no-store' }); if (!r.ok) throw new Error(`${p.url}: ${r.status}`); const bytes = new Uint8Array(p.size), from = r.body.getReader();
      for (;;) { const { done, value } = await from.read(); if (done) break; bytes.set(value, at); at += value.length; tell(got + at, total); } if (at !== p.size) throw new Error(`${p.url} is incomplete`);
      await store.put(p.url, whole(bytes)); got += p.size; break;
    } catch (e) { tell(got, total); if (go === 3 || e.name === 'QuotaExceededError') throw e; await new Promise((ok) => setTimeout(ok, 1500 * go)); }
  }
}
export const whole = (bytes) => new Response(bytes, { headers: { 'content-length': String(bytes.length) } });
// Bytes really present right now, looked up piece by piece: of everything, or of some parts.
export async function stored(names = ALL) {
  return sizeOf(names) - (await missing(names)).reduce((n, p) => n + p.size, 0);
}
export async function forgetOld() { if (self.caches) for (const k of OLD) await caches.delete(k);
  if (self.caches && await caches.has(STORE)) { const c = await caches.open(STORE), good = new Set(pieces.map((p) => p.url)); for (const r of await c.keys()) if (!good.has(r.url)) await c.delete(r); } // pieces an update replaced
}
export async function remove() { if (self.caches) await caches.delete(STORE); await forgetOld(); return stored(); }
