'use strict';
// The page around the game: camera, pointer, keys and panels. The rules, the
// models, the music and the layout of every frame come from src/*.blood.
const $ = id => document.getElementById(id);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t, mix3 = (a, b, t) => a.map((x, i) => mix(x, b[i], t));
const SIZE = 192, FOV = .45, PITCH = .9, TICK = .05, UNITS = 22, MODELS = 58, GAME = 56;
const query = new URLSearchParams(location.search);

let x, painter, sound, shop, game = 0, playing = false, paused = false, over = 0;
let screenW = 0, screenH = 0, dpr = 1;
const cam = { x: 96, z: 96, d: 48, want: 48, yaw: 0, turn: 0, eye: [0, 0, 0], at: [0, 0, 0], axes: null, view: null, box: [0, 0, 0, 0] };
const mouse = { x: 0, y: 0, on: false, down: null, pan: null, dirty: true };
const keys = new Set();
const faces = [];
let panel = null, alarm = null;

const settings = Object.assign({ music: 70, sfx: 80, speed: 100, edge: true }, (() => { try { return JSON.parse(localStorage.getItem('empire-of-blood') || '{}'); } catch { return {}; } })());
const keep = () => { try { localStorage.setItem('empire-of-blood', JSON.stringify(settings)); } catch { /* private window */ } };

// ---------- memory shared with the game ----------
const room = {};
function lend(name, bytes) { // a lasting buffer, grown as needed
  const r = room[name]; if (r && r.n >= bytes) return r.p;
  if (r) x.blood_free(r.p, r.n);
  const n = Math.ceil(bytes * 1.5 / 16) * 16, p = x.blood_alloc(n, 16) >>> 0; room[name] = { p, n }; return p;
}
const floats = (p, n) => new Float32Array(x.memory.buffer, p, n), bytes = (p, n) => new Uint8Array(x.memory.buffer, p, n);
function lendView() { const p = lend('view', 64); floats(p, 16).set(cam.view); return p; }
function part(which) { const n = x.eb_part_size(game, which); if (!n) return new Float32Array(0); const p = lend('part' + which, n * 4); x.eb_part(game, which, p, n); return floats(p, n); }

// ---------- waking up ----------
async function load() {
  const wasm = Uint8Array.from(atob(EMPIRE_WASM), c => c.charCodeAt(0));
  x = (await WebAssembly.instantiate(wasm, {})).instance.exports;
  painter = makePainter($('view'));
  if (!painter) { $('loadtext').textContent = 'This game needs WebGL 2 with float targets. Try a recent Chrome, Edge or Firefox with hardware acceleration on.'; return; }
  try { sound = makeSound(wasm); } catch (e) { console.warn('no sound:', e); }
  shop = x.eb_workshop();
  const bar = document.querySelector('#load u'); let rest = performance.now();
  for (let k = 0; k < MODELS; k++) {
    const h = x.eb_model(shop, k), n = x.eb_model_size(h, 0), m = x.eb_model_size(h, 1), v = lend('verts', n * 4), i = lend('ids', m * 4);
    x.eb_model_take(h, v, n, i, m); painter.addModel(k, floats(v, n), new Uint32Array(x.memory.buffer, i, m));
    bar.style.width = (k + 1) / MODELS * 100 + '%';
    if (performance.now() - rest > 30) { await new Promise(r => setTimeout(r)); rest = performance.now(); }
  }
  portraits();
  backdrop();
  measure(); addEventListener('resize', measure);
  document.body.classList.remove('loading'); $('load').hidden = true; $('start').hidden = false; closeUp(); (index().length ? $('continue') : $('begin')).focus();
  if (sound) { apply(); sound.music(0); }
  requestAnimationFrame(frame);
}

/** Paint each creature and building once, small, for the panels. */
function portraits() {
  const N = 64, side = 192, c = $('view'); c.width = c.height = side; painter.resize(side, side);
  painter.setLand({ size: N, heights: new Float32Array((N + 1) ** 2), splatA: new Uint8Array(N * N * 4), splatB: new Uint8Array(N * N * 4), lands: new Uint8Array(N * N) }); painter.setFog(new Uint8Array(N * N / 2).fill(255));
  const sun = unit([-.55, .55, .75]), none = new Float32Array(0), p = lend('pose', 960);
  for (const k of [...Array(UNITS * 2).keys(), GAME, GAME + 1]) {
    const beast = k < UNITS || k >= GAME, poses = beast ? (x.eb_pose(shop, k >= GAME ? k - GAME + UNITS : k, 0, .4, p, 240), floats(p, 240)) : none;
    const team = beast ? (k < 7 ? 0 : k < 11 ? 1 : k < 15 ? 2 : k < 19 ? 3 : 7) : (k < 27 ? 0 : k < 31 ? 1 : k < 35 ? 2 : k < 39 ? 3 : 7);
    const dye = [[.22, .008, .012], [.03, .07, .24], [.1, .17, .05], [.26, .09, .015]][team] || [.1, .1, .1];
    const tall = { 6: 1.75, 10: 1.9, 14: 2.8, 15: 1.05, 16: 1.1, 17: 1.1, 18: 1.7, 19: 1.35, 20: 2.3, 21: 2.4, 5: 1.2, 56: .95, 57: .5 }[k] || 1.42, near = { 5: 5.2, 6: 4.4, 10: 6.5, 14: 7, 18: 5.6, 19: 5, 20: 6.6, 21: 14, 56: 4.6, 57: 3.6 }[k] || 3.6;
    const size = [15, 8, 11, 12, 13, 15, 8, 11, 12, 16, 8, 10, 12, 16, 8, 11, 12, 8, 9, 13, 12, 13][k - UNITS];
    const at = beast ? [32, tall, 32] : [32, size * .2, 32], d = beast ? near : size * 2.1, pt = beast ? .12 : .55;
    const inst = new Float32Array([32, 0, 32, beast ? .35 : .5, 1, beast ? 0 : -1, 0, 1, ...dye, 1, 0, 0, k, beast ? -1 : 6]);
    painter.paint({ eye: [at[0], at[1] + Math.sin(pt) * d, at[2] + Math.cos(pt) * d], at, fov: FOV, reach: beast ? 6 : 14 }, { sun, sunCol: [3.2, 2.7, 2.1], sky: [.34, .38, .5], ground: [.2, .12, .1], night: 0, exposure: .95 },
      { inst, poses, lists: [[k, 0, 1]], lampAt: none, lampCol: none, owners: new Float32Array(68), spread: new Float32Array(17), rows: [0, 0, 1, 1], marks: none, sparks: none, bars: none }, 1, true);
    const f = document.createElement('canvas'); f.width = f.height = side; const g = f.getContext('2d'); g.drawImage(c, 0, 0);
    g.globalCompositeOperation = 'lighten'; const s = g.createRadialGradient(96, 80, 10, 96, 96, 130); s.addColorStop(0, '#33201d'); s.addColorStop(1, '#0c0707'); g.fillStyle = s; g.fillRect(0, 0, side, side);
    faces[k] = f;
  }
  $('lord').querySelector('canvas').getContext('2d').drawImage(faces[6], 0, 0, 96, 96);
}
const unit = a => { const n = Math.hypot(...a); return a.map(v => v / n); };

