// What the pack adds when EMF, ETF and ESF (three free mods) are installed. Without them the game ignores all of this.
// Every villager starts his own lines from his model, so only the one who talks moves his lips, in time with his words.
// Checked against the mods' own source: playsound() tells who speaks; playingsound() alone would move every mouth in the village.
const RATE = 8, LONG = 10, ROOM = 1500; // mouth shapes a second, seconds kept for one line, shapes in one model
export const JOBS = ['armorer', 'butcher', 'cartographer', 'cleric', 'farmer', 'fisherman', 'fletcher', 'leatherworker', 'librarian', 'mason', 'shepherd', 'toolsmith', 'weaponsmith', 'nitwit', 'none'];
const v = (name, list, x) => list.map((n) => ({ name: name + n, ...x })), mason = [1, 2].flatMap((n) => [{ name: `ui/stonecutter/cut${n}` }, { name: `ui/stonecutter/cut${n}`, pitch: 0.92 }]);
export const WORK = { // what the game plays when he works, the same in 1.20.1 and 26.4.1
  armorer: v('block/blastfurnace/blastfurnace', [1, 2, 3, 4, 5]), butcher: v('block/smoker/smoker', [1, 2, 3, 4, 5]), cartographer: v('ui/cartography_table/drawmap', [1, 2, 3]), cleric: v('block/brewing_stand/brew', [1, 2]), farmer: v('block/composter/fill_success', [1, 2, 3, 4]), fisherman: v('block/barrel/open', [1, 2]), fletcher: v('block/fletching_table/fletching_table', [1, 2]),
  leatherworker: v('block/cauldron/dye', [1, 2, 3], { volume: 0.9 }), librarian: v('item/book/open_flip', [1, 2, 3], { volume: 2 }), mason, shepherd: v('ui/loom/take_result', [1, 2], { volume: 0.5 }), toolsmith: v('block/smithing_table/smithing_table', [1, 2, 3]), weaponsmith: v('block/grindstone/grindstone', [1, 2, 3], { volume: 0.5 }),
};
export const GAME = { idle1: { seconds: 0.67, lips: [0.2, 0.9, 1, 0.9, 0.4, 0] }, idle2: { seconds: 0.97, lips: [0.3, 0.6, 1, 0.9, 0.7, 0.5, 0.1, 0] }, idle3: { seconds: 0.48, lips: [0.3, 1, 0.5, 0] } }; // how the game's own three sounds open his mouth
export function lipsOf(x, sr) { // how far the mouth is open, 8 times a second
  const n = Math.round(sr / RATE), out = []; let top = 1e-6;
  for (let i = 0; i < Math.min(x.length, sr * LONG); i += n) { let e = 0; const end = Math.min(x.length, i + n); for (let k = i; k < end; k++) e += x[k] * x[k]; out.push(Math.sqrt(e / (end - i))); top = Math.max(top, out.at(-1)); }
  return [...out.map((e) => { const o = e / top; return o < 0.06 ? 0 : Math.round(Math.min(1, o ** 0.7) * 100) / 100; }), 0];
}
const AWAKE = '!is_child && death_time == 0 && !playingsound(entity.villager.trade) && !nbt(SleepingX,exists:true) && !nbt(sleeping_pos,exists:true)';
export function moves(lines) { // lines: [{ id, seconds, lips }]: one villager's talk, as a list of small sums done for every picture
  const a = {}, at = lines.map((_, i) => i + 1), chat = (c) => `clamp(0.45 + 0.4 * sin(${c} * 17) + 0.3 * sin(${c} * 29 + 1), 0, 1)`; let room = ROOM;
  if (lines.length) {
    a['varb.vt_go'] = `var.vt_wait <= 0 && ${AWAKE}`;
    for (const i of at) a[`varb.vt_play${i}`] = `playsound(${lines[i - 1].id}, varb.vt_go && var.vt_next == ${i}, 1, 1, 1, 16)`;
    a['var.vt_line'] = 'if(varb.vt_go, var.vt_next, var.vt_line)';
    a['var.vt_clock'] = 'if(varb.vt_go, 0, var.vt_clock + frame_time)';
    a['var.vt_wait'] = `if(varb.vt_go, 7 + 9 * random()${lines.map((l, i) => ` + if(var.vt_next == ${i + 1}, ${Math.round(l.seconds * 10) / 10}, 0)`).join('')}, var.vt_wait > 0, var.vt_wait - frame_time, 1)`;
    a['var.vt_next'] = `if(var.vt_wait > 1, 1 + min(${lines.length - 1}, floor(random() * ${lines.length})), var.vt_next)`; // chosen early, then left alone
    at.forEach((i) => { const l = lines[i - 1], fits = l.lips.length <= room; if (fits) room -= l.lips.length; a[`var.vt_lips${i}`] = `if(var.vt_line == ${i} && playingsound(${l.id}), ${fits ? `keyframe${l.seconds > LONG ? 'loop' : ''}(var.vt_clock * ${RATE}, ${l.lips.join(', ')})` : chat('var.vt_clock')}, 0)`; });
  }
  // the game starts these itself: it is the one you look at, or the one who is hit
  for (const e of ['trade', 'yes', 'no']) a[`varb.vt_${e}`] = `playingsound(entity.villager.${e}) && distance < 8 && (is_hovered || varb.vt_${e})`;
  a['varb.vt_hurt'] = '(playingsound(entity.villager.hurt) && (hurt_time > 0 || varb.vt_hurt)) || (playingsound(entity.villager.death) && death_time > 0)';
  const says = at.map((i) => `var.vt_lips${i}`).join(' + ') || '0';
  a['var.vt_open'] = `var.vt_open + (clamp(if(varb.vt_hurt, 0.95, varb.vt_trade || varb.vt_yes || varb.vt_no, ${chat('(age * 0.05)')}, ${says}), 0, 1) - var.vt_open) * min(1, frame_time * 24)`;
  a['mouth.sy'] = 'if(var.vt_open < 0.04, 0, 0.15 + 0.85 * var.vt_open)'; a['mouth.sx'] = '0.78 + 0.16 * var.vt_open + 0.08 * sin(age * 0.43)'; // round, then wide, never twice the same
  a['head.rx'] = 'head.rx - 0.07 * var.vt_open'; a['head.rz'] = 'head.rz + 0.05 * var.vt_open * sin(age * 0.31)';
  return a;
}
const same = (r) => Object.fromEntries(['North', 'South', 'East', 'West', 'Up', 'Down'].map((f) => [`uv${f}`, r]));
export const model = (lines) => ({ // his normal body, plus a mouth behind the nose; its colors are the brow and the white of the eye of whatever villager picture is used
  textureSize: [64, 64], models: [{ part: 'head', id: 'vt_head', attach: 'true', invertAxis: 'xy', translate: [0, -24, 0], submodels: [{ id: 'mouth', invertAxis: 'xy', translate: [0, 26.2, 0],
    boxes: [{ coordinates: [-2.7, -1.9, -4.08, 5.4, 1.9, 0.08], ...same([10, 13, 11, 14]) }, { coordinates: [-2.3, -0.5, -4.14, 4.6, 0.5, 0.06], ...same([9, 14, 10, 15]) }] }], animations: [moves(lines)] }],
});
