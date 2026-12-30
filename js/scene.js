// A small voxel village with a villager who looks at you and talks. All art is drawn here in code.
import * as T from '../vendor/three.min.js';

const P = 1 / 16; // one texture pixel, in blocks
const rng = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;

function tex(w, h, draw, seed = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), r = rng(seed);
  const px = (col, x, y, a = 1, b = 1) => { g.fillStyle = col; g.fillRect(x, y, a, b); };
  const noise = (cols, x = 0, y = 0, a = w, b = h) => { for (let i = x; i < x + a; i++) for (let j = y; j < y + b; j++) px(cols[r() * cols.length | 0], i, j); };
  draw(px, noise, r); const t = new T.CanvasTexture(c); t.magFilter = T.NearestFilter; t.minFilter = T.NearestFilter; t.generateMipmaps = false; t.colorSpace = T.SRGBColorSpace; return t;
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
  m.cloud = new T.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, fog: false });
  return m;
}

function world(scene, M) {
  const put = {}; const add = (k, x, y, z) => (put[k] ||= []).push([x, y, z]); const r = rng(42);
  const h = (x, z) => (z > -9 ? 0 : Math.round(Math.max(0, (Math.sin(x * 0.21) + Math.cos(z * 0.3 + x * 0.1)) * 1.6 + (-9 - z) * 0.22)));
  for (let x = -30; x <= 30; x++) for (let z = -34; z <= 5; z++) {
    const y = h(x, z), path = (Math.abs(x - Math.round(Math.sin(z * 0.35) * 1.5)) < 2 && z > -20) || (Math.abs(z + 5) < 1.5 && Math.abs(x) < 13);
    add(path && !y ? 'path' : 'grass', x, y - 1, z); if (y > 0) for (let d = 1; d <= 2; d++) add('grass', x, y - 1 - d, z);
  }
  const tree = (x, z) => {
    const y = h(x, z); for (let i = 0; i < 4; i++) add('log', x, y + i, z);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let c = 2; c <= 5; c++) { const w = c > 3 ? 1 : 2; if (Math.abs(a) <= w && Math.abs(b) <= w && (a || b || c > 3) && !(Math.abs(a) === w && Math.abs(b) === w && (c === 5 || r() > 0.6))) add('leaves', x + a, y + c, z + b); }
  };
  [[-7, -3], [9, -13], [-15, -11], [16, -7], [-3, -17], [4, -21], [-21, -5], [22, -16], [-11, -21], [13, -24]].forEach((t) => tree(...t));
  const house = (x, z, w, d) => {
    for (let a = 0; a < w; a++) for (let b = 0; b < d; b++) for (let y = 0; y < 4; y++) {
      const e = a === 0 || a === w - 1, f = b === 0 || b === d - 1; if (!e && !f) continue;
      const door = b === d - 1 && a === (w >> 1) && y > 0 && y < 3, win = y === 2 && ((f && (a === 1 || a === w - 2)) || (e && b === (d >> 1)));
      if (!door) add(e && f ? 'log' : y === 0 ? 'cobble' : win ? 'glass' : 'planks', x + a, y, z + b);
    }
    for (let i = 0; i <= (w + 1) >> 1; i++) for (let b = -1; b <= d; b++) { add('roof', x - 1 + i, 4 + i, z + b); add('roof', x + w - i, 4 + i, z + b); if (b === 0 || b === d - 1) for (let a = i; a < w - i; a++) add('planks', x + a, 4 + i, z + b); }
  };
  house(-13, -13, 7, 6); house(4, -12, 5, 5); house(11, -20, 7, 6);
  [[3, 0, -4], [4, 0, -4], [3, 1, -4], [-4, 0, -5]].forEach((b) => add('hay', ...b));
  const geo = new T.BoxGeometry(1, 1, 1), o = new T.Object3D();
  for (const [k, l] of Object.entries(put)) {
    const im = new T.InstancedMesh(geo, M[k], l.length);
    l.forEach((b, i) => { o.position.set(b[0], b[1] + 0.5, b[2]); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    im.receiveShadow = true; im.castShadow = k !== 'grass' && k !== 'path'; scene.add(im);
  }
  const clouds = new T.Group(); for (let i = 0; i < 16; i++) { const m = new T.Mesh(new T.BoxGeometry(5 + r() * 9, 0.9, 3 + r() * 5), M.cloud); m.position.set(r() * 100 - 50, 17 + r() * 3, -24 - r() * 34); clouds.add(m); } scene.add(clouds);
  return clouds;
}

// --- Villager ---------------------------------------------------------------
const SKIN = ['#bd8b72', '#b98870', '#c08f76', '#b5836b'];
export const JOBS = {
  plain: { robe: '#5b4334', trim: '#3f2d22', sash: '#77543c' },
  librarian: { robe: '#e8e2d2', trim: '#8a2f26', sash: '#8a2f26', hat: 'book', specs: true },
  smith: { robe: '#4b4038', trim: '#1d1b1b', sash: '#262424', patch: true },
  farmer: { robe: '#8a6a3c', trim: '#5c4526', sash: '#c9a24c', hat: 'straw' },
  nitwit: { robe: '#3f7f3a', trim: '#2a5a27', sash: '#2f6a2b' },
  baby: { robe: '#6b4d3b', trim: '#4a3428', sash: '#8a6146', baby: true },
};
function faceDraw(p, n, job) { // 8 x 10 front of the head
  n(SKIN, 0, 0, 8, 10);
  p('#3b261c', 1, 4, 6, 1); p('#ffffff', 1, 5); p('#ffffff', 6, 5); p('#0f7a2c', 2, 5); p('#0f7a2c', 5, 5);
  p('#a4715b', 1, 6, 2, 1); p('#a4715b', 5, 6, 2, 1); p('#8c5344', 2, 8, 4, 1);
  if (job.patch) { p('#1a1a1a', 5, 5, 2, 1); p('#1a1a1a', 0, 3, 8, 1); }
}
function villager() {
  const root = new T.Group(), body = new T.Group(), head = new T.Group(), nose = new T.Group(), arms = new T.Group(); root.add(body, head);
  const box = (w, h, d, m, x, y, z, to, grow = 0) => { const b = new T.Mesh(new T.BoxGeometry((w + grow) * P, (h + grow) * P, (d + grow) * P), m); b.position.set(x * P, y * P, z * P); b.castShadow = b.receiveShadow = true; to.add(b); return b; };
  let hats = new T.Group(), skins = [];
  const skin = mat(tex(8, 10, (p, n) => n(SKIN), 21));
  head.position.y = 24 * P;
  const headMesh = box(8, 10, 8, [skin, skin, skin, skin, skin, skin], 0, 5, 0, head);
  nose.position.set(0, 3 * P, 4 * P); head.add(nose, hats);
  box(2, 4, 2, mat(tex(2, 4, (p) => { p('#b07c64', 0, 0, 2, 4); p('#a06c56', 1, 0, 1, 4); p('#8c5a47', 0, 3, 2, 1); })), 0, -2, 1, nose);
  const mouth = box(4, 1, 0.3, new T.MeshLambertMaterial({ color: '#3a120f' }), 0, 1.2, 4.02, head); mouth.castShadow = false;
  const lids = [-2, 2].map((x) => { const l = box(2, 1, 0.3, skin, x, 4.5, 4.02, head); l.castShadow = false; return l; });
  const brow = box(6, 1, 0.5, new T.MeshLambertMaterial({ color: '#33211a' }), 0, 5.6, 4.1, head);
  arms.position.set(0, 19.5 * P, 0.5 * P); arms.rotation.x = -0.75; body.add(arms);
  const cloth = { value: null };
  function dress(name) {
    const j = JOBS[name] || JOBS.plain; for (const m of skins) { body.remove(m); arms.remove(m); m.geometry.dispose(); } skins = []; hats.clear();
    const shade = (c, f) => '#' + new T.Color(c).multiplyScalar(f).getHexString();
    const cols = (c) => [c, c, shade(c, 0.92), shade(c, 1.07)];
    const front = mat(tex(8, 20, (p, n) => { n(cols(j.robe)); p(j.trim, 3, 0, 2, 20); p(shade(j.trim, 1.35), 3, 0, 1, 20); p(j.sash, 0, 11, 8, 2); p(j.trim, 0, 18, 8, 2); if (j.patch) p('#141313', 1, 3, 6, 15); }, 31));
    const side = mat(tex(6, 20, (p, n) => { n(cols(j.robe)); p(j.sash, 0, 11, 6, 2); p(j.trim, 0, 18, 6, 2); }, 32));
    const sleeve = mat(tex(8, 8, (p, n) => n(cols(shade(j.robe, 1.18))), 33)), cuff = mat(tex(8, 4, (p, n) => { n(cols(shade(j.trim, 0.9))); p('#b98870', 3, 0, 2, 4); }, 36)), leg = mat(tex(4, 6, (p, n) => { n(['#4a3b33', '#43352e']); p('#2a211d', 0, 4, 4, 2); }, 34));
    skins.push(box(8, 20, 6, [side, side, front, front, front, front], 0, 14, 0, body, 0.5), box(4, 6, 4, leg, -2, 3, 0, body), box(4, 6, 4, leg, 2, 3, 0, body));
    skins.push(box(4, 8, 4, sleeve, -6, -3, 2, arms), box(4, 8, 4, sleeve, 6, -3, 2, arms), box(8, 3.6, 3.6, cuff, 0, -5.2, 2, arms));
    const f = mat(tex(8, 10, (p, n) => faceDraw(p, n, j), 22)); headMesh.material = [skin, skin, skin, skin, f, skin];
    if (j.hat === 'straw') { const s = mat(tex(16, 16, (p, n) => n(['#d8b75a', '#c9a548', '#e3c76f', '#b8933a']), 35)); box(17, 1, 17, s, 0, 8, 0, hats); box(9, 3, 9, s, 0, 9.5, 0, hats); }
    if (j.hat === 'book') { const s = new T.MeshLambertMaterial({ color: '#9b3127' }), w = new T.MeshLambertMaterial({ color: '#efe6cc' }); box(11, 0.8, 9, s, 0, 12.2, 0, hats); box(10, 1.4, 8, w, 0, 11.1, 0, hats); box(11, 0.8, 9, s, 0, 10.3, 0, hats); }
    if (j.specs) { const g = new T.MeshLambertMaterial({ color: '#d8a93a' }); for (const x of [-2, 2]) { box(3, 0.4, 0.4, g, x, 3.6, 4.4, hats); box(3, 0.4, 0.4, g, x, 5.4, 4.4, hats); box(0.4, 2, 0.4, g, x - 1.4, 4.5, 4.4, hats); box(0.4, 2, 0.4, g, x + 1.4, 4.5, 4.4, hats); } }
    lids[1].visible = !j.patch; cloth.value = j; body.scale.setScalar(j.baby ? 0.5 : 1); head.scale.setScalar(j.baby ? 0.8 : 1); head.userData.y = (j.baby ? 12 : 24) * P;
  }
  dress('plain');
  return { root, head, body, nose, arms, mouth, lids, brow, dress, get job() { return cloth.value; } };
}

export function startScene(canvas, sense) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(38, 1, 0.1, 120), M = blocks(), clouds = world(scene, M), v = villager(); scene.add(v.root);
  v.root.position.z = 0.4;
  const SKY = [new T.Color('#7fb2ff'), new T.Color('#f08a5d')], FOG = [new T.Color('#bcd6ff'), new T.Color('#f7b27a')], SUN = [new T.Color('#fff3d6'), new T.Color('#ff9a57')];
  scene.background = SKY[0].clone(); scene.fog = new T.Fog(FOG[0].clone(), 14, 46);
  const hemi = new T.HemisphereLight('#dcebff', '#7a6a4a', 1.9), sun = new T.DirectionalLight(SUN[0].clone(), 2.6); sun.position.set(6, 10, 8); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 14, bottom: -14, far: 50 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; scene.add(hemi, sun);
  const disc = new T.Mesh(new T.PlaneGeometry(5, 5), new T.MeshBasicMaterial({ color: '#fff6c8', fog: false })); scene.add(disc);
  // emerald sparks
  const sparkM = new T.MeshBasicMaterial({ color: '#4dff8a' }), sparks = Array.from({ length: 28 }, () => { const m = new T.Mesh(new T.BoxGeometry(0.05, 0.05, 0.05), sparkM); m.visible = false; scene.add(m); return { m, life: 0, v: new T.Vector3() }; });
  let mood = 0, moodTo = 0, pad = 0, W = 0, H = 0, lv = 0, mo = 0, pt = 0, look = [0, 0], cur = [0, 0], last = performance.now(), hop = 0; const calm = matchMedia('(prefers-reduced-motion: reduce)');
  addEventListener('pointermove', (e) => { const r = canvas.getBoundingClientRect(), cx = r.left + (r.width - pad) / 2; look = [(e.clientX - cx) / innerWidth, (e.clientY - r.top - r.height * 0.4) / innerHeight]; });
  const tmp = new T.Color();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000), t = now / 1000, s = sense(), quiet = calm.matches; last = now;
    const w = canvas.clientWidth, h = canvas.clientHeight; const p = innerWidth > 900 ? Math.min(500, w * 0.42) : 0;
    if (w !== W || h !== H || p !== pad) { W = w; H = h; pad = p; renderer.setSize(w, h, false); cam.aspect = w / h; if (p) cam.setViewOffset(w, h, p / 2, 0, w, h); else cam.clearViewOffset(); cam.updateProjectionMatrix(); }
    const baby = v.job.baby, wide = Math.min(1, (w - pad) / h);
    cam.position.set(quiet ? 0.5 : 0.5 + Math.sin(t * 0.15) * 0.25, baby ? 1.05 : 1.75, (baby ? 2.6 : 4) + (1 - wide) * 1.2); cam.lookAt(0, baby ? 0.78 : 1.42, 0);
    mood += (moodTo - mood) * Math.min(1, dt * 2.2);
    scene.background.copy(tmp.copy(SKY[0]).lerp(SKY[1], mood)); scene.fog.color.copy(tmp.copy(FOG[0]).lerp(FOG[1], mood)); sun.color.copy(tmp.copy(SUN[0]).lerp(SUN[1], mood)); M.cloud.color.copy(tmp.set('#ffffff').lerp(FOG[1], mood * 0.8));
    sun.intensity = 2.6 - mood * 0.5; hemi.intensity = 1.9 - mood * 0.75; M.glass.emissiveIntensity = mood * 1.2; disc.position.set(-9 - mood * 3, 14 - mood * 7.5, -48); disc.material.color.set(mood > 0.5 ? '#ffd089' : '#fff6c8');
    if (!quiet) { clouds.position.x = ((t * 0.35) % 60) - 30 + 15; }
    lv += (s.level - lv) * Math.min(1, dt * 22); mo += (s.level * (0.35 + 0.65 * s.mouth) - mo) * Math.min(1, dt * 24); pt += (s.pitch - pt) * Math.min(1, dt * 14);
    cur[0] += (look[0] - cur[0]) * Math.min(1, dt * 5); cur[1] += (look[1] - cur[1]) * Math.min(1, dt * 5);
    const busy = s.busy ? Math.sin(t * 9) * 0.18 : 0, k = quiet ? 0.3 : 1;
    v.head.rotation.set(cur[1] * 0.5 - pt * lv * 0.28 * k, cur[0] * 1.1 + busy, (quiet ? 0 : Math.sin(t * 0.8) * 0.025) + lv * Math.sin(t * 5) * 0.05 * k);
    hop += (lv * 0.035 * k - hop) * Math.min(1, dt * 18); v.head.position.y = v.head.userData.y + hop; v.root.scale.set(1, 1 + (quiet ? 0 : Math.sin(t * 1.7) * 0.004), 1);
    v.nose.rotation.x = -lv * 0.28 * k + (quiet ? 0 : Math.sin(t * 21) * lv * 0.1); v.nose.rotation.z = quiet ? 0 : Math.sin(t * 13) * lv * 0.12;
    v.mouth.visible = mo > 0.06; v.mouth.scale.set(1 - mo * 0.25, 0.4 + mo * 2.4, 1); v.mouth.position.y = (1.4 - mo * 0.9) * P; v.brow.position.y = (5.55 + pt * lv * 1.1) * P;
    const bl = (t % 4.6) < 0.13; for (const l of v.lids) l.position.z = (bl ? 4.02 : 3.7) * P;
    v.arms.rotation.x = -0.75 + lv * 0.06 * k;
    for (const q of sparks) if (q.life > 0) { q.life -= dt; q.m.position.addScaledVector(q.v, dt); q.v.y -= dt * 0.8; q.m.scale.setScalar(Math.max(0.01, q.life)); q.m.visible = q.life > 0; }
    renderer.render(scene, cam);
  }
  renderer.setAnimationLoop(frame);
  return {
    dress: v.dress, dusk(on) { moodTo = on ? 1 : 0; },
    cheer() { if (!calm.matches) for (const q of sparks) { const a = Math.random() * 6.28; q.life = 0.8 + Math.random(); q.m.position.set(Math.cos(a) * 0.5, 1 + Math.random() * 0.8, 0.4 + Math.sin(a) * 0.5); q.v.set(Math.cos(a) * 0.35, 0.7 + Math.random() * 0.6, Math.sin(a) * 0.35); } },
  };
}