function begin(seed, level) {
  enter(x.eb_new(shop, seed >>> 0, level)); x.eb_tick(game, 2);
}
/** Make a game the one on the screen. */
function enter(made) {
  if (game) x.eb_free(game);
  game = made; panel = null;
  const n = SIZE * SIZE, h = lend('heights', (SIZE + 1) ** 2 * 4), a = lend('splatA', n * 4), b = lend('splatB', n * 4), l = lend('lands', n);
  x.eb_heights(game, h, (SIZE + 1) ** 2); x.eb_ground(game, 1, a, n * 4); x.eb_ground(game, 2, b, n * 4); x.eb_ground(game, 3, l, n);
  painter.setLand({ size: SIZE, heights: floats(h, (SIZE + 1) ** 2), splatA: bytes(a, n * 4), splatB: bytes(b, n * 4), lands: bytes(l, n) });
  accum = 0; fogs = 0; cam.x = x.eb_home(game, 0); cam.z = x.eb_home(game, 1) + 5; alarm = null; over = 0;
}
/** Behind the title: the Citadel at night. */
function backdrop() { begin(11, 1); cam.d = cam.want = 38; cam.yaw = cam.turn = 0; }
function start(level) {
  begin(Number(query.get('seed')) || Math.random() * 4e9, level);
  war = newId(); play();
  note({ text: 'Nocturne is yours. Fifteen lands are not.', tone: 0, x: -1 });
}
function play() {
  cam.want = 60; cam.d = 74; cam.yaw = cam.turn = 0; playing = true; paused = false; savedAt = clock; for (const id of ['pause', 'end', 'saves']) $(id).hidden = true;
  document.body.classList.add('playing'); $('notes').replaceChildren(); $('goals').dataset.seen = ''; deckKey = cardKey = bandKey = ''; faceKey = -1; readPanel(); $('view').focus();
}
function toTitle() { if (playing && !over) autosave(); playing = false; closeUp(); paused = false; for (const id of ['pause', 'end']) $(id).hidden = true; document.body.classList.remove('playing'); backdrop(); sound?.music(0); $('view').style.cursor = ''; }

function measure() {
  dpr = Math.min(devicePixelRatio || 1, 2); const w = innerWidth, h = innerHeight; let s = dpr;
  while (w * h * s * s > 3.4e6) s *= .92; // keep huge screens smooth
  dpr = s; screenW = w; screenH = h; const c = $('view'); c.width = Math.round(w * s); c.height = Math.round(h * s); painter.resize(c.width, c.height);
}

// ---------- the frame ----------
let before = 0, accum = 0, fogs = 0, charts = 0, reads = 0, lists = 0, clock = 0; const stats = { ms: 0, sim: 0, lay: 0, frames: 0 };
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - before) / 1000, .001, .1); before = now; const t0 = performance.now();
  const still = playing && (paused || document.hidden); clock += still ? 0 : dt;
  move(dt);
  if (!still) {
    accum += dt * (playing ? settings.speed / 100 : 1); let n = Math.floor(accum / TICK); accum -= n * TICK; n = Math.min(n, 5);
    if (n) x.eb_tick(game, n);
  }
  stats.sim += performance.now() - t0;
  aimCamera();
  if (playing && mouse.on && !mouse.pan && !still) { const r = ray(mouse.x, mouse.y); cursor(x.eb_hover(game, ...r)); }
  const night = playing ? x.eb_night(game) : 1, [x0, z0, x1, z1] = cam.box, t1 = performance.now();
  x.eb_frame(game, still ? .0001 : dt, accum / TICK, x0, z0, x1, z1);
  const cues = part(10); hear(cues);
  if (fogs++ % 3 === 0) { const n = SIZE * SIZE / 2, p = lend('fog', n); if (playing) x.eb_fog(game, p, n); else bytes(p, n).fill(255); painter.setFog(bytes(p, n)); }
  const f = { inst: part(0), poses: part(2), marks: part(3), sparks: part(4), bars: part(5), lampAt: part(6), lampCol: part(7), owners: part(8), spread: part(9), lists: [], dpr };
  // Reading a part may move memory, so take the views again once all are read.
  for (const [k, w] of [['inst', 0], ['poses', 2], ['marks', 3], ['sparks', 4], ['bars', 5], ['lampAt', 6], ['lampCol', 7], ['owners', 8], ['spread', 9]]) if (f[k].length === 0 || f[k].buffer !== x.memory.buffer) f[k] = part(w);
  if (!playing) f.bars = f.marks = new Float32Array(0);
  const l = part(1); for (let i = 0; i < l.length; i += 3) f.lists.push([l[i], l[i + 1], l[i + 2]]);
  f.rows = [clamp(Math.floor(x0) - 2, 0, SIZE - 1), clamp(Math.floor(z0) - 2, 0, SIZE - 1), clamp(Math.ceil(x1) + 2, 1, SIZE), clamp(Math.ceil(z1) + 5, 1, SIZE)];
  stats.lay += performance.now() - t1;
  painter.paint(cam, heavens(night), f, clock);
  if (playing) {
    if (now - reads > 100) { reads = now; readPanel(); }
    if (!$('roster').hidden && now - lists > 400) { lists = now; readRoster(); }
    if (!still && !over && clock - savedAt > 60) autosave();
    if (now - charts > 250) { charts = now; drawMap(); }
    score();
  }
  sound?.air(playing && !paused, night);
  stats.ms += performance.now() - t0; stats.frames++;
}
function heavens(night) {
  const turn = playing ? x.eb_clock(game) / .55 : .5, dusk = 4 * night * (1 - night) + (1 - night) * Math.max(0, Math.abs(turn - .5) * 2 - .55) * 1.3, d = clamp(dusk, 0, 1);
  const day = { sun: [mix(-.75, .75, clamp(turn, 0, 1)), .72, .5], sunCol: mix3([3, 2.7, 2.2], [3.1, 1.55, .75], d), sky: mix3([.42, .52, .7], [.42, .36, .46], d), ground: [.2, .17, .13] };
  return { sun: unit(mix3(day.sun, [-.45, .75, .48], night)), sunCol: mix3(day.sunCol, [.55, .7, 1.15], night), sky: mix3(day.sky, [.10, .13, .24], night), ground: mix3(day.ground, [.05, .04, .05], night), night, exposure: mix(.72, 1.25, night) };
}

