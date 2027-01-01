// A villager who looks at you and talks: at his news desk, as a reporter in the village, at his stall, or between his music blocks.
// All art is drawn here in code.
import * as T from '../vendor/three.min.js';

const P = 1 / 16; // one texture pixel, in blocks
const rng = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;

function tex(w, h, draw, seed = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), r = rng(seed);
  const px = (col, x, y, a = 1, b = 1) => { g.fillStyle = col; g.fillRect(x, y, a, b); };
  const noise = (cols, x = 0, y = 0, a = w, b = h) => { for (let i = x; i < x + a; i++) for (let j = y; j < y + b; j++) px(cols[r() * cols.length | 0], i, j); };
  draw(px, noise, r); const t = new T.CanvasTexture(c); t.magFilter = T.NearestFilter; t.minFilter = 1008 /* smooth when small */; t.anisotropy = 8; t.colorSpace = T.SRGBColorSpace; return t;
}
const mat = (t, o = {}) => new T.MeshLambertMaterial({ map: t, ...o });

function blocks() {
  const dirt = ['#866043', '#79553a', '#8f6a4c', '#6b4a32'], green = ['#6ea243', '#7bb04c', '#649a3c', '#83b955'];
  const m = {};
  const grassTop = mat(tex(16, 16, (p, n) => n(green), 3)), dirtM = mat(tex(16, 16, (p, n) => n(dirt), 4));
  const grassSide = mat(tex(16, 16, (p, n, r) => { n(dirt); for (let x = 0; x < 16; x++) for (let y = 0, d = 2 + r() * 3; y < d; y++) p(green[r() * 4 | 0], x, y); }, 5));
  m.grass = [grassSide, grassSide, grassTop, dirtM, grassSide, grassSide];
  m.path = mat(tex(16, 16, (p, n) => n(['#a98d53', '#b3965a', '#9c814a', '#947a48']), 6));
  const bark = mat(tex(16, 16, (p, n, r) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) p(['#5f4a2c', '#6d5634', '#4e3c23'][(x * 7 + (r() > 0.8 ? 1 : 0)) % 3], x, y); }, 7));
  m.log = bark;
  m.planks = mat(tex(16, 16, (p, n, r) => { n(['#a98650', '#b18d57', '#a07e4a']); for (let y = 3; y < 16; y += 4) { p('#6f5630', 0, y, 16, 1); p('#7d6238', (y * 5) % 16, y - 3, 1, 3); } }, 8));
  m.cobble = mat(tex(16, 16, (p, n, r) => { n(['#7a7a7a', '#868686']); for (let i = 0; i < 15; i++) { const x = r() * 14 | 0, y = r() * 14 | 0; p('#9b9b9b', x, y, 3, 2); p('#5a5a5a', x, y + 2, 3, 1); } }, 9));
  m.leaves = mat(tex(16, 16, (p, n) => n(['#3f7a2a', '#4d8c33', '#356b23', '#5a9a3d', '#2c5b1d']), 10));
  m.roof = mat(tex(16, 16, (p, n) => { n(['#6b4f2e', '#745733', '#614726']); for (let y = 3; y < 16; y += 4) p('#46331c', 0, y, 16, 1); }, 11));
  m.glass = new T.MeshLambertMaterial({ map: tex(16, 16, (p) => { p('#ffd98a', 0, 0, 16, 16); p('#6f5630', 0, 0, 16, 1); p('#6f5630', 0, 15, 16, 1); p('#6f5630', 0, 0, 1, 16); p('#6f5630', 15, 0, 1, 16); p('#6f5630', 7, 0, 2, 16); p('#6f5630', 0, 7, 16, 2); }), emissive: '#ff9a3c', emissiveIntensity: 0 });
  m.hay = mat(tex(16, 16, (p, n) => { n(['#c9a227', '#d8b23a', '#b48e1c', '#e0c04e']); p('#8f3a22', 0, 4, 16, 1); p('#8f3a22', 0, 11, 16, 1); }, 12));
  const face = (draw, seed) => mat(tex(16, 16, draw, seed));
  m.spruce = face((p, n) => { n(['#5d4128', '#65482d', '#573c24']); for (let y = 3; y < 16; y += 4) { p('#3b2815', 0, y, 16, 1); p('#45301b', (y * 5) % 16, y - 3, 1, 3); } }, 13);
  m.beam = face((p, n, r) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) p(['#33241a', '#3b2a1e', '#2b1e15'][(x * 5 + (r() > 0.85 ? 1 : 0)) % 3], x, y); }, 14);
  const spines = ['#a33b2e', '#2f6b9a', '#3f8a4a', '#c79a3a', '#6b4a8a', '#d8cdb0'];
  m.books = face((p, n, r) => { p('#5d4128', 0, 0, 16, 16); for (const y of [1, 9]) { p('#1f150d', 0, y, 16, 6); for (let x = 0; x < 16; x++) p(spines[r() * 6 | 0], x, y + (r() * 2 | 0), 1, 6); p('#5d4128', 0, y + 6, 16, 1); } }, 15);
  m.emerald = mat(tex(16, 16, (p, n) => { n(['#2bc866', '#35d672', '#22b85a']); p('#8ff5b4', 2, 2, 8, 1); p('#8ff5b4', 2, 2, 1, 8); p('#128a41', 4, 13, 10, 1); p('#128a41', 13, 4, 1, 10); p('#5be68f', 5, 5, 6, 6); }, 16), { emissive: '#0d5c2c', emissiveIntensity: 0.5 });
  const oak = (p, n) => n(['#8a5a3a', '#82543a', '#925f3e']);
  m.jukebox = [1, 1, 0, 1, 1, 1].map((side, i) => face((p, n) => { oak(p, n); p('#5a3824', 0, 0, 16, 1); p('#5a3824', 0, 15, 16, 1); if (side) for (let x = 2; x < 14; x += 3) p('#4b2e1e', x, 4, 2, 8); else { p('#3a2317', 2, 6, 12, 3); p('#141414', 4, 7, 8, 1); } }, 17 + i));
  m.note = face((p, n) => { oak(p, n); p('#4b2e1e', 0, 0, 16, 1); p('#4b2e1e', 0, 15, 16, 1); p('#4b2e1e', 0, 0, 1, 16); p('#4b2e1e', 15, 0, 1, 16); p('#2a1a10', 6, 4, 1, 7); p('#2a1a10', 10, 3, 1, 7); p('#2a1a10', 6, 3, 5, 2); p('#2a1a10', 4, 10, 3, 2); p('#2a1a10', 8, 9, 3, 2); }, 24);
  m.map = face(() => {}, 1);
  return m;
}

