// GitHub Pages cannot send the two headers that let a page use several processor cores. This adds them.
// It also asks for the newest version of every file, so an update never mixes old and new ones,
// and keeps one whole copy of the page (never half of a new one) for when there is no internet.
const PAGE = ['./', 'style.css', 'app.webmanifest', 'icons/192.png', 'icons/512.png', 'icons/icon.svg', 'fonts/rubik-latin-wght-normal.woff2',
  ...['ai', 'app', 'chat-talk', 'chat-trades', 'chat-voice', 'chat', 'echo', 'engine', 'grunts', 'hd', 'library', 'mouth-worker', 'mouth', 'net', 'pack', 'pack-mods', 'pack-open', 'profile', 'say', 'scene', 'studio-worker', 'understand', 'voice-store', 'voice', 'wiki', 'words', 'worklet'].map((n) => `js/${n}.js`),
  ...['mouth-cores', 'mouth-fma-cores', 'mouth-fma', 'mouth', 'voice'].map((n) => `js/${n}.wasm`), ...['villager', 'voice', 'grunts', 'goofy-grunts', 'chat-bank'].map((n) => `model/${n}.bin`),
  'vendor/three.min.js', 'vendor/ogg/encoder.min.js', 'vendor/ogg/ogg.wasm', 'vendor/ort/ort.wasm.min.mjs', 'vendor/ort/ort-wasm-simd-threaded.mjs'];
const KEPT = 'hrmm-page-', copies = async () => (await caches.keys()).filter((k) => k.startsWith(KEPT));
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => { if (e.data?.keep) e.waitUntil(keep(e.data.keep).then(() => e.source.postMessage({ kept: true })).catch(() => {})); });
async function keep(version) {
  const name = KEPT + version; if ((await copies()).includes(name) && (await (await caches.open(name)).keys()).length >= PAGE.length) return;
  const got = await Promise.all(PAGE.map(async (f) => { const r = await fetch(f, { cache: 'no-cache' }); if (!r.ok) throw new Error(f); return [f, r]; }));
  if (!(await got[0][1].clone().text()).includes(`>${version}<`)) throw new Error('another version is out'); // the next visit keeps that one
  const c = await caches.open(name); try { await Promise.all(got.map(([f, r]) => c.put(f, r))); } catch (e) { await caches.delete(name); throw e; }
  for (const k of await copies()) if (k !== name) await caches.delete(k);
}
async function copy(request) { // no internet: the kept page
  for (const k of await copies()) { const c = await caches.open(k), r = await c.match(request, { ignoreSearch: true }) ?? (request.mode === 'navigate' ? await c.match('./') : null); if (r) return r; }
  throw new TypeError('no internet');
}
self.addEventListener('fetch', (e) => {
  if (new URL(e.request.url).origin !== location.origin || e.request.method !== 'GET') return;
  if (e.request.url.includes('/model/studio/')) return; // the big AI files: faster without a stop here, and js/voice-store.js keeps them
  e.respondWith(fetch(e.request, e.request.cache === 'default' ? { cache: 'no-cache' } : {}).catch(() => copy(e.request)).then((r) => {
    if (!r.status || r.type === 'opaqueredirect') return r;
    const h = new Headers(r.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response([204, 205, 304].includes(r.status) ? null : r.body, { status: r.status, statusText: r.statusText, headers: h });
  }));
});