// ---------- the camera ----------
function move(dt) {
  if (!playing) { cam.x = x.eb_home(game, 0) + Math.sin(clock * .05) * 5; cam.z = x.eb_home(game, 1) + 1.5 + Math.cos(clock * .037) * 2; return; }
  let dx = 0, dz = 0;
  if (keys.has('ArrowLeft')) dx--; if (keys.has('ArrowRight')) dx++; if (keys.has('ArrowUp')) dz--; if (keys.has('ArrowDown')) dz++;
  if (settings.edge && mouse.inside && !mouse.down && !mouse.pan && !paused && document.hasFocus()) { if (mouse.x < 4) dx--; if (mouse.x > screenW - 5) dx++; if (mouse.y < 4) dz--; if (mouse.y > screenH - 5) dz++; }
  let spin = 0; if (keys.has('Comma') || keys.has('ShiftLeft')) spin--; if (keys.has('Period') || keys.has('ShiftRight')) spin++;
  cam.turn += spin * 1.7 * dt; cam.yaw += (cam.turn - cam.yaw) * (1 - Math.exp(-dt * 10));
  const v = cam.d * .85 * dt; if (dx || dz) { const n = Math.hypot(dx, dz); slide(dx / n * v, dz / n * v); }
  cam.d += (cam.want - cam.d) * (1 - Math.exp(-dt * 9));
  cam.x = clamp(cam.x, 6, SIZE - 6); cam.z = clamp(cam.z, 6, SIZE - 2);
}
/** Move the view across the screen's own axes, whichever way it is turned. */
function slide(right, down) { const s = Math.sin(cam.yaw), c = Math.cos(cam.yaw); cam.x += c * right + s * down; cam.z += c * down - s * right; }
/** Turn the view to the next eighth, one way or the other; 0 faces north again. */
function spinBy(way) { const e = Math.PI / 4; cam.turn = way ? (Math.round(cam.turn / e) + way) * e : Math.round(cam.yaw / (2 * Math.PI)) * 2 * Math.PI; }
function aimCamera() {
  const y = Math.max(0, x.eb_height(game, cam.x, cam.z)); cam.y = cam.y === undefined ? y : cam.y + (y - cam.y) * .08;
  const pt = PITCH - clamp((40 - cam.d) / 40, 0, 1) * .28;
  cam.fov = FOV; cam.at = [cam.x, cam.y + .6, cam.z]; const back = Math.cos(pt) * cam.d, s = Math.sin(cam.yaw), c = Math.cos(cam.yaw); cam.eye = [cam.x + s * back, cam.at[1] + Math.sin(pt) * cam.d, cam.z + c * back];
  cam.axes = painter.look(cam.eye, cam.at, [0, 1, 0]); cam.view = painter.mul(painter.lens(FOV, screenW / screenH, 2, 260), cam.axes.m);
  let [x0, z0, x1, z1] = [1e9, 1e9, -1e9, -1e9], wide = 0, deep = 0; cam.corners = [];
  for (const [sx, sy] of [[0, 0], [screenW, 0], [screenW, screenH], [0, screenH]]) { const r = ray(sx, sy), t = (r[1] - cam.y) / -r[4], px = r[0] + r[3] * t, pz = r[2] + r[5] * t; cam.corners.push([px, pz]); const ax = px - cam.x, az = pz - cam.z; wide = Math.max(wide, Math.abs(c * ax - s * az)); deep = Math.max(deep, Math.abs(s * ax + c * az)); x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz); }
  cam.box = [x0, z0, x1, z1]; cam.reach = Math.max(wide * 2, deep * 1.7) * .56 + 4;
}
function ray(px, py) {
  const { x: X, y: Y, z: Z } = cam.axes, t = Math.tan(FOV / 2), a = (px / screenW * 2 - 1) * t * screenW / screenH, b = (1 - py / screenH * 2) * t;
  return [...cam.eye, ...unit([X[0] * a + Y[0] * b - Z[0], X[1] * a + Y[1] * b - Z[1], X[2] * a + Y[2] * b - Z[2]])];
}
// A little low, so the spot sits clear of the panels.
function lookAt(px, pz) { if (px >= 0) { cam.x = px; cam.z = pz; slide(0, cam.want * .09); } }

// ---------- hearing ----------
function hear(c) {
  if (!sound || !playing) return;
  for (let i = 0; i < c.length; i += 4) {
    const [id, px, pz, loud] = [c[i], c[i + 1], c[i + 2], c[i + 3]];
    if (px < 0) { sound.play(id, loud); continue; }
    const ax = (px - cam.x) / (cam.d * .5), az = (pz - cam.z) / (cam.d * .5), far = Math.hypot(ax, az), dx = ax * Math.cos(cam.yaw) - az * Math.sin(cam.yaw);
    sound.play(id, loud * (1.25 - cam.d / 150) / (1 + far * far * 1.6), dx * .8);
  }
}
let mood = 0, moodAt = -99;
function score() {
  if (!sound || !panel || over) return; const war = panel.war;
  if (war > .9 && mood !== 3) { mood = 3; moodAt = clock; } else if (!(mood === 3 && (war > .3 || clock - moodAt < 18))) mood = panel.night > .5 ? 2 : 1;
  sound.music(mood);
}