function world(scene, M) {
  const put = {}, taken = new Set(), add = (k, x, y, z) => { const id = `${x} ${y} ${z}`; if (!taken.has(id)) { taken.add(id); (put[k] ||= []).push([x, y, z]); } }, r = rng(42);
  const h = (x, z) => (z > -22 ? 0 : Math.round(Math.max(0, Math.sin(x * 0.19 + 1) * 1.3 + Math.cos(z * 0.4) * 0.5 + (-22 - z) * 0.12)));
  for (let x = -30; x <= 30; x++) for (let z = -34; z <= 5; z++) {
    const y = h(x, z), path = (Math.abs(x - Math.round(Math.sin(z * 0.35) * 1.5)) < 2 && z > -20) || (Math.abs(z + 5) < 1.5 && Math.abs(x) < 13);
    add(path && !y ? 'path' : 'grass', x, y - 1, z); if (y > 0) for (let d = 1; d <= 2; d++) add('grass', x, y - 1 - d, z);
  }
  const tree = (x, z) => {
    const y = h(x, z); for (let i = 0; i < 4; i++) add('log', x, y + i, z);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let c = 2; c <= 5; c++) { const w = c > 3 ? 1 : 2; if (Math.abs(a) <= w && Math.abs(b) <= w && (a || b || c > 3) && !(Math.abs(a) === w && Math.abs(b) === w && (c === 5 || r() > 0.6))) add('leaves', x + a, y + c, z + b); }
  };
    const house = (x, z, w, d) => {
    for (let a = 0; a < w; a++) for (let b = 0; b < d; b++) for (let y = 0; y < 4; y++) {
      const e = a === 0 || a === w - 1, f = b === 0 || b === d - 1; if (!e && !f) continue;
      const door = b === d - 1 && a === (w >> 1) && y > 0 && y < 3, win = y === 2 && ((f && (a === 1 || a === w - 2)) || (e && b === (d >> 1)));
      if (!door) add(e && f ? 'log' : y === 0 ? 'cobble' : win ? 'glass' : 'planks', x + a, y, z + b);
    }
    for (let i = 0; i <= (w + 1) >> 1; i++) for (let b = -1; b <= d; b++) { add('roof', x - 1 + i, 4 + i, z + b); add('roof', x + w - i, 4 + i, z + b); if (b === 0 || b === d - 1) for (let a = i; a < w - i; a++) add('planks', x + a, 4 + i, z + b); }
  };
  house(-12, -17, 7, 6); house(5, -16, 7, 5); house(15, -24, 7, 6); house(-23, -25, 7, 6);
  [[-8, -9], [15, -12], [-17, -11], [21, -10], [-15, -27], [9, -27], [-26, -15], [27, -18], [4, -33], [-7, -32], [-2, -34]].forEach((t) => tree(...t));
  [[4, 0, -8], [5, 0, -8], [4, 1, -8], [-6, 0, -7]].forEach((b) => add('hay', ...b));
  const geo = new T.BoxGeometry(1, 1, 1), o = new T.Object3D();
  for (const [k, l] of Object.entries(put)) {
    const im = new T.InstancedMesh(geo, M[k], l.length);
    l.forEach((b, i) => { o.position.set(b[0], b[1] + 0.5, b[2]); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    im.receiveShadow = k === 'grass' || k === 'path'; scene.add(im);
  }
  const white = new T.MeshBasicMaterial({ color: '#ffffff', fog: false }), clouds = Array.from({ length: 14 }, (_, i) => { const m = new T.Mesh(new T.BoxGeometry(5 + r() * 8, 0.8, 3 + r() * 4), white); m.position.set(i * 8 - 52, 13 + r() * 5, -42 - r() * 14); scene.add(m); return m; });
  return { clouds, white };
}

// A box with softened edges, so light runs along them.
function soft(w, h, d, r) {
  const g = new T.BoxGeometry(w, h, d, 4, 4, 4), p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, H = [w / 2, h / 2, d / 2], e = Math.min(r, ...H.map((v) => v * 0.9)), v = new T.Vector3();
  const at = (u, half) => { const k = Math.round(u * 2); return Math.abs(k) === 2 ? Math.sign(k) * half : Math.sign(k) * (half - e); };
  for (let i = 0; i < p.count; i++) {
    const side = i / 25 | 0, [a, b] = side < 2 ? [H[2], H[1]] : side < 4 ? [H[0], H[2]] : [H[0], H[1]], q = [p.getX(i) / H[0], p.getY(i) / H[1], p.getZ(i) / H[2]].map((u, k) => at(u, H[k])), inner = q.map((c, k) => Math.max(e - H[k], Math.min(H[k] - e, c)));
    uv.setXY(i, (at(uv.getX(i) * 2 - 1, a) + a) / a / 2, (at(uv.getY(i) * 2 - 1, b) + b) / b / 2);
    v.set(q[0] - inner[0], q[1] - inner[1], q[2] - inner[2]).normalize(); n.setXYZ(i, v.x, v.y, v.z); p.setXYZ(i, inner[0] + v.x * e, inner[1] + v.y * e, inner[2] + v.z * e);
  } return g;
}

// --- The places he can be ---------------------------------------------------
function places(scene, S) {
  const at = (name) => { const g = new T.Group(); g.name = name; scene.add(g); return g; }, room = at('room'), desk = at('desk'), stall = at('stall'), stand = at('stand'), music = at('music');
  const box = (to, w, h, d, m, x, y, z, r = 0.02) => { const b = new T.Mesh(r ? soft(w, h, d, r) : new T.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; to.add(b); return b; }, col = (c, o = {}) => new T.MeshLambertMaterial({ color: c, ...o });
  // a texture that keeps its pixel size on a long piece
  const long = (m, x, y) => { const t = m.map.clone(); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(x, y); return new T.MeshLambertMaterial({ map: t }); };
  // the newsroom: a wooden wall with one wide window onto the village
  const Z = -2.3, wall = long(S.spruce, 3, 4.5); for (const s of [-1, 1]) { box(room, 3, 4.5, 0.3, wall, s * 3.7, 2.25, Z, 0); box(room, 0.34, 4.5, 0.5, long(S.beam, 0.4, 4.5), s * 2.2, 2.25, Z + 0.05); }
  box(room, 4.4, 1.05, 0.3, long(S.spruce, 4.4, 1), 0, 0.525, Z, 0); box(room, 4.2, 0.12, 0.7, long(S.beam, 4, 0.2), 0, 1.1, Z + 0.15); box(room, 4.2, 0.9, 0.3, long(S.spruce, 4.4, 1), 0, 3.75, Z, 0); box(room, 10.4, 0.34, 0.5, long(S.beam, 10, 0.4), 0, 3.2, Z + 0.06);
  for (const x of [-1.1, 1.1]) box(room, 0.1, 2.1, 0.12, long(S.beam, 0.2, 2), x, 2.1, Z); box(room, 4.2, 0.08, 0.1, long(S.beam, 4, 0.2), 0, 2.55, Z);
  box(room, 11, 0.2, 7, long(S.spruce, 11, 7), 0, -0.09, 0.9, 0);
  for (const y of [0.5, 1.5, 2.5]) box(room, 1, 1, 0.6, S.books, -2.95, y, Z + 0.45, 0.03); for (const y of [0.5, 1.5]) box(room, 1, 1, 0.6, S.books, -3.97, y, Z + 0.45, 0.03);
  const chart = mat(tex(32, 20, (p, n, r) => { n(['#3f78b5', '#3a70aa', '#447fbd']); const land = (x, y, a, b) => { for (let i = x - a; i <= x + a; i++) for (let j = y - b; j <= y + b; j++) if (((i - x) / a) ** 2 + ((j - y) / b) ** 2 < 0.75 + r() * 0.4) p(['#6ea243', '#7bb04c', '#c8b06a'][r() * 2.4 | 0], i, j); }; land(8, 7, 6, 4); land(11, 15, 3, 3); land(23, 8, 7, 5); land(26, 16, 3, 2); }, 26));
  box(room, 1.74, 1.14, 0.08, S.beam, 3.3, 2.15, Z + 0.2); box(room, 1.6, 1, 0.04, chart, 3.3, 2.15, Z + 0.26, 0);
  const glow = col('#ffdf9a', { emissive: '#ffb64d', emissiveIntensity: 1.5 }), iron = col('#3a3f47'); for (const x of [-1.75, 1.75]) { box(room, 0.03, 0.5, 0.03, iron, x, 2.85, -1.5, 0); box(room, 0.24, 0.3, 0.24, glow, x, 2.48, -1.5); box(room, 0.3, 0.05, 0.3, iron, x, 2.65, -1.5); box(room, 0.3, 0.05, 0.3, iron, x, 2.31, -1.5); }
  // the desk; the stall uses it as its counter
  box(desk, 3.5, 0.1, 0.86, long(S.spruce, 3.5, 0.8), 0, 0.97, 1.02, 0.03); box(desk, 3.3, 0.92, 0.66, long(S.spruce, 3.3, 1), 0, 0.46, 1.02, 0.03); box(desk, 3.32, 0.07, 0.7, S.emerald, 0, 0.84, 1.02, 0.01);
  const mic = (to, x, y, z, turn) => { const g = new T.Group(); g.position.set(x, y, z); g.rotation.set(-0.35, turn, 0); to.add(g); box(g, 0.15, 0.2, 0.15, col('#2b2f36'), 0, 0.11, 0, 0.045); box(g, 0.165, 0.035, 0.165, col('#d9b64a'), 0, 0.02, 0, 0.01); box(g, 0.1, 0.1, 0.1, col('#4a505a'), 0, -0.05, 0, 0.03); return g; };
  const news = at('news'); box(news, 0.26, 0.04, 0.22, iron, 0.66, 1.04, 1.08); box(news, 0.035, 0.22, 0.035, iron, 0.66, 1.15, 1.08, 0.01); mic(news, 0.64, 1.28, 1.07, -0.5);
  const sheet = mat(tex(12, 16, (p) => { p('#f4efe2', 0, 0, 12, 16); p('#7a7468', 2, 2, 8, 2); for (let y = 6; y < 15; y += 2) p('#b6b0a2', 2, y, y % 4 ? 8 : 6, 1); })); [[-0.72, 0.2], [-0.66, 0.05]].forEach(([x, a], i) => { const m = box(news, 0.36, 0.014, 0.46, sheet, x, 1.03 + i * 0.016, 1.06, 0); m.rotation.y = a; });
  // the stall: striped cloth above, goods on the counter
  const red = col('#c8392f'), cream = col('#f6ead2'); for (let i = 0; i < 9; i++) { const c = box(stall, 0.42, 0.06, 1.3, i % 2 ? cream : red, (i - 4) * 0.42, 2.56, 0.85, 0.01); c.rotation.x = 0.22; box(stall, 0.42, 0.24, 0.05, i % 2 ? cream : red, (i - 4) * 0.42, 2.3, 1.5, 0.015); } for (const s of [-1, 1]) box(stall, 0.12, 2.6, 0.12, S.beam, s * 1.78, 1.3, 1.35);
  const bread = col('#c98a3d'), crust = col('#a5682a'); [[-1.05, 1.0, 0.3], [-0.78, 1.16, -0.2], [-0.92, 1.05, 0.1]].forEach(([x, z, a], i) => { const b = box(stall, 0.34, 0.13, 0.15, i % 2 ? crust : bread, x, 1.085 + (i === 2 ? 0.12 : 0), z, 0.05); b.rotation.y = a; });
  for (let i = 0; i < 7; i++) { const e = box(stall, 0.1, 0.13, 0.06, S.emerald, 0.72 + (i % 4) * 0.13, 1.08 + (i > 3 ? 0.1 : 0), 1.02 + ((i * 5) % 3) * 0.1, 0.03); e.rotation.set(0.4 * (i % 2), i * 1.3, 0.5); }
  stall.traverse((m) => { if (m.position.y > 2) m.castShadow = false; });
  // the reporter's microphone, and the music corner
  box(stand, 0.4, 0.04, 0.4, iron, 0.62, 0.02, 0.85); box(stand, 0.035, 1.28, 0.035, iron, 0.62, 0.66, 0.85, 0.01); mic(stand, 0.6, 1.42, 0.84, -0.5);
  for (const [m, x, y, z] of [[S.jukebox, -1.5, 0.5, -0.9], [S.note, 1.55, 0.5, -1], [S.note, 1.7, 1.5, -1.1], [S.emerald, -2.55, 0.5, -1.5], [S.note, -2.5, 1.5, -1.5], [S.jukebox, 2.6, 0.5, -1.6]]) box(music, 1, 1, 1, m, x, y, z, 0.03);
  return { studio: [room, desk, news], live: [stand], chat: [desk, stall], pack: [music], all: [room, desk, news, stall, stand, music] };
}

// --- Villager ---------------------------------------------------------------
// A cartoon newsreader kind of villager: big eyes, a bendy brow, teeth behind the nose, and a lot of attitude.
const SKIN = ['#eba672', '#e8a26f', '#eeaa76', '#e9a471'], JAW = ['#cd8451', '#ca814f', '#d08754'], NOSE = '#cb7b48';
const ROBE = '#8a675e', LOWER = '#5a3b2b', DARK = '#3b251a';
const flat = (c) => new T.MeshLambertMaterial({ color: c });
function villager() {
  const root = new T.Group(), body = new T.Group(), head = new T.Group(), nose = new T.Group(), arms = new T.Group(); root.add(body); body.add(head);
  const box = (w, h, d, m, x, y, z, to, grow = 0) => { const b = new T.Mesh(d < 0.2 ? new T.BoxGeometry(w * P, h * P, d * P) : soft((w + grow) * P, (h + grow) * P, (d + grow) * P, 0.32 * P), m); b.position.set(x * P, y * P, z * P); b.castShadow = b.receiveShadow = true; to.add(b); return b; };
  const plain = (m) => { m.castShadow = false; return m; };  
  // head: clear skin above, darker jaw from under the eyes down
  const face = (seed) => mat(tex(8, 10, (p, n) => { n(SKIN); n(JAW, 0, 7, 8, 3); if (seed === 24) p('#da9562', 2, 1); }, seed)), side = face(23), front = face(24), top = mat(tex(8, 8, (p, n) => n(SKIN), 25));
  head.position.y = 24.3 * P; box(8, 10, 8, [side, side, top, top, front, side], 0, 5, 0, head);
  nose.position.set(0, 3.3 * P, 4 * P); head.add(nose);
  const bridge = flat(NOSE), tip = flat('#b56a38'); box(2.1, 3.5, 2, [bridge, bridge, bridge, tip, bridge, bridge], 0, -1.75, 1, nose); box(2.1, 0.7, 2, tip, 0, -3.8, 1, nose);
  // eyes: flat on the face, pupils resting low and close to the nose, lids that are simply more face
  const white = new T.MeshLambertMaterial({ color: '#ffffff', emissive: '#eef4ff', emissiveIntensity: 0.38 }), green = new T.MeshLambertMaterial({ color: '#17a22c', emissive: '#17a22c', emissiveIntensity: 0.3 }), lidM = flat(SKIN[0]), lowM = flat(JAW[0]);
  const eyes = [-1, 1].map((s) => { const g = new T.Group(); g.position.set(s * 2.05 * P, 4.05 * P, 4 * P); head.add(g); const part = (w, h, m, z) => plain(box(w, h, 0.02, m, 0, 0, z, g)); return { g, s, w: part(2, 1.8, white, 0.02), pupil: part(1, 1, green, 0.05), lid: part(2.04, 1, lidM, 0.09), low: part(2.04, 1, lowM, 0.09) }; });
  // the brow is one bar that bends
  const brow = new T.Mesh(new T.BoxGeometry(6.4 * P, 0.95 * P, 0.55 * P, 14, 1, 1), flat('#3a261c')); brow.position.set(0, 5.9 * P, 4.2 * P); brow.castShadow = true; head.add(brow); const flatBrow = brow.geometry.attributes.position.array.slice();
  function bend(arch, tilt) { const q = brow.geometry.attributes.position; for (let i = 0; i < q.count; i++) { const x = flatBrow[i * 3] / P, u = x / 3.2; q.setY(i, flatBrow[i * 3 + 1] + (arch * (0.55 - u * u) + tilt * u) * P); } q.needsUpdate = true; brow.geometry.computeVertexNormals(); }
  // mouth, wider than the nose, with teeth
  const mouth = new T.Group(); mouth.position.set(0, 2.55 * P, 4.03 * P); head.add(mouth); const teeth = flat('#fff6e6');
  const hole = plain(box(4.3, 1, 0.1, flat('#1c0907'), 0, -0.5, 0, mouth)), up = plain(box(4, 0.4, 0.12, teeth, 0, -0.2, 0.05, mouth)), down = plain(box(3.6, 0.32, 0.12, teeth, 0, -0.8, 0.05, mouth)), tongue = plain(box(2.9, 0.4, 0.1, flat('#a63a34'), 0, -0.6, 0.03, mouth));
  function talk(open) { const h = 0.12 + open * 1.95; mouth.visible = open > 0.04; hole.scale.y = h; hole.position.y = -h / 2 * P; up.scale.y = Math.min(1, h); up.position.y = -0.2 * Math.min(1, h) * P; down.visible = h > 1; down.position.y = (-h + 0.16) * P; tongue.visible = h > 0.9; tongue.position.y = (-h + 0.45) * P; mouth.scale.x = 1.04 - open * 0.16; }
  const lick = new T.Group(); box(1.5, 2, 0.7, flat('#e2606c'), 1.7, 0.9, 4.3, lick); lick.visible = false; head.add(lick);
  // robe: mauve shoulders and folded arms over a long brown gown, with a brown opening at the neck
  const shade = (c, f) => '#' + new T.Color(c).multiplyScalar(f).getHexString(), cols = (c) => [c, shade(c, 0.95), shade(c, 1.05)];
  const chest = mat(tex(8, 20, (p, n) => { n(cols(ROBE), 0, 0, 8, 8); n(cols(LOWER), 0, 8, 8, 12); n([DARK, shade(DARK, 1.2)], 2, 0, 4, 2); p(DARK, 3, 2, 2, 2); p(shade(LOWER, 0.72), 3, 8, 2, 12); p(shade(LOWER, 0.6), 0, 18, 8, 2); }, 31));
  const flank = mat(tex(6, 20, (p, n) => { n(cols(ROBE), 0, 0, 6, 8); n(cols(LOWER), 0, 8, 6, 12); p(shade(LOWER, 0.6), 0, 18, 6, 2); }, 32));
  const sleeve = mat(tex(8, 8, (p, n) => n(cols(ROBE)), 33)), cuff = mat(tex(8, 4, (p, n) => n(cols(shade(ROBE, 0.95))), 36)), leg = mat(tex(4, 6, (p, n) => { n(['#4a3b33', '#43352e']); p('#2a211d', 0, 4, 4, 2); }, 34)), neck = mat(tex(9, 2, (p, n) => n([DARK, shade(DARK, 1.18)]), 37));
  box(8, 19.6, 6, [flank, flank, chest, chest, chest, chest], 0, 13.7, 0, body, 0.4); box(4, 6, 4, leg, -2, 3, 0, body); box(4, 6, 4, leg, 2, 3, 0, body); box(6.6, 1.2, 6.9, neck, 0, 23.75, 0, body);
  arms.position.set(0, 19.5 * P, 0.5 * P); arms.rotation.x = -0.75; body.add(arms);
  box(4, 8, 4, sleeve, -6, -3, 2, arms); box(4, 8, 4, sleeve, 6, -3, 2, arms); box(8, 3.6, 3.6, cuff, 0, -5.2, 2, arms);
  // shut: 0 wide open .. 1 closed; squeeze: lower lids
  function gaze(x, y, shut, squeeze, goof = 0) {
    for (const e of eyes) {
      const top = 0.9 - Math.max(shut, e.s < 0 ? goof * 0.45 : 0) * 1.8, low = -0.9 + squeeze * 0.5; // what is left open
      e.pupil.position.x = Math.max(-0.5, Math.min(0.5, -e.s * 0.5 + x * 0.6)) * P; const py = Math.max(-0.4, Math.min(0.4, -0.2 + y * 0.45)); e.pupil.position.y = py * P;
      const h = 0.9 - top; e.lid.visible = h > 0.04; e.lid.scale.y = h + 0.02; e.lid.position.y = (0.91 - h / 2) * P;
      const l = low + 0.9; e.low.visible = l > 0.04; e.low.scale.y = l; e.low.position.y = (-0.9 + l / 2) * P;
    }
  }
  return { root, head, body, nose, arms, brow, bend, talk, gaze, lick };
}
// What he can do with himself: head pitch, turn, tilt; body lean; brow height, arch, slant; eyelids, squeeze; shoulders
const POSES = [
  [0.02, 0, 0, 0, 0.1, 1.0, 0, 0.08, 0, 0], [0.12, 0.3, 0.2, 0.07, 0.8, 1.3, 0.35, 0, 0, 0.5], [0.06, -0.32, -0.22, -0.08, 0.7, 1.2, -0.4, 0, 0, 0.3], [-0.16, 0.08, 0.05, 0.02, 1.2, 1.6, 0, 0, 0, 1],
  [0.2, -0.12, 0.14, 0.05, -0.35, 0.1, 0.1, 0.4, 0.5, 0.1], [0.1, 0.22, -0.17, -0.05, -0.2, 0.3, 0.7, 0.28, 0.3, 0.2], [-0.05, -0.2, 0.24, 0.1, 0.9, 1.4, -0.2, 0.05, 0, 0.7],
];
const REST_POSES = [[0.04, 0, 0, 0, 0, 0.9, 0, 0.12, 0, 0], [0.05, 0.12, 0.09, 0.02, 0.05, 0.8, 0.15, 0.3, 0, 0], [0.02, -0.14, -0.07, -0.02, 0.35, 1.1, -0.2, 0.08, 0, 0.1]];

export function startScene(canvas, sense) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(34, 1, 0.5, 130), M = blocks(), sky = world(scene, M), spots = places(scene, blocks()), v = villager(); scene.add(v.root);
  v.root.position.z = 0;
  // day and evening: two skies on top of each other, and the village takes their light
  const veil = (...stops) => { const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d'), l = g.createLinearGradient(0, 0, 0, 256); stops.forEach(([at, col]) => l.addColorStop(at, col)); g.fillStyle = l; g.fillRect(0, 0, 4, 256); const x = new T.CanvasTexture(c); x.colorSpace = T.SRGBColorSpace; return x; };
  const back = (map, z, o = {}) => { const m = new T.Mesh(new T.PlaneGeometry(240, 70), new T.MeshBasicMaterial({ map, fog: false, depthWrite: false, ...o })); m.position.set(0, 22, z); m.renderOrder = -2; scene.add(m); return m; };
  back(veil([0, '#3f8fe8'], [0.45, '#7dbbfa'], [0.72, '#cfe8ff'], [1, '#e6f3ff']), -84); const late = back(veil([0, '#1b2350'], [0.4, '#41407f'], [0.6, '#a8618f'], [0.7, '#f09a78'], [1, '#f7b98a']), -83, { transparent: true, opacity: 0 }); late.renderOrder = -1;
  const FOG = [new T.Color('#cfe4fb'), new T.Color('#b0708f')], SUN = [new T.Color('#fff3d9'), new T.Color('#ffe2bd')], LAND = [new T.Color('#ffffff'), new T.Color('#9c94bd')], CLOUD = [new T.Color('#ffffff'), new T.Color('#e79a9a')];
  scene.fog = new T.Fog(FOG[0].clone(), 20, 62);
  const hemi = new T.HemisphereLight('#e4efff', '#9a8468', 2), sun = new T.DirectionalLight(SUN[0].clone(), 2.6); sun.position.set(-4, 7.5, 7); sun.target.position.set(0, 1, 0); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -4.5, right: 4.5, top: 4, bottom: -4, near: 1, far: 20 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.015; scene.add(hemi, sun, sun.target);
  // emerald sparks
  const sparkM = new T.MeshBasicMaterial({ color: '#4dff8a' }), sparks = Array.from({ length: 28 }, () => { const m = new T.Mesh(new T.BoxGeometry(0.05, 0.05, 0.05), sparkM); m.visible = false; scene.add(m); return { m, life: 0, v: new T.Vector3() }; });
  let far = 3.8, farTo = 3.8, silly = 0, goof = 0, mood = 1, moodTo = 1, W = 0, H = 0, lv = 0, mo = 0, pt = 0, look = [0, 0], cur = [0, 0], last = performance.now(), hop = 0, goal = REST_POSES[0], at = -1, since = 0, low = true, dart = 0, spot = [0, 0], eye = [0, 0], blink = 2; const pose = [...goal], vel = goal.map(() => 0), clamp = (x) => Math.max(0, Math.min(1, x)), calm = matchMedia('(prefers-reduced-motion: reduce)');
  addEventListener('pointermove', (e) => { const r = canvas.getBoundingClientRect(), cx = r.left + r.width / 2; look = [(e.clientX - cx) / innerWidth, (e.clientY - r.top - r.height * 0.4) / innerHeight]; });
  const tmp = new T.Color(), land = Object.entries(M).filter(([k]) => k !== 'glass').flatMap(([, m]) => m);
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000), t = now / 1000, s = sense(), quiet = calm.matches; last = now;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w !== W || h !== H) { W = w; H = h; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    const wide = Math.min(1, w / h); cam.position.set(0.3 + (quiet ? 0 : Math.sin(t * 0.15) * 0.16), 1.72, (far += (farTo - far) * Math.min(1, dt * 4)) + (1 - wide) * 1.3); cam.lookAt(0, 1.5 - (1 - wide) * 0.1, 0);
    mood += (moodTo - mood) * Math.min(1, dt * 3); late.material.opacity = mood;
    scene.fog.color.copy(tmp.copy(FOG[0]).lerp(FOG[1], mood)); sun.color.copy(tmp.copy(SUN[0]).lerp(SUN[1], mood)); sky.white.color.copy(tmp.copy(CLOUD[0]).lerp(CLOUD[1], mood)); tmp.copy(LAND[0]).lerp(LAND[1], mood); for (const m of land) m.color.copy(tmp);
    sun.intensity = 2.6 - mood * 0.15; hemi.intensity = 2 - mood * 0.55; M.glass.emissiveIntensity = mood * 1.6;
    if (!quiet) for (const c of sky.clouds) { c.position.x += dt * 0.35; if (c.position.x > 62) c.position.x = -62; }
    lv += (s.level - lv) * Math.min(1, dt * 22); mo += (s.level * (0.35 + 0.65 * s.mouth) - mo) * Math.min(1, dt * 24); pt += (s.pitch - pt) * Math.min(1, dt * 14);
    cur[0] += (look[0] - cur[0]) * Math.min(1, dt * 5); cur[1] += (look[1] - cur[1]) * Math.min(1, dt * 5);
    // act: a new pose on every fresh phrase, reached with a springy overshoot
    since += dt; if (lv > 0.3 && low && since > 0.38) { let n; do n = Math.random() * POSES.length | 0; while (n === at); at = n; goal = POSES[n]; since = 0; low = false; } if (lv < 0.2) low = true;
    if (lv < 0.08 && since > 1.1) { if (since > 3.6 || POSES.includes(goal)) { goal = REST_POSES[Math.random() * REST_POSES.length | 0]; since = 1.2; } }
    const soft = POSES.includes(goal) ? 210 : 45, k = quiet ? 0.3 : 1; for (let left = dt; left > 0; left -= 0.016) { const d = Math.min(left, 0.016); for (let i = 0; i < 10; i++) { vel[i] += ((goal[i] - pose[i]) * soft - vel[i] * Math.sqrt(soft) * 1.25) * d; pose[i] += vel[i] * d; } }
    const busy = s.busy ? Math.sin(t * 9) * 0.18 : 0, nod = lv * 0.1 * k, breathe = quiet ? 0 : Math.sin(t * 1.7);
    v.head.rotation.set(cur[1] * 0.35 + pose[0] * k + nod - pt * lv * 0.22 * k, cur[0] * 0.75 + pose[1] * k + busy, pose[2] * k);
    hop += (lv * 0.5 * k - hop) * Math.min(1, dt * 18); v.head.position.y = (24.3 + hop + pose[9] * 0.25) * P;
    v.body.rotation.set(pose[0] * 0.25 * k, pose[1] * 0.35 * k + cur[0] * 0.15, pose[3] * k); v.root.scale.set(1, 1 + breathe * 0.004, 1);
    v.nose.rotation.x = -lv * 0.16 * k - vel[0] * 0.02 * k; v.nose.rotation.z = -vel[2] * 0.035 * k + (quiet ? 0 : Math.sin(t * 13) * lv * 0.05);
    v.talk(Math.min(1, mo * 1.25)); v.brow.position.y = (5.55 + Math.max(-0.35, pose[4]) * 0.7 + pt * lv * 0.7) * P; goof += (silly - goof) * Math.min(1, dt * 8); v.bend(Math.max(0, pose[5]) * 0.62 + lv * 0.25, pose[6] + goof * 0.75); v.lick.visible = goof > 0.5 && mo < 0.12;
    // eyes dart to a new spot now and then, and stay with the pointer in between
    if (t > dart) { dart = t + 0.7 + Math.random() * 2.4; spot = Math.random() < 0.6 ? [0, 0] : [Math.random() * 1.6 - 0.8, Math.random() * 0.8 - 0.4]; }
    eye[0] += (spot[0] * k - pose[1] * 0.5 + cur[0] * 0.8 - eye[0]) * Math.min(1, dt * 26); eye[1] += (spot[1] * k - cur[1] * 0.6 - eye[1]) * Math.min(1, dt * 26);
    if (t > blink + 0.13) blink = t + 1.6 + Math.random() * 3.4; const shut = t > blink ? 1 : clamp(pose[7]);
    v.gaze(Math.max(-1, Math.min(1, eye[0])), Math.max(-1, Math.min(1, eye[1])), shut, clamp(pose[8]), goof);
    v.arms.rotation.x = -0.75 - pose[9] * 0.1 * k + lv * 0.05 * k; v.arms.position.y = (19.5 + pose[9] * 0.6 * k + breathe * 0.08) * P;
    for (const q of sparks) if (q.life > 0) { q.life -= dt; q.m.position.addScaledVector(q.v, dt); q.v.y -= dt * 0.8; q.m.scale.setScalar(Math.max(0.01, q.life)); q.m.visible = q.life > 0; }
    renderer.render(scene, cam);
  }
  renderer.setAnimationLoop(frame);
  return {
    place(to) { for (const g of spots.all) g.visible = (spots[to] ?? spots.studio).includes(g); moodTo = to in spots && to !== 'studio' ? 0 : 1; farTo = { live: 3.9, chat: 4.2, pack: 4.1 }[to] ?? 3.8; },
    who(to) { silly = to === 'goofy' ? 1 : 0; },
    cheer() { if (!calm.matches) for (const q of sparks) { const a = Math.random() * 6.28; q.life = 0.8 + Math.random(); q.m.position.set(Math.cos(a) * 0.5, 1 + Math.random() * 0.8, 0.4 + Math.sin(a) * 0.5); q.v.set(Math.cos(a) * 0.35, 0.7 + Math.random() * 0.6, Math.sin(a) * 0.35); } },
  };
}
