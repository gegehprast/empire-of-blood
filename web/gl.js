'use strict';
// Draws what src/scene.blood lays out. Holds no rules of the game.
const FLOATS = { inst: 16, mark: 12, spark: 12, bar: 8 };

function makePainter(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  if (!gl.getExtension('EXT_color_buffer_float')) return null;
  gl.getExtension('OES_texture_float_linear');

  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [kind, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(kind); gl.shaderSource(s, text); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error('shader: ' + gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error('link: ' + gl.getProgramInfoLog(p));
    const at = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(p, i); at[u.name.replace('[0]', '')] = gl.getUniformLocation(p, u.name); }
    return { p, at };
  }
  const P = {
    model: program(MODEL_VS(false), MODEL_FS), depth: program(MODEL_VS(true), DEPTH_FS),
    terrain: program(TERRAIN_VS, TERRAIN_FS), water: program(WATER_VS, WATER_FS),
    mark: program(DECAL_VS, DECAL_FS), spark: program(SPARK_VS, SPARK_FS), bar: program(BAR_VS, BAR_FS),
    down: program(FULL_VS, DOWN_FS), up: program(FULL_VS, UP_FS), final: program(FULL_VS, FINAL_FS),
  };

  // ---------- textures and targets ----------
  function texture(w, h, inside, format, type, data, smooth, wrap = gl.CLAMP_TO_EDGE) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, inside, w, h, 0, format, type, data);
    const f = smooth ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }
  const SHADOW = 3072;
  const shadowTex = texture(SHADOW, SHADOW, gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT, null, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  const shadowBuf = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuf);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0); gl.drawBuffers([gl.NONE]);

  const POSES = 1024;
  const boneTex = texture(60, POSES, gl.RGBA32F, gl.RGBA, gl.FLOAT, null, false);
  let screen = null;
  function resize(w, h) {
    if (screen && screen.w === w && screen.h === h) return;
    if (screen) { for (const t of screen.texes) gl.deleteTexture(t); for (const r of screen.bufs) gl.deleteRenderbuffer(r); for (const f of screen.frames) gl.deleteFramebuffer(f); }
    const s = screen = { w, h, texes: [], bufs: [], frames: [] };
    const frame = () => { const f = gl.createFramebuffer(); s.frames.push(f); gl.bindFramebuffer(gl.FRAMEBUFFER, f); return f; };
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    s.multi = frame();
    for (const [kind, at] of [[gl.RGBA16F, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
      const r = gl.createRenderbuffer(); s.bufs.push(r); gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, kind, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r);
    }
    const flat = (tw, th) => { const t = texture(tw, th, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null, true); s.texes.push(t); const f = frame(); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w: tw, h: th }; };
    s.colour = flat(w, h); s.bloom = [];
    for (let i = 1; i <= 6; i++) s.bloom.push(flat(Math.max(2, w >> i), Math.max(2, h >> i)));
  }

  // ---------- models ----------
  const STRIDE = 56, models = [];
  const instBuf = gl.createBuffer();
  function addModel(id, verts, ids) {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    for (const [i, n, o] of [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 2, 36], [4, 3, 44]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE, o); }
    const eb = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, eb); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ids, gl.STATIC_DRAW);
    for (let i = 5; i < 9; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null); models[id] = { vao, n: ids.length };
  }
  function drawModels(lists) {
    for (const [id, first, count] of lists) {
      const m = models[id]; if (!m || !count) continue;
      gl.bindVertexArray(m.vao); gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
      for (let i = 0; i < 4; i++) gl.vertexAttribPointer(5 + i, 4, gl.FLOAT, false, 64, first * 64 + i * 16);
      gl.drawElementsInstanced(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0, count);
    }
  }
  function flatKind(corners) { // instanced quads and grids: marks, sparks, bars
    const vao = gl.createVertexArray(), buf = gl.createBuffer(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    return { vao, buf, n: corners.length / 2 };
  }
  const square = n => { const v = []; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = x / n * 2 - 1, b = y / n * 2 - 1, d = 2 / n; v.push(a, b, a + d, b, a + d, b + d, a, b, a + d, b + d, a, b + d); } return v; };
  const flats = { mark: flatKind(square(10)), spark: flatKind(square(1)), bar: flatKind(square(1)) };
  for (const k in flats) {
    const f = flats[k]; gl.bindVertexArray(f.vao); gl.bindBuffer(gl.ARRAY_BUFFER, f.buf);
    for (let i = 0; i < FLOATS[k] / 4; i++) { gl.enableVertexAttribArray(1 + i); gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, FLOATS[k] * 4, i * 16); gl.vertexAttribDivisor(1 + i, 1); }
  }
  function drawFlat(k, data) {
    if (!data.length) return; const f = flats[k];
    gl.bindVertexArray(f.vao); gl.bindBuffer(gl.ARRAY_BUFFER, f.buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, f.n, data.length / FLOATS[k]);
  }

  // ---------- the land ----------
  let land = null;
  function setLand({ size, heights, splatA, splatB, lands }) {
    if (land) { for (const t of land.texes) gl.deleteTexture(t); gl.deleteVertexArray(land.vao); gl.deleteBuffer(land.vb); gl.deleteBuffer(land.eb); }
    const n = size + 1, l = land = { size };
    l.heights = texture(n, n, gl.R32F, gl.RED, gl.FLOAT, heights, false);
    l.splatA = texture(size, size, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, splatA, true);
    l.splatB = texture(size, size, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, splatB, true);
    l.lands = texture(size, size, gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, lands, false);
    l.fog = texture(size / 2, size / 2, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, new Uint8Array(size * size / 2), true);
    l.texes = [l.heights, l.splatA, l.splatB, l.lands, l.fog];
    l.vao = gl.createVertexArray(); gl.bindVertexArray(l.vao);
    const v = new Float32Array(n * n * 2), e = new Uint32Array(size * size * 6);
    for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++) { v[i++] = x; v[i++] = y; }
    for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++) { const a = y * n + x; e[i++] = a; e[i++] = a + 1; e[i++] = a + n; e[i++] = a + 1; e[i++] = a + n + 1; e[i++] = a + n; }
    l.vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, l.vb); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    l.eb = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, l.eb); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, e, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }
  function setFog(bytes) { gl.bindTexture(gl.TEXTURE_2D, land.fog); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, land.size / 2, land.size / 2, gl.RG, gl.UNSIGNED_BYTE, bytes); }
  function drawGrid(rows) { // only the rows and columns the camera can see
    const [x0, z0, x1, z1] = rows, s = land.size; gl.bindVertexArray(land.vao);
    for (let z = z0; z < z1; z++) gl.drawElements(gl.TRIANGLES, (x1 - x0) * 6, gl.UNSIGNED_INT, (z * s + x0) * 24);
  }

  // ---------- matrices ----------
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = a => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
  function look(eye, at, up) { const z = unit(sub(eye, at)), x = unit(cross(up, z)), y = cross(z, x); return { m: new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]), x, y, z }; }
  function lens(fov, aspect, near, far) { const f = 1 / Math.tan(fov / 2); return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]); }
  const boxLens = (r, near, far) => new Float32Array([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -2 / (far - near), 0, 0, 0, -(far + near) / (far - near), 1]);

  function bind(prog, u) {
    gl.useProgram(prog.p); let unit_ = 0;
    for (const k in u) {
      const at = prog.at[k]; if (at === undefined) continue; const v = u[k];
      if (v && v.tex) { gl.activeTexture(gl.TEXTURE0 + unit_); gl.bindTexture(gl.TEXTURE_2D, v.tex); gl.uniform1i(at, unit_++); }
      else if (v && v.int !== undefined) gl.uniform1i(at, v.int);
      else if (typeof v === 'number') gl.uniform1f(at, v);
      else if (v.length === 16 && !v.vec) gl.uniformMatrix4fv(at, false, v);
      else if (v.vec) { if (v.data.length) gl['uniform' + v.vec + 'fv'](at, v.data); }
      else gl['uniform' + v.length + 'fv'](at, v);
    }
  }

  /** cam: { eye, at, fov }, sky: { sun, sunCol, sky, ground, night }, f: arrays from the game. */
  function paint(cam, sky, f, time, plain = false) {
    const { w, h } = screen, aspect = w / h;
    const eye = look(cam.eye, cam.at, [0, 1, 0]), view = mul(lens(cam.fov, aspect, 2, 260), eye.m);
    const reach = cam.reach, sunUp = Math.abs(sky.sun[1]) > .98 ? [0, 0, 1] : [0, 1, 0];
    const lit = look([cam.at[0] + sky.sun[0] * 90, cam.at[1] + sky.sun[1] * 90, cam.at[2] + sky.sun[2] * 90], cam.at, sunUp);
    // Snap to whole texels, or shadows swim as the camera moves.
    const step = reach * 2 / SHADOW; lit.m[12] = Math.round(lit.m[12] / step) * step; lit.m[13] = Math.round(lit.m[13] / step) * step;
    const light = mul(boxLens(reach, 1, 200), lit.m);
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, f.inst, gl.STREAM_DRAW);
    if (f.poses.length) { gl.bindTexture(gl.TEXTURE_2D, boneTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 60, Math.min(POSES, f.poses.length / 240), gl.RGBA, gl.FLOAT, f.poses); }
    const U = {
      uView: view, uEye: cam.eye, uTime: time, uSize: land.size, uNight: sky.night, uSun: sky.sun, uSunCol: sky.sunCol, uSky: sky.sky, uGround: sky.ground,
      uFog: { tex: land.fog }, uLight: light, uShadow: { tex: shadowTex }, uTexel: 1 / SHADOW, uBones: { tex: boneTex },
      uLampAt: { vec: 4, data: f.lampAt }, uLampCol: { vec: 3, data: f.lampCol }, uLamps: { int: f.lampAt.length / 4 },
      uHeights: { tex: land.heights }, uSplatA: { tex: land.splatA }, uSplatB: { tex: land.splatB }, uLand: { tex: land.lands },
      uOwner: { vec: 4, data: f.owners }, uSpread: { vec: 1, data: f.spread }, uLevel: -.55, uRight: eye.x, uUp: eye.y, uPixel: [2 / w * (f.dpr || 1), 2 / h * (f.dpr || 1)],
    };
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true); gl.colorMask(true, true, true, true);
    // Shadows.
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuf); gl.viewport(0, 0, SHADOW, SHADOW); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.6, 3);
    bind(P.depth, { uView: light, uTime: time, uSize: U.uSize, uHeights: U.uHeights, uBones: U.uBones }); drawModels(f.lists.filter(l => l[0] !== 51));
    gl.disable(gl.POLYGON_OFFSET_FILL);
    // The scene.
    gl.bindFramebuffer(gl.FRAMEBUFFER, screen.multi); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, plain ? 0 : 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    bind(P.model, U); drawModels(f.lists);
    if (!plain) {
      bind(P.terrain, U); drawGrid(f.rows);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      bind(P.mark, U); drawFlat('mark', f.marks);
      bind(P.water, U); drawGrid(f.rows);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); bind(P.spark, U); drawFlat('spark', f.sparks);
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, screen.multi); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, screen.colour.f);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(null);
    // Bloom: down a chain of halves, then back up.
    let from = screen.colour; const full = (target, prog, u) => { gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.f : null); gl.viewport(0, 0, target ? target.w : canvas.width, target ? target.h : canvas.height); bind(prog, u); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    screen.bloom.forEach((b, i) => { full(b, P.down, { uTex: { tex: from.t }, uStep: [.5 / from.w, .5 / from.h], uCut: i ? 0 : 1.1 }); from = b; });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = screen.bloom.length - 1; i > 0; i--) { const b = screen.bloom[i]; full(screen.bloom[i - 1], P.up, { uTex: { tex: b.t }, uStep: [1 / b.w, 1 / b.h] }); }
    gl.disable(gl.BLEND);
    full(null, P.final, { uTex: { tex: screen.colour.t }, uBloom: { tex: screen.bloom[0].t }, uTime: time, uNight: sky.night, uExposure: sky.exposure || 1, uPlain: plain ? 1 : 0 });
    if (!plain && f.bars.length) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); bind(P.bar, U); drawFlat('bar', f.bars); gl.disable(gl.BLEND); }
    return { view, eye };
  }
  return { gl, addModel, setLand, setFog, resize, paint, look, lens, mul };
}