// ---------- the panels ----------
const show = (el, v) => { if (el.textContent !== v) el.textContent = v; };
const GLYPH = { // powers, arts and commands, drawn on a 24 by 24 field
  70: 'M4 20 18 5l2-1-1 2L5 21ZM7 14l4 4M4 20l-1 1M15 12c3 2 3 5 1 7-2-1-3-4-1-7Z', 71: 'M12 3c3 2 5 2 8 2 0 8-2 13-8 16C6 18 4 13 4 5c3 0 5 0 8-2ZM12 7v10M8 11h8', 72: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11ZM9 14a3 3 0 0 0 3 3',
  73: 'M5 9a4 4 0 0 1 5-4 5 5 0 0 1 9 3 3 3 0 0 1-1 5H7a3 3 0 0 1-2-4ZM8 16l-1 4M12 16l-1 5M16 16l-1 4', 74: 'M7 11a5 5 0 1 1 10 0v3h-2v3H9v-3H7ZM10 10v1M14 10v1M12 13v1M4 21h16M6 18l-2 3M18 18l2 3', 75: 'M12 9l-1-3-1 2-3-2c-2 0-4 3-5 7 3-1 4 0 5 2 1-1 2-1 3 0l2 4 2-4c1-1 2-1 3 0 1-2 2-3 5-2-1-4-3-7-5-7l-3 2-1-2Z',
  80: 'M6 6l12 12M18 6 6 18', 81: 'M4 20h16M6 20V10l3 2V7l3 3 3-5v6l3-2v11M10 20v-4h4v4', 88: 'M5 4v17M5 5h13l-3 3.500 3 3.500H5M10 17h.01M14 17h.01M18 17h.01M10 21h.01M14 21h.01M18 21h.01', 87: 'M20 6a5 5 0 0 1-7 6L6 20l-3-3 8-7a5 5 0 0 1 6-7l-3 3 1 3 3 1Z', 82: 'M4 4l11 11M20 4 9 15M6 13l5 5M18 13l-5 5M4 20l4-4M20 20l-4-4', 85: 'M4 20v-7l5-4 5 4v7ZM8 20v-3h2v3M13 5h7M17 2l3 3-3 3', 86: 'M19 12a7 7 0 1 1-2-5M17 3v4h-4', 83: 'M8 12V6a1.500 1.500 0 0 1 3 0v4M11 10V4.500a1.500 1.500 0 0 1 3 0V11M14 11V6a1.500 1.500 0 0 1 3 0v8c0 4-2 7-6 7-3 0-4-2-7-7 1-2 3-1 4 1', 84: 'M12 3c3 2 5 2 8 2 0 8-2 13-8 16C6 18 4 13 4 5c3 0 5 0 8-2Z',
};
function picture(icon) { if (faces[icon]) { const c = document.createElement('canvas'); c.width = c.height = 128; c.getContext('2d').drawImage(faces[icon], 0, 0, 128, 128); return c; } const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24"><path d="${GLYPH[icon]}"/></svg>`; return t.content.firstChild; }

let deckKey = '', cardKey = '', faceKey = -1, tipFor = null; const deck = [];
function readPanel() {
  const cap = 65536, p = lend('panel', cap), n = x.eb_panel(game, p, cap); if (!n) return;
  const q = panel = JSON.parse(new TextDecoder().decode(bytes(p, n).slice()));
  for (const m of q.notes) note(m);
  show($('gold'), '' + q.gold); show($('wood'), '' + q.wood); show($('blood'), '' + q.blood); show($('pop'), q.pop + ' / ' + q.room); $('popbox').classList.toggle('short', q.pop >= q.room);
  show($('daytext'), `${q.night > .5 ? 'Night' : 'Day'} ${q.day}, ${q.lands} of 16 lands`); dial(q);
  const riv = $('rivals'); if (riv.children.length !== 3) riv.replaceChildren(...q.rivals.map(r => { const s = document.createElement('span'); s.innerHTML = `<i style="background:${['', '#5a86dc', '#7eb35a', '#e08a34'][r.side]}"></i><em></em><b></b>`; s.children[1].textContent = r.name; return s; }));
  q.rivals.forEach((r, i) => { show(riv.children[i].children[2], '' + r.lands); riv.children[i].classList.toggle('fallen', r.fallen); });
  const lord = $('lord'); lord.querySelector('u').style.width = q.lord * 100 + '%'; show(lord.querySelector('span'), q.lord > 0 ? 'The Lord' : `Rises in ${Math.ceil(q.lord_wait)} s`); lord.querySelector('canvas').style.filter = q.lord > 0 ? '' : 'grayscale(1) brightness(.5)';
  $('idle').hidden = !q.idle; show($('idle').querySelector('b'), '' + q.idle); show($('idle').querySelector('span'), q.idle === 1 ? 'idle thrall' : 'idle thralls');
  goals(q); bands(q); card(q); buttons(q); show($('land'), q.land);
  show($('hint'), ['', 'Click to build. R turns it, Shift keeps placing, right-click cancels.', 'Click a place. Right-click cancels.', 'Click where to attack. Right-click cancels.', 'Click the new place. R turns it. Right-click cancels.'][q.mode]);
  if (!$('plans').hidden) { if (q.icon === UNITS && q.owner === 0) readPlans(); else togglePlans(false); }
  if (q.over && !over) finish(q);
}
let rosterKey = '';
function readRoster() {
  const cap = 65536, p = lend('roster', cap), n = x.eb_roster(game, p, cap); if (!n || n > cap) return;
  const q = JSON.parse(new TextDecoder().decode(bytes(p, n).slice())), key = q.rows.map(r => r.icon + r.name + r.doing).join('|'), box = $('rows');
  show($('rostercount'), `${q.pop} of ${q.room}`);
  if (key !== rosterKey) {
    rosterKey = key; const held = box.contains(document.activeElement) ? [...box.children].indexOf(document.activeElement) : -1;
    box.replaceChildren(...q.rows.map((r, i) => {
      const e = document.createElement('button'); e.append(picture(r.icon)); e.insertAdjacentHTML('beforeend', '<b></b><span></span><em></em><small></small><i><u></u></i>'); e.className = 't' + r.tone;
      e.onclick = () => { const p = lend('spot', 8); x.eb_roster_pick(game, i, p, 2); const [a, b] = floats(p, 2); lookAt(a, b); reads = 0; }; return e;
    })); if (held >= 0) box.children[Math.min(held, box.children.length - 1)]?.focus();
  }
  q.rows.forEach((r, i) => { const e = box.children[i]; show(e.querySelector('b'), '' + r.n); show(e.querySelector('span'), r.name); show(e.querySelector('em'), r.doing); show(e.querySelector('small'), r.land || 'Several lands'); e.querySelector('u').style.width = r.hp * 100 + '%'; });
}
function toggleRoster(on = $('roster').hidden) { if (on) $('plans').hidden = true; $('roster').hidden = !on; $('followers').classList.toggle('on', on); rosterKey = ''; if (on) readRoster(); }
// ---------- formations, in the Citadel ----------
const act = code => { if (code === 508) togglePlans(); else x.eb_press(game, code); };
const KINDS = ['Thrall', 'Ghoul', 'Revenant', 'Blood Knight', 'Sorceress', 'Gargoyle']; let planKey = '';
function togglePlans(on = $('plans').hidden) { $('plans').hidden = !on; planKey = ''; if (on) { toggleRoster(false); readPlans(); } }
function change(what, i, kind = 0, n = 0) { x.eb_plan(game, what, i, kind, n); reads = 0; readPlans(); }
function readPlans() {
  const cap = 32768, p = lend('plans', cap), n = x.eb_plans(game, p, cap); if (!n || n > cap) return;
  const q = JSON.parse(new TextDecoder().decode(bytes(p, n).slice())), key = q.plans.length + '/' + q.coming.length, list = $('planlist'), going = $('coming');
  if (key !== planKey) {
    planKey = key;
    list.replaceChildren(...q.plans.map((_, i) => {
      const e = document.createElement('li'), name = document.createElement('input'), kinds = document.createElement('div'), foot = document.createElement('div'), cost = document.createElement('p'), call = document.createElement('button'), drop = document.createElement('button');
      name.type = 'text'; name.maxLength = 20; name.setAttribute('aria-label', 'Name of the formation');
      name.oninput = () => { const b = new TextEncoder().encode(name.value.trim() || 'Formation'), p = lend('name', 128); bytes(p, b.length).set(b); x.eb_plan_name(game, i, p, b.length); }; name.onkeydown = v => { if (v.key === 'Enter') { name.blur(); view.focus(); } };
      kinds.className = 'kinds'; kinds.append(...KINDS.map((k, j) => {
        const d = document.createElement('div'), less = document.createElement('button'), more = document.createElement('button'), c = document.createElement('b'); d.title = k; d.append(picture(j), less, c, more); less.textContent = '\u2212'; more.textContent = '+'; less.setAttribute('aria-label', 'One fewer: ' + k); more.setAttribute('aria-label', 'One more: ' + k);
        const by = s => v => change(2, i, j, Math.max(0, +c.textContent + s * (v.shiftKey ? 5 : 1))); less.onclick = by(-1); more.onclick = by(1); return d;
      }));
      foot.className = 'foot'; cost.className = 'cost'; call.className = 'grand'; call.textContent = 'Muster'; call.onclick = () => change(3, i); drop.className = 'plain'; drop.textContent = 'Remove'; drop.onclick = () => change(1, i); foot.append(cost, drop, call); e.append(name, kinds, foot); return e;
    }));
    going.replaceChildren(...q.coming.map((_, i) => { const e = document.createElement('li'), b = document.createElement('button'); e.append(document.createElement('span'), document.createElement('small'), b); b.className = 'plain'; b.textContent = 'Call off the rest'; b.title = 'Refunds everyone who is not in training yet'; b.onclick = () => change(4, i); return e; }));
  }
  q.plans.forEach((d, i) => {
    const e = list.children[i], name = e.firstChild, w = d.need; if (document.activeElement !== name && name.value !== d.name) name.value = d.name;
    d.n.forEach((c, j) => { const k = e.children[1].children[j]; show(k.querySelector('b'), '' + c); k.classList.toggle('none', !c); });
    const empty = d.n.every(c => !c), price = [['gold', w.gold, panel.gold], ['wood', w.wood, panel.wood], ['blood', w.blood, panel.blood]].filter(c => c[1]);
    const html = empty ? 'Add someone with +.' : price.map(([k, n, have]) => `<span class="${have < n ? 'short' : ''}"><i class="coin ${k}"></i>${n}</span>`).join('') + `<span class="${w.room ? '' : 'short'}"><i class="coin pop"></i>${w.pop}</span>` + (w.hall ? '' : '<span class="short">Needs a Hall of Blood</span>') + (w.sanctum ? '' : '<span class="short">Needs a Sanctum</span>');
    const cost = e.querySelector('.cost'); if (cost.dataset.html !== html) { cost.dataset.html = html; cost.innerHTML = html; } const call = e.querySelector('.grand'); call.disabled = !w.ok; call.title = w.ok || empty ? '' : 'What is missing is shown in red';
  });
  q.coming.forEach((m, i) => { const e = going.children[i]; show(e.children[0], `${m.name}${m.group ? `, group ${m.group}` : ''}: ${m.come} of ${m.size}`); show(e.children[1], m.waits || 'In training'); e.children[2].hidden = !m.left; });
  $('mustering').hidden = !q.coming.length; $('planmore').hidden = !q.more;
}
function dial(q) {
  const g = $('dial').getContext('2d'), a = q.clock < .55 ? q.clock / .55 : (q.clock - .55) / .45, night = q.night > .5; g.clearRect(0, 0, 96, 48);
  g.strokeStyle = '#6b5238'; g.lineWidth = 1.5; g.beginPath(); g.arc(48, 46, 38, Math.PI, 0); g.stroke(); const t = Math.PI * (1 + a), px = 48 + Math.cos(t) * 38, py = 46 + Math.sin(t) * 38;
  g.fillStyle = night ? '#d9dfef' : '#f2b84a'; g.beginPath(); g.arc(px, clamp(py, 8, 40), 7, 0, 7); g.fill(); if (night) { g.fillStyle = '#120c0c'; g.beginPath(); g.arc(px + 3.5, clamp(py, 8, 40) - 2, 6, 0, 7); g.fill(); }
}
function goals(q) { // the first two still open, and whatever was just done
  const open = q.goals.filter(g => !g.done).slice(0, 2), key = open.map(g => g.text).join('|'), el = $('goals'); if (el.dataset.seen === key) return; el.dataset.seen = key;
  el.replaceChildren(...open.map(g => { const l = document.createElement('li'); l.textContent = g.text; return l; }));
}
let bandKey = '';
function bands(q) { // the kept groups, and a place to keep what is chosen now
  const key = q.bands.map(b => b.n + ':' + b.icon).join() + '+' + q.free, box = $('bands');
  if (key !== bandKey) {
    bandKey = key;
    box.replaceChildren(...q.bands.map(b => {
      const e = document.createElement('button'); e.append(picture(b.icon)); e.insertAdjacentHTML('beforeend', `<kbd>${b.n}</kbd><b></b><u></u>`);
      e.title = `Group ${b.n}: click to select, double click to go there, Shift + click to replace it with what is selected, right click to disband`;
      e.onclick = v => { if (v.shiftKey || v.ctrlKey) keepGroup(b.n); else { recall(b.n); if (v.detail > 1) centre(); } view.focus(); };
      e.oncontextmenu = v => { v.preventDefault(); x.eb_press(game, 700 + b.n); reads = 0; note({ text: `Group ${b.n} disbanded.`, tone: 0, x: -1 }); view.focus(); }; return e;
    }));
    if (q.free) { const e = document.createElement('button'), n = q.free; e.className = 'new'; e.innerHTML = `<kbd>${n}</kbd>+`; e.title = `Keep what is selected as group ${n} ${n < 10 ? ` (Shift + ${n})` : ''}`; e.setAttribute('aria-label', e.title); e.onclick = () => { keepGroup(n); view.focus(); }; box.append(e); }
    // Words keep clear of a second row.
    $('notes').style.bottom = 252 + Math.max(0, box.offsetHeight - 52) + 'px';
  }
  q.bands.forEach((b, i) => { const e = box.children[i]; show(e.querySelector('b'), '' + b.count); e.querySelector('u').style.width = b.hp * 100 + '%'; e.classList.toggle('on', b.on); e.classList.toggle('hot', b.hot); e.setAttribute('aria-label', `Group ${b.n}, ${b.count} followers${b.hot ? ', fighting' : ''}`); });
}
function keepGroup(n) { x.eb_group(game, n, true); reads = 0; readPanel(); note({ text: panel.bands.some(b => b.n === n) ? `Group ${n} kept.` : `Group ${n} is empty.`, tone: 0, x: -1 }); }
function tile(kind, extra) { const d = document.createElement('div'); d.append(picture(kind)); if (extra) { const b = document.createElement('b'); b.textContent = extra; d.append(b); } return d; }
function card(q) {
  const c = $('card'); c.classList.toggle('empty', !q.title); if (!q.title) return;
  const many = q.party.length > 0, icon = many ? q.party[0].kind : q.icon; if (icon !== faceKey) { faceKey = icon; $('face').getContext('2d').drawImage(faces[icon], 0, 0); }
  show($('title'), q.title); $('title').classList.toggle('foe', !many && q.owner > 0 && q.owner < 7);
  $('life').hidden = many || !q.most; if (q.most) { $('life').firstChild.style.width = q.hp / q.most * 100 + '%'; show($('life').lastChild, `${Math.ceil(q.hp)} / ${q.most}`); }
  show($('stats'), many ? '' : q.facts); const busy = q.building < 1 || q.queue.length > 0; show($('about'), many || q.queue.length ? '' : q.building < 1 ? `Being built, ${Math.floor(q.building * 100)}% done` : q.about);
  $('work').hidden = !busy; if (busy) $('work').firstChild.style.width = (q.building < 1 ? q.building : q.progress) * 100 + '%';
  const key = many ? 'p' + q.party.map(p => p.kind + ':' + p.n) : 'q' + q.queue.join(), box = $('queue');
  if (key !== cardKey) { cardKey = key; box.classList.toggle('big', many); box.replaceChildren(...(many ? q.party.map(p => { const d = tile(p.kind, p.n); d.append(document.createElement('u')); d.onclick = () => x.eb_only(game, p.kind); return d; }) : q.queue.map(k => { const d = tile(k); d.onclick = () => x.eb_press(game, 503); return d; }))); }
  if (many) q.party.forEach((p, i) => { box.children[i].querySelector('u').style.width = p.hp * 100 + '%'; });
}
function buttons(q) {
  const key = q.buttons.map(b => b.code).join(); $('deck').style.visibility = q.buttons.length ? '' : 'hidden';
  if (key !== deckKey) {
    deckKey = key; tipFor = null; $('tip').hidden = true; deck.length = 0;
    $('deck').replaceChildren(...q.buttons.map((b, i) => { const e = document.createElement('button'); e.append(picture(b.icon)); e.insertAdjacentHTML('beforeend', '<kbd></kbd><span class="pips"></span><span class="wait" hidden></span>'); e.querySelector('kbd').textContent = b.key === 'Delete' ? 'Del' : b.key; e.setAttribute('aria-label', b.name);
      e.onclick = () => { act(b.code); reads = 0; $('view').focus(); }; e.onmouseenter = () => { tipFor = i; tip(); }; e.onmouseleave = () => { tipFor = null; $('tip').hidden = true; }; deck.push(e); return e; }));
  }
  q.buttons.forEach((b, i) => { const e = deck[i], w = e.querySelector('.wait'); e.classList.toggle('no', !b.ok); e.classList.toggle('on', q.mode === 3 && b.code === 500); w.hidden = b.wait <= 0; if (b.wait > 0) { w.style.setProperty('--p', b.wait / b.full * 100 + '%'); show(w, '' + Math.ceil(b.wait)); } show(e.querySelector('.pips'), 'I'.repeat(b.level)); });
  if (tipFor !== null) tip();
}
function tip() {
  const b = panel?.buttons[tipFor]; if (!b) return; const t = $('tip'), cost = [['gold', b.gold, panel.gold], ['wood', b.wood, panel.wood], ['blood', b.blood, panel.blood]].filter(c => c[1]);
  const html = `<h3>${b.name}<kbd>${b.key}</kbd></h3>${cost.length ? `<p class="cost">${cost.map(([k, n, have]) => `<span class="${have < n ? 'short' : ''}"><i class="coin ${k}"></i>${n}</span>`).join('')}</p>` : ''}<p>${b.text}</p>`;
  if (t.dataset.html !== html) { t.dataset.html = html; t.innerHTML = html; } t.hidden = false;
}
function note(m) {
  if (m.x >= 0 && m.tone === 2) alarm = [m.x, m.z];
  const box = $('notes'), same = [...box.children].find(p => p.textContent === m.text); if (same) same.remove();
  const p = document.createElement('p'); p.textContent = m.text; p.className = 't' + m.tone; if (m.x >= 0) { p.classList.add('far'); p.onclick = () => lookAt(m.x, m.z); }
  box.append(p); while (box.children.length > 4) box.firstChild.remove(); setTimeout(() => { p.style.opacity = 0; setTimeout(() => p.remove(), 900); }, m.tone === 1 ? 2600 : 6500);
}
const chartCanvas = document.createElement('canvas'); chartCanvas.width = chartCanvas.height = SIZE;
function drawMap() {
  const n = SIZE * SIZE * 4, p = lend('chart', n); x.eb_chart(game, p, n); chartCanvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(x.memory.buffer, p, n).slice(), SIZE), 0, 0);
  const g = $('map').getContext('2d'); g.imageSmoothingEnabled = true; g.drawImage(chartCanvas, 0, 0, 384, 384);
  g.strokeStyle = '#f3e6cc'; g.lineWidth = 2; g.beginPath(); cam.corners.forEach(([a, b], i) => g[i ? 'lineTo' : 'moveTo'](a * 2, b * 2)); g.closePath(); g.stroke();
  const pin = $('north').firstElementChild; pin.style.transform = `rotate(${cam.yaw}rad)`;
  if (alarm && clock % 1 < .5) { g.strokeStyle = '#ff4a3a'; g.beginPath(); g.arc(alarm[0] * 2, alarm[1] * 2, 12, 0, 7); g.stroke(); }
}
function finish(q) {
  over = q.over; forget('auto-' + war); const won = over === 1; sound?.music(won ? 4 : 5); $('endtitle').textContent = won ? 'The Empire of Blood' : 'The Citadel has fallen';
  $('endtext').textContent = won ? 'All sixteen lands kneel, and the night belongs to you.' : 'Dawn finds nothing in Nocturne but cold stone.';
  const f = [['Time', `${Math.floor(q.seconds / 60)} min ${q.seconds % 60} s`], ['Slain', q.kills], ['Lost', q.losses], ['Lands held', `${q.lands} of 16`]]; $('endfacts').replaceChildren(...f.flatMap(([a, b]) => { const t = document.createElement('dt'), d = document.createElement('dd'); t.textContent = a; d.textContent = b; return [t, d]; }));
  setTimeout(() => { if (over) $('end').hidden = false; }, won ? 1500 : 3500);
}

