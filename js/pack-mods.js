// What the pack adds when EMF, ETF and ESF (three free mods) are installed. Without them the game ignores all of this.
// Every villager starts his own lines from his model, so only the one who talks moves his lips, in time with his words.
// Written against the mods' own source (EMF 3.3, ESF 0.8). If EMF cannot read ONE line (ESF missing, say) it drops them all,
// so everything drawn here waits inside his head: whatever goes wrong, he is a normal villager with his mouth shut.
const RATE = 12, LONG = 10, ROOM = 4000; // mouth shapes a second, seconds kept for one line, numbers in one model
export const LOOK = { calm: 0.45, lively: 1 }, OFTEN = { rare: [25, 30], normal: [9, 12], often: [3, 6] }; // how big he moves; seconds between two lines: at least, and up to this much more
export const JOBS = ['armorer', 'butcher', 'cartographer', 'cleric', 'farmer', 'fisherman', 'fletcher', 'leatherworker', 'librarian', 'mason', 'shepherd', 'toolsmith', 'weaponsmith', 'nitwit', 'none'];
const v = (name, list, x) => list.map((n) => ({ name: name + n, ...x })), mason = [1, 2].flatMap((n) => [{ name: `ui/stonecutter/cut${n}` }, { name: `ui/stonecutter/cut${n}`, pitch: 0.92 }]);
export const WORK = { // what the game plays when he works, the same in 1.20.1 and 26.4.1
  armorer: v('block/blastfurnace/blastfurnace', [1, 2, 3, 4, 5]), butcher: v('block/smoker/smoker', [1, 2, 3, 4, 5]), cartographer: v('ui/cartography_table/drawmap', [1, 2, 3]), cleric: v('block/brewing_stand/brew', [1, 2]), farmer: v('block/composter/fill_success', [1, 2, 3, 4]), fisherman: v('block/barrel/open', [1, 2]), fletcher: v('block/fletching_table/fletching_table', [1, 2]),
  leatherworker: v('block/cauldron/dye', [1, 2, 3], { volume: 0.9 }), librarian: v('item/book/open_flip', [1, 2, 3], { volume: 2 }), mason, shepherd: v('ui/loom/take_result', [1, 2], { volume: 0.5 }), toolsmith: v('block/smithing_table/smithing_table', [1, 2, 3]), weaponsmith: v('block/grindstone/grindstone', [1, 2, 3], { volume: 0.5 }),
};
export const GAME = { idle1: { seconds: 0.67, lips: { o: [2, 7, 9, 10, 9, 7, 3, 0], w: [0, 0, 1, 1, 2, 1, 0, 0] } }, idle2: { seconds: 0.97, lips: { o: [3, 5, 8, 10, 10, 9, 8, 7, 5, 3, 1, 0], w: [0, 0, 0, 1, 1, 2, 2, 1, 0, 0, 0, 0] } }, idle3: { seconds: 0.48, lips: { o: [3, 9, 10, 6, 2, 0], w: [0, 1, 1, 2, 0, 0] } } }; // how the game's own three sounds open his mouth
export function lipsOf(x, sr) { // 12 times a second, from 0 to 10: how far the mouth is open (o), and how wide and toothy it is (w: "ee" and "s" are wide, "oh" is round)
  const n = Math.round(sr / RATE), loud = [], high = [];
  for (let i = 0; i < Math.min(x.length, sr * LONG); i += n) {
    let e = 0, d = 0; const end = Math.min(x.length, i + n); for (let k = i; k < end; k++) { e += x[k] * x[k]; d += (x[k] - (x[k - 1] ?? 0)) ** 2; }
    loud.push(Math.sqrt(e / (end - i))); high.push(Math.sqrt(d / (e + 1e-9)) * sr / 6.28); // high: the middle of the sound, in Hz
  }
  const most = Math.max(...loud, 1e-6), full = loud.filter((e) => e > most * 0.1).sort((a, b) => a - b), top = full[Math.floor(full.length * 0.85)] ?? most; // one shout must not make the rest a mumble
  const usual = high.filter((_, i) => loud[i] > top * 0.15).sort((a, b) => a - b), mid = usual[usual.length >> 1] || 1;
  const o = loud.map((e, i) => { const k = e / top; return k < 0.06 ? 0 : Math.round(10 * Math.min(1, Math.max(high[i] > 2.2 * mid ? 0.45 : 0, k ** 0.7))); });
  return { o: [...o, 0], w: [...high.map((h, i) => (!o[i] ? 0 : h > 2.2 * mid ? 10 : Math.round(8 * Math.min(1, Math.max(0, h / mid - 0.75))))), 0] };
}
const ASLEEP = ['SleepingX', 'sleeping_pos'].map((k) => `!nbt(${k},exists:true)`).join(' && ');
const KINDS = [['yes', 0.7], ['no', 0.7], ['trade', 0.7], ['celebrate', 0.7], ['hurt', 0.4], ['death', 0.7]]; // sounds the game starts itself, and how long its own last at least
const n2 = (x) => Math.round(x * 100) / 100;
// lines: [{ id, seconds, lips }] he starts himself; own: { yes: { seconds, lips } … } when a moment has one sound only, so its words are known
export function moves(lines, { style = 'lively', often = 'normal', own = {} } = {}) { // one villager's talk, as a list of small sums done for every picture
  const a = {}, at = lines.map((_, i) => i + 1), K = LOOK[style], [least, more] = OFTEN[often], n = lines.length; let room = ROOM;
  const toward = (v, goal, speed) => { a[`var.vt_${v}`] = `var.vt_${v} + (${goal} - var.vt_${v}) * min(1, frame_time * ${speed})`; };
  const curve = (l, clock, k) => { const list = l.lips[k]; if (list.length > room) return k === 'o' ? `clamp(0.5 + 0.4 * sin(${clock} * 17) + 0.3 * sin(${clock} * 29 + 1), 0, 1)` : `0.5 + 0.5 * sin(${clock} * 11)`; room -= list.length; return `keyframe${l.seconds > LONG ? 'loop' : ''}(floor(${clock} * ${RATE}), ${list.join(', ')}) / 10`; }; // held, then the next: like a cartoon
  a['varb.vt_up'] = '!is_child && death_time == 0'; // children never talk
  // 1. what the game started: it is the one you look at, or the one who is hit
  a['var.vt_was'] = 'var.vt_ev';
  a['var.vt_ev'] = `if(is_child, 0, ${[...KINDS].reverse().map(([e]) => { const k = KINDS.findIndex((q) => q[0] === e) + 1; return `playingsound(entity.villager.${e}) && ${e === 'hurt' ? `(hurt_time > 0 || var.vt_was == ${k})` : e === 'death' ? 'death_time > 0' : `distance < 8 && (is_hovered || var.vt_was == ${k})`}, ${k}`; }).join(', ')}, 0)`;
  a['var.vt_from'] = 'if(var.vt_ev != var.vt_was, age, var.vt_from)'; a['var.vt_since'] = '(age - var.vt_from) / 20';
  // 2. what he starts himself, one villager at a time
  if (n) {
    a['varb.vt_due'] = 'varb.vt_up && varb.vt_set && distance < 16 && var.vt_ev == 0 && age >= var.vt_at && (time >= global_var.vt_busy || global_var.vt_busy > time + 1200)';
    a['varb.vt_go'] = `ifb(varb.vt_due, ${ASLEEP}, false)`;
    for (const i of at) a[`varb.vt_play${i}`] = `playsound(${lines[i - 1].id}, varb.vt_go && var.vt_next == ${i}, 1, 1, 1, 16)`;
    a['var.vt_line'] = 'if(varb.vt_go, var.vt_next, var.vt_line)'; a['var.vt_start'] = 'if(varb.vt_go, age, var.vt_start)';
    a['var.vt_long'] = `if(${at.slice(0, -1).map((i) => `var.vt_line == ${i}, ${n2(lines[i - 1].seconds)}, `).join('')}${n > 1 ? '' : 'var.vt_line == 0, 0, '}${n2(lines[n - 1].seconds)})`;
    a['global_var.vt_busy'] = 'if(varb.vt_go, time + 20 * var.vt_long + 12, global_var.vt_busy)';
    a['var.vt_at'] = `if(!varb.vt_set || var.vt_at > age + 2000, age + ${20 * (least + more)} * random(), varb.vt_go, age + 20 * (var.vt_long + ${least} + ${more} * random()), varb.vt_due, age + 100, var.vt_at)`; // asleep: he tries again later
    a['var.vt_next'] = `if(!varb.vt_set || varb.vt_go, 1 + min(${n - 1}, floor(random() * ${n})), var.vt_next)`;
    a['var.vt_clock'] = 'if(varb.vt_up && var.vt_line > 0 && age >= var.vt_start, (age - var.vt_start) / 20, 99)'; a['varb.vt_set'] = 'true';
  }
  // 3. the mouth: open only while that very sound plays
  const talks = at.map((i) => `varb.vt_on${i}`), game = KINDS.map(([e, s], i) => ({ k: i + 1, l: own[e], s: own[e]?.seconds ?? s }));
  for (const i of at) a[`varb.vt_on${i}`] = `var.vt_ev == 0 && var.vt_line == ${i} && var.vt_clock < ${n2(lines[i - 1].seconds - 0.04)} && playingsound(${lines[i - 1].id})`;
  a['varb.vt_own'] = game.map((g) => `(var.vt_ev == ${g.k} && var.vt_since < ${n2(g.s - 0.04)})`).join(' || ');
  a['varb.vt_talk'] = ['varb.vt_own', ...talks].join(' || ');
  for (const [k, name] of [['o', 'open'], ['w', 'wide']]) {
    at.forEach((i) => { a[`var.vt_${k}${i}`] = `if(varb.vt_on${i}, ${curve(lines[i - 1], 'var.vt_clock', k)}, 0)`; });
    a[`var.vt_${k}g`] = `if(!varb.vt_own, 0, ${game.filter((g) => g.l).map((g) => `var.vt_ev == ${g.k}, ${curve(g.l, 'var.vt_since', k)}, `).join('')}${k === 'o' ? 'clamp(0.5 + 0.4 * sin(var.vt_since * 17) + 0.3 * sin(var.vt_since * 29 + 1), 0, 1)' : '0.5 + 0.5 * sin(var.vt_since * 11)'})`;
    a[`var.vt_${name}ing`] = `clamp(${[`var.vt_${k}g`, ...at.map((i) => `var.vt_${k}${i}`)].join(' + ')}, 0, 1)`; toward(name, `var.vt_${name}ing`, 32);
  }
  a['varb.vt_shown'] = 'varb.vt_talk && var.vt_open > 0.08';
  // 4. the rest of him: a new pose for every few words, a dip before a word, brows up on the strong ones; all of it fades to zero when he stops
  a['var.vt_pose'] = 'floor(if(varb.vt_own, var.vt_since, var.vt_clock) * 1.3) + 10 * var.vt_ev + 37 * floor(if(varb.vt_own, var.vt_from, var.vt_start) / 7)';
  const pick = (s) => `(random(var.vt_pose * 1.37 + ${s}) - 0.5)`;
  toward('on', 'if(varb.vt_talk, 1, 0)', 9); toward('pop', 'var.vt_opening', 15); toward('beat', 'clamp((var.vt_opening - 0.55) * 2.5, 0, 1)', 11);
  toward('tilt', `if(varb.vt_talk, ${n2(0.64 * K)} * ${pick(1.1)}, 0)`, 10); toward('turn', `if(varb.vt_talk, ${n2(0.6 * K)} * ${pick(5.3)}, 0)`, 9); toward('nod', `if(varb.vt_talk, ${n2(0.3 * K)} * ${pick(9.7)}, 0)`, 9);
  a['var.vt_dip'] = 'var.vt_on * clamp(1 - var.vt_pop * 1.6, 0, 1)'; a['var.vt_lean'] = 'var.vt_tilt * 0.3';
  a['head.rx'] = `head.rx + var.vt_nod + ${n2(0.17 * K)} * var.vt_dip - ${n2(0.1 * K)} * var.vt_beat`; a['head.ry'] = 'head.ry + var.vt_turn'; a['head.rz'] = 'head.rz + var.vt_tilt + var.vt_lean';
  a['head.tx'] = '12 * sin(var.vt_lean)'; a['head.ty'] = `${n2(0.7 * K)} * var.vt_dip`; a['head.sy'] = `1 - ${n2(0.07 * K)} * var.vt_dip`;
  a['body.rz'] = 'var.vt_lean'; a['body.tx'] = '12 * sin(var.vt_lean)'; // he leans from his feet, so the robe stays where it stands
  a['arms.rz'] = 'var.vt_lean'; a['arms.tx'] = '9 * sin(var.vt_lean)'; a['arms.rx'] = `-0.75 - ${n2(0.24 * K)} * var.vt_beat + ${n2(0.08 * K)} * var.vt_dip`; a['nose.rz'] = `${n2(0.09 * K)} * var.vt_pop * sin(age * 0.9)`;
  // 5. the face: out of his head while he talks, back inside after
  a['mouth.tz'] = 'if(varb.vt_shown, -0.25, 0)'; a['hole.sx'] = '0.7 + 0.36 * var.vt_wide + 0.12 * var.vt_open'; a['hole.sy'] = 'max(0.14, var.vt_open * (1 - 0.55 * var.vt_wide))';
  a['teeth.sx'] = 'hole.sx * 0.94'; a['teeth.sy'] = 'if(var.vt_wide > 0.55, 1.9 * hole.sy, var.vt_open > 0.62, 0.8, 0)'; a['tongue.sy'] = 'if(var.vt_open > 0.5 && var.vt_wide <= 0.55, 1, 0)';
  a['face.tz'] = 'if(var.vt_on > 0.04, -0.25, 0)'; // at rest it is the same picture as his own face, so nobody sees it come and go
  const brow = `var.vt_on * (0.5 * var.vt_dip - 1.15 * var.vt_beat) * ${K}`, squint = `if(random(var.vt_pose * 2.1 + 3.3) > 0.6, 0.5, 0.25 * var.vt_dip)`;
  a['brow1.ty'] = `-4.5 + ${brow}`; a['brow2.ty'] = `-4.5 + ${brow} * if(random(var.vt_pose + 0.7) > 0.7, 0.3, 1)`; // now and then only one goes up
  a['brow1.rz'] = `${n2(0.24 * K)} * (var.vt_dip - var.vt_beat)`; a['brow2.rz'] = `-${n2(0.24 * K)} * (var.vt_dip - var.vt_beat)`;
  a['eye1.sy'] = `if(varb.vt_talk && sin(age * 0.13) > 0.985, 0.1, 1 + var.vt_on * ${K} * (0.6 * var.vt_beat - (1 - var.vt_beat) * ${squint}))`; a['eye2.sy'] = 'eye1.sy';
  for (const [i, x] of [[1, 0.5], [2, -0.5]]) a[`pupil${i}.tx`] = `${x} + var.vt_on * ${n2(0.9 * K)} * ${i === 1 ? `clamp(${pick(7.9)} * 2, -1, 0)` : `clamp(${pick(7.9)} * 2, 0, 1)`}`;
  return a;
}
const same = (r) => Object.fromEntries(['North', 'South', 'East', 'West', 'Up', 'Down'].map((f) => [`uv${f}`, r]));
const part = (id, translate, box, uv, more = {}) => ({ id, translate, ...(box ? { boxes: [{ coordinates: box, ...same(uv) }] } : {}), ...more });
const MOUTH = { texture: 'villager_talker:textures/entity/mouth', textureSize: [16, 16] };
export const mouthPicture = () => Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAJ0lEQVR42mOw4uH7j4zfvbqHgtcYGaDgGAkJFMwwasCoAaMGDBcDANrOKB/C1wmeAAAAAElFTkSuQmCC'), (c) => c.charCodeAt(0)); // four plain colors, drawn by us: dark, teeth, tongue, lip
export const FACE = [ // measured from the neck, down is plus; every box sits inside the head (its front is at -4)
  part('mouth', [0, 0, 0], null, null, { submodels: [
    part('hole', [0, -2.35, 0], [-2.7, 0, -3.8, 5.4, 2.1, 0.05], [0, 0, 4, 4], { ...MOUTH, submodels: [part('tongue', [0, 2, 0], [-1.9, -0.75, -3.84, 3.8, 0.75, 0.04], [8, 0, 12, 4], MOUTH)] }), part('teeth', [0, -2.3, 0], [-2.5, 0, -3.9, 5, 0.5, 0.05], [4, 0, 8, 4], MOUTH)] }),
  part('face', [0, 0, 0], [-3.99, -5, -3.79, 7.98, 2, 0.05], [8, 11, 16, 13], { submodels: [ // his own forehead over his painted eyes, then eyes and brows that can move
    part('eye1', [-2, -3.5, 0], [-1, -0.5, -3.84, 2, 1, 0.05], [9, 14, 10, 15], { submodels: [part('pupil1', [0.5, 0, 0], [-0.5, -0.5, -3.89, 1, 1, 0.05], [10, 14, 11, 15])] }),
    part('eye2', [2, -3.5, 0], [-1, -0.5, -3.84, 2, 1, 0.05], [14, 14, 15, 15], { submodels: [part('pupil2', [-0.5, 0, 0], [-0.5, -0.5, -3.89, 1, 1, 0.05], [13, 14, 14, 15])] }),
    part('brow1', [-1.5, -4.5, 0], [-1.5, -0.5, -3.94, 3, 1, 0.05], [9, 13, 12, 14]), part('brow2', [1.5, -4.5, 0], [-1.5, -0.5, -3.94, 3, 1, 0.05], [12, 13, 15, 14])] }),
];
export const model = (lines, how) => ({ textureSize: [64, 64], models: [{ part: 'head', id: 'vt_head', attach: 'true', submodels: FACE, animations: [moves(lines, how)] }] });
