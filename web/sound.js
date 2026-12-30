'use strict';
// Plays what src/sound.blood and src/organ.blood make. A worker does the making.
const RATE = 32000;
function makeSound(wasm) {
  const work = `
    let x; const RATE = ${RATE};
    onmessage = async ({ data }) => {
      if (data.wasm) { x = (await WebAssembly.instantiate(data.wasm, {})).instance.exports; postMessage({ ready: true }); return; }
      const music = data.kind === 'music';
      const n = Math.floor((music ? x.eb_music_length(data.id) : x.eb_sound_length(data.id)) * RATE), parts = music ? 2 : 1;
      const p = x.blood_alloc(n * 4 * parts, 16) >>> 0;
      if (music) x.eb_music(data.id, RATE, p, n, p + n * 4, n); else x.eb_sound(data.id, RATE, p, n);
      const out = []; for (let i = 0; i < parts; i++) out.push(new Float32Array(x.memory.buffer, p + i * n * 4, n).slice());
      x.blood_free(p, n * 4 * parts);
      postMessage({ kind: data.kind, id: data.id, out }, out.map(o => o.buffer));
    };`;
  const S = { volume: { music: .7, sfx: .8 }, made: 0 };
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const master = ctx.createDynamicsCompressor(); master.threshold.value = -14; master.ratio.value = 5; master.attack.value = .004; master.release.value = .22;
  master.connect(ctx.destination); S.ctx = ctx; S.master = master;
  const bus = { music: ctx.createGain(), sfx: ctx.createGain() }; bus.music.connect(master); bus.sfx.connect(master);
  // A little of every blow rings on in the air.
  const hall = ctx.createConvolver(), wet = ctx.createGain(); wet.gain.value = .22;
  const ir = ctx.createBuffer(2, ctx.sampleRate * 1.8 | 0, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let soft = 0; for (let i = 0; i < d.length; i++) { const t = i / ctx.sampleRate; soft += (Math.random() * 2 - 1 - soft) * (.5 * Math.exp(-t * 1.6) + .06); d[i] = soft * Math.exp(-t * 3.4); } }
  hall.buffer = ir; bus.sfx.connect(hall); hall.connect(wet); wet.connect(master);

  const shots = [], tracks = [], asked = {}; let voices = 0; const last = {};
  const worker = new Worker(URL.createObjectURL(new Blob([work], { type: 'text/javascript' })));
  const ask = (kind, id) => { if (asked[kind + id]) return; asked[kind + id] = true; worker.postMessage({ kind, id }); };
  worker.onmessage = ({ data }) => {
    if (data.ready) { ask('music', 0); for (let i = 0; i < 37; i++) ask('sfx', i); for (const i of [1, 2, 3, 4, 5]) ask('music', i); return; }
    const b = ctx.createBuffer(data.out.length, data.out[0].length, RATE); data.out.forEach((o, i) => b.copyToChannel(o, i));
    (data.kind === 'music' ? tracks : shots)[data.id] = b; S.made++;
    if (data.kind === 'music' && data.id === wanted) { const w = wanted; wanted = -1; S.music(w); }
    if (data.id >= 35 && data.kind === 'sfx') air(data.id);
  };
  worker.postMessage({ wasm });

  let wanted = -1, now = null;
  /** Change to track `id` (-1 for silence), fading the old one out. */
  S.music = id => {
    if (id === wanted) return; wanted = id; S.playing = id; const t = ctx.currentTime;
    if (now) { const { gain, src } = now; gain.gain.cancelScheduledValues(t); gain.gain.setValueAtTime(gain.gain.value, t); gain.gain.linearRampToValueAtTime(0, t + 2.6); src.stop(t + 2.7); now = null; }
    if (id < 0 || !tracks[id]) return;
    const src = ctx.createBufferSource(), gain = ctx.createGain(); src.buffer = tracks[id]; src.loop = id < 4;
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(1, t + (id === 0 || id > 3 ? .05 : 2.2)); src.connect(gain); gain.connect(bus.music); src.start(); now = { src, gain };
  };
  const airs = {};
  function air(id) { const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = shots[id]; s.loop = true; g.gain.value = 0; s.connect(g); g.connect(bus.sfx); s.start(); airs[id] = g; }
  S.air = (playing, night) => { for (const id of [35, 36]) if (airs[id]) airs[id].gain.setTargetAtTime(playing ? (id === 36 ? night : 1 - night) * 1.6 : 0, ctx.currentTime, .8); };
  /** Play effect `id`: pan from -1 to 1. */
  S.play = (id, loud = 1, pan = 0) => {
    const b = shots[id]; if (!b || ctx.state !== 'running' || voices > 30 || loud < .02) return;
    const t = ctx.currentTime; if (last[id] && t - last[id] < .045) return; last[id] = t;
    const s = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner(); s.buffer = b; s.playbackRate.value = id < 4 || id > 22 && id !== 25 && id !== 26 ? 1 : .92 + Math.random() * .16;
    g.gain.value = loud; p.pan.value = Math.max(-1, Math.min(1, pan)) * .8; s.connect(g); g.connect(p); p.connect(bus.sfx); voices++; s.onended = () => voices--; s.start();
  };
  S.levels = () => { bus.music.gain.setTargetAtTime(S.volume.music ** 2 * 1.1, ctx.currentTime, .05); bus.sfx.gain.setTargetAtTime(S.volume.sfx ** 2 * 1.1, ctx.currentTime, .05); };
  S.wake = () => { if (ctx.state === 'suspended') ctx.resume(); };
  S.levels();
  return S;
}