// ---------- pointer ----------
const CURSOR = ['default', 'pointer', 'attack', 'dig', 'mend', 'crosshair', 'not-allowed'];
const art = (d, colour, hx, hy) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke="#000" stroke-width="4.500"/><path d="${d}" stroke="${colour}" stroke-width="2"/></svg>`)}") ${hx} ${hy}, auto`;
CURSOR[2] = art('M4 4l13 13M4 4v3l11 11M4 4h3l11 11M13 19l6-6M17 17l4 4', '#ff6a5a', 4, 4); CURSOR[3] = art('M4 9c4-5 10-6 16-4M11 5l3 3-9 12-3-2Z', '#f1cf83', 8, 8); CURSOR[4] = art('M4 8l5-5 5 3-2 2-1-1-2 2 11 10-3 3L7 11l-1 1Z', '#f1cf83', 6, 6);
let cursorNow = -1; function cursor(n) { if (n !== cursorNow) { cursorNow = n; $('view').style.cursor = CURSOR[n]; } }
const view = $('view');
addEventListener('mousemove', e => {
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.inside = true; mouse.on = e.target === view;
  if (mouse.pan) { const k = cam.d * 2 * Math.tan(FOV / 2) / screenH; if (mouse.spin || e.altKey || e.shiftKey) cam.turn -= (e.clientX - mouse.pan[0]) * .006; else slide((mouse.pan[0] - e.clientX) * k, (mouse.pan[1] - e.clientY) * k * 1.28); mouse.pan = [e.clientX, e.clientY]; }
  if (mouse.down) { const [a, b] = mouse.down, far = Math.hypot(e.clientX - a, e.clientY - b) > 6; if (far) mouse.drag = true; const s = $('box'); s.hidden = !mouse.drag; if (mouse.drag) Object.assign(s.style, { left: Math.min(a, e.clientX) + 'px', top: Math.min(b, e.clientY) + 'px', width: Math.abs(e.clientX - a) + 'px', height: Math.abs(e.clientY - b) + 'px' }); }
});
document.addEventListener('mouseleave', () => { mouse.inside = false; mouse.on = false; });
view.addEventListener('mousedown', e => {
  if (!playing || paused) return; e.preventDefault(); view.focus(); mouse.x = e.clientX; mouse.y = e.clientY;
  if (e.button === 1) { mouse.pan = [e.clientX, e.clientY]; mouse.spin = e.altKey || e.shiftKey; return; }
  x.eb_hover(game, ...ray(e.clientX, e.clientY));
  if (e.button === 2) { x.eb_command(game); reads = 0; }
  if (e.button === 0) { if (x.eb_spend(game, e.shiftKey)) { reads = 0; return; } mouse.down = [e.clientX, e.clientY]; mouse.drag = false; }
});
addEventListener('mouseup', e => {
  if (e.button === 1) mouse.pan = null; if (e.button !== 0 || !mouse.down) return; const [a, b] = mouse.down; mouse.down = null; $('box').hidden = true; reads = 0; if (!game || !playing) return;
  if (mouse.drag) { const p = lendView(), nx = v => v / screenW * 2 - 1, ny = v => 1 - v / screenH * 2; x.eb_sweep(game, p, 16, nx(Math.min(a, e.clientX)), ny(Math.max(b, e.clientY)), nx(Math.max(a, e.clientX)), ny(Math.min(b, e.clientY)), e.shiftKey); return; }
  x.eb_choose(game, ...ray(a, b), e.shiftKey, e.detail > 1 || e.ctrlKey, lendView(), 16);
});
addEventListener('contextmenu', e => { if (playing) e.preventDefault(); });
view.addEventListener('wheel', e => { e.preventDefault(); if (playing && !paused) cam.want = clamp(cam.want * Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 100) * .0012), 24, 88); }, { passive: false });
const map = $('map'); let mapping = false;
const spot = e => { const r = map.getBoundingClientRect(), s = Math.min(r.width, r.height); return [clamp((e.clientX - r.left - (r.width - s) / 2) / s, 0, 1) * SIZE, clamp((e.clientY - r.top - (r.height - s) / 2) / s, 0, 1) * SIZE]; };
map.addEventListener('mousedown', e => { e.preventDefault(); const [a, b] = spot(e); if (e.button === 2) { x.eb_aim(game, a, b); x.eb_command(game); } else if (e.button === 0) { if (panel?.mode === 3) { x.eb_aim(game, a, b); x.eb_spend(game, false); } else { mapping = true; lookAt(a, b); } } });
addEventListener('mousemove', e => { if (mapping) lookAt(...spot(e)); }); addEventListener('mouseup', () => { mapping = false; });

// ---------- keys ----------
let lastGroup = [0, 0];
function recall(n) { x.eb_group(game, n, false); reads = 0; }
addEventListener('keydown', e => {
  sound?.wake(); const open = ['help', 'options', 'saves'].find(id => !$(id).hidden);
  if (e.target.type === 'text' && e.key !== 'Escape' && !((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's')) return;
  if (e.key === 'Escape') { if (open) { $(open).hidden = true; return; } if (!playing || over) return; if (!paused && !$('plans').hidden) { togglePlans(false); view.focus(); return; } if (!paused && panel?.mode) { x.eb_press(game, 600); reads = 0; } else pause(!paused); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (playing && !over && !e.repeat) saveNow(); return; }
  if (!playing || paused || open || !$('end').hidden) return;
  if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { keys.add('Shift' + e.key.slice(5)); e.preventDefault(); return; }
  if (e.key.startsWith('Arrow')) { keys.add(e.key); e.preventDefault(); return; }
  if (e.code === 'Comma' || e.code === 'Period') { keys.add(e.code); return; } if (e.key === 'Home') { spinBy(0); return; }
  const digit = /^Digit([1-9])$/.exec(e.code);
  if (digit) { const n = +digit[1]; e.preventDefault(); if (e.ctrlKey || e.shiftKey) keepGroup(n); else { recall(n); if (lastGroup[0] === n && e.timeStamp - lastGroup[1] < 400) centre(); lastGroup = [n, e.timeStamp]; } return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === ' ') { e.preventDefault(); if (alarm) lookAt(...alarm); return; }
  if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); if (!e.repeat) { toggleRoster(); view.focus(); } return; }
  if (e.repeat) return; const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (k === 'P') { pause(true); return; }
  if (k === 'Q') { recall(0); if (lastGroup[0] === 'Q' && e.timeStamp - lastGroup[1] < 400) centre(); lastGroup = ['Q', e.timeStamp]; return; }
  if (k === 'W') { recall(101); centre(); return; } if (k === 'E') { recall(100); return; }
  const b = panel?.buttons.find(b => b.key === k || k === 'Backspace' && b.key === 'Delete'); if (b) { act(b.code); reads = 0; }
});
// Alt alone would open the browser's menu and end a drag that turns the view.
for (const kind of ['keydown', 'keyup']) addEventListener(kind, e => { if (e.key === 'Alt' && playing) e.preventDefault(); });
addEventListener('keyup', e => { keys.delete(e.key); keys.delete(e.code); if (e.key.startsWith('Arrow') || e.key === 'Shift') { keys.delete('ShiftLeft'); keys.delete('ShiftRight'); } }); addEventListener('blur', () => { keys.clear(); mouse.down = mouse.pan = null; $('box').hidden = true; });
function centre() { const a = x.eb_middle(game, 0); if (a >= 0) lookAt(a, x.eb_middle(game, 1)); }

// ---------- saves ----------
// Kept in the browser: a list of what there is under one key, each game under its own.
const SHELF = 'empire-of-blood-saves', LEVELS = ['Drowsy', 'Watchful', 'Merciless'], WARS = 3; let war = '', savedAt = 0;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
/** What is saved, newest first. */
function index() { try { const l = JSON.parse(localStorage.getItem(SHELF) || '[]'); return Array.isArray(l) ? l.filter(m => m && typeof m.id === 'string').sort((a, b) => b.at - a.at) : []; } catch { return []; } }
const body = id => { try { return localStorage.getItem(SHELF + ':' + id); } catch { return null; } };
/** Put one game on the shelf. Throws when the browser has no room or keeps nothing. */
function shelve(meta, text) {
  const key = SHELF + ':' + meta.id, old = localStorage.getItem(key);
  try { localStorage.setItem(key, text); localStorage.setItem(SHELF, JSON.stringify([meta, ...index().filter(m => m.id !== meta.id)])); }
  catch (e) { if (old === null) localStorage.removeItem(key); else localStorage.setItem(key, old); throw e; }
}
function forget(id) { try { localStorage.setItem(SHELF, JSON.stringify(index().filter(m => m.id !== id))); localStorage.removeItem(SHELF + ':' + id); } catch { /* nothing is kept here */ } }
function gameText() {
  let cap = 1 << 20, p = lend('save', cap), n = x.eb_save(game, p, cap);
  if (n > cap) { cap = n + 65536; p = lend('save', cap); n = x.eb_save(game, p, cap); }
  return new TextDecoder().decode(bytes(p, n).slice());
}
const standing = (id, auto) => ({ id, war, auto, at: Date.now(), level: x.eb_stand(game, 0), seconds: x.eb_stand(game, 1), lands: x.eb_stand(game, 2), look: [cam.x, cam.z, cam.want, cam.turn].map(v => +v.toFixed(3)) });
let warned = false;
function autosave() {
  savedAt = clock;
  try { shelve(standing('auto-' + war, true), gameText()); index().filter(m => m.auto).slice(WARS).forEach(m => forget(m.id)); warned = false; return true; }
  catch (e) { console.warn('not saved:', e); if (!warned) note({ text: 'The browser could not keep an autosave. Save to a file instead.', tone: 1, x: -1 }); warned = true; return false; }
}
function saveNow() {
  let text = 'Saved.', ok = true; try { shelve(standing(newId(), false), gameText()); savedAt = clock; } catch (e) { ok = false; console.warn('not saved:', e); text = 'The browser has no room for another save. Delete some, or save to a file.'; }
  note({ text, tone: ok ? 0 : 1, x: -1 }); tell(text); if (!$('saves').hidden) shelf(); return ok;
}
/** Read a game from its text and play it. False when it cannot be read. */
function resume(text, meta) {
  let made = 0; const b = new TextEncoder().encode(text);
  try { const p = lend('load', b.length); bytes(p, b.length).set(b); made = x.eb_load(shop, p, b.length); } catch (e) { console.warn('not loaded:', e); }
  if (!made) return false;
  enter(made); war = typeof meta.war === 'string' ? meta.war : newId(); play();
  const l = meta.look; if (Array.isArray(l) && l.length === 4 && l.every(Number.isFinite)) { cam.x = l[0]; cam.z = l[1]; cam.want = clamp(l[2], 24, 88); cam.d = cam.want + 8; cam.yaw = cam.turn = l[3]; }
  if (x.eb_stand(game, 3)) { over = 0; readPanel(); }
  return true;
}
function open(id) {
  const meta = index().find(m => m.id === id), text = body(id);
  if (playing && !over && meta?.war !== war) autosave();
  if (!meta || text === null || !resume(text, meta)) { tell('This save cannot be read.'); return; }
  sound?.wake(); note({ text: 'The war goes on.', tone: 0, x: -1 });
}
const span = s => s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor(s / 60) % 60} min` : `${Math.floor(s / 60)} min`;
function tell(text) { show($('savetext'), text); }
function shelf() {
  const list = index(), row = (text, does, name) => { const b = document.createElement('button'); b.className = 'plain'; b.textContent = text; b.setAttribute('aria-label', `${text}: ${name}`); b.onclick = () => does(b); return b; };
  $('savenow').hidden = !playing || !!over; $('backup').hidden = !list.length; $('nosaves').hidden = !!list.length;
  $('savelist').replaceChildren(...list.map(m => {
    const e = document.createElement('li'), t = document.createElement('div'), s = document.createElement('small'), name = `${m.auto ? 'Autosave' : 'Save'}, ${new Date(m.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`;
    t.textContent = name; s.textContent = `${LEVELS[m.level] || 'Unknown'} rivals, ${m.lands} of 16 lands, ${span(m.seconds)} in`; t.append(s);
    e.append(t, row('Load', () => open(m.id), name), row('To file', () => toFile([m]), name), row('Delete', b => { if (b.dataset.sure) { forget(m.id); tell('Deleted.'); shelf(); shelfButtons(); } else { b.dataset.sure = 1; b.textContent = 'Really delete?'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Delete'; }, 4000); } }, name));
    return e;
  }));
}
for (const e of document.querySelectorAll('.version')) e.textContent = `Version ${GAME_VERSION}`;
const shelfButtons = () => { $('continue').hidden = $('loads').hidden = !index().length; };
function openSaves() { tell(''); shelf(); $('saves').hidden = false; }
/** Hand saves over as one file, to keep anywhere. */
function toFile(list) {
  const saves = list.map(m => ({ ...m, game: body(m.id) })).filter(s => s.game !== null); if (!saves.length) { tell('There is nothing to put in a file.'); return; }
  const d = new Date(), pad = n => String(n).padStart(2, '0'), a = document.createElement('a'), url = URL.createObjectURL(new Blob([JSON.stringify({ kind: SHELF, version: 1, saves })], { type: 'application/json' }));
  a.href = url; a.download = `empire-of-blood-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  tell(saves.length === 1 ? 'One save written to a file.' : `${saves.length} saves written to a file.`);
}
/** Take saves back from a file. Nothing already here is overwritten. */
async function fromFile(file) {
  let list; try { const q = JSON.parse(await file.text()); if (q.kind !== SHELF || !Array.isArray(q.saves)) throw Error('another kind of file'); list = q.saves; } catch (e) { console.warn(e); tell('This is not a backup of Empire of Blood.'); return; }
  let added = 0, had = 0, bad = 0, full = false; const num = v => Number.isFinite(v) ? v : 0;
  for (const s of list) {
    if (!s || typeof s.game !== 'string' || typeof s.id !== 'string' || !/^[\w-]{1,40}$/.test(s.id)) { bad++; continue; }
    const b = new TextEncoder().encode(s.game); let made = 0; try { const p = lend('load', b.length); bytes(p, b.length).set(b); made = x.eb_load(shop, p, b.length); } catch (e) { console.warn(e); }
    if (!made) { bad++; continue; } x.eb_free(made);
    const all = index(), here = all.some(m => m.id === s.id); if (all.some(m => body(m.id) === s.game)) { had++; continue; }
    // A returning autosave becomes an ordinary save, so that no later autosave replaces it.
    const meta = { id: here || s.auto ? newId() : s.id, war: typeof s.war === 'string' ? s.war : newId(), auto: false, at: num(s.at) || Date.now(), level: num(s.level), seconds: num(s.seconds), lands: num(s.lands), look: Array.isArray(s.look) ? s.look.map(num) : [] };
    try { shelve(meta, s.game); added++; } catch (e) { console.warn(e); full = true; break; }
  }
  tell([added === 1 ? '1 save brought back.' : `${added} saves brought back.`, had && `${had} already here.`, bad && `${bad} could not be read.`, full && 'The browser has no room for the rest.'].filter(Boolean).join(' ')); shelf(); shelfButtons();
}

// ---------- sheets ----------
function closeUp() { toggleRoster(false); togglePlans(false); shelfButtons(); }
function pause(on) { paused = on; if (on && !over) autosave(); $('pause').hidden = !on; if (!on) view.focus(); else $('resume').focus(); }
function apply() { if (sound) { sound.volume.music = settings.music / 100; sound.volume.sfx = settings.sfx / 100; sound.levels(); } $('vol-music').value = settings.music; $('vol-sfx').value = settings.sfx; $('speed').value = settings.speed; $('speedtext').textContent = settings.speed + '%'; $('edge').checked = settings.edge; }
for (const [id, k] of [['vol-music', 'music'], ['vol-sfx', 'sfx'], ['speed', 'speed']]) $(id).oninput = e => { settings[k] = +e.target.value; apply(); keep(); if (k === 'sfx') sound?.play(4, .6); };
$('edge').onchange = e => { settings.edge = e.target.checked; keep(); };
$('begin').onclick = () => { sound?.wake(); start(+document.querySelector('[name=level]:checked').value); };
$('continue').onclick = () => { const l = index()[0]; if (l) { open(l.id); if (!playing) { openSaves(); tell('The latest save cannot be read.'); } } };
for (const id of ['loads', 'loads2']) $(id).onclick = openSaves; $('keepgame').onclick = () => { if (saveNow()) { openSaves(); tell('Saved.'); } else openSaves(); };
$('savenow').onclick = saveNow; $('backup').onclick = () => toFile(index()); $('restore').onclick = () => $('pickfile').click(); $('pickfile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await fromFile(f); };
$('menu').onclick = () => pause(true); $('resume').onclick = () => pause(false); $('quit').onclick = toTitle; $('again').onclick = toTitle; $('stay').onclick = () => { $('end').hidden = true; };
for (const id of ['howto', 'howto2']) $(id).onclick = () => { $('help').hidden = false; }; for (const id of ['opts', 'opts2']) $(id).onclick = () => { $('options').hidden = false; };
for (const b of document.querySelectorAll('.close')) b.onclick = () => { b.closest('.sheet').hidden = true; };
$('lord').onclick = () => { recall(0); centre(); view.focus(); }; $('spin-l').onclick = () => { spinBy(-1); view.focus(); }; $('spin-r').onclick = () => { spinBy(1); view.focus(); }; $('north').onclick = () => { spinBy(0); view.focus(); };
$('popbox').onclick = $('followers').onclick = () => { toggleRoster(); view.focus(); }; $('rosterclose').onclick = () => { toggleRoster(false); view.focus(); };
$('planclose').onclick = () => { togglePlans(false); view.focus(); }; $('planmore').onclick = () => { change(0, 0); const e = $('planlist').lastChild; e?.scrollIntoView({ block: 'end' }); e?.firstChild.select(); };
$('idle').onclick = () => { recall(101); centre(); view.focus(); };
addEventListener('pointerdown', () => sound?.wake()); addEventListener('visibilitychange', () => { if (document.hidden && playing && !paused && !over) pause(true); });
addEventListener('pagehide', () => { if (playing && !over && !paused) autosave(); });
load().catch(e => { console.error(e); $('loadtext').textContent = 'The game could not start: ' + e.message; });
