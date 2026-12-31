// 3D brain on the GPU (WebGL2, no dependencies). The folded surface is a
// schematic drawn from maths, not a scan. Region centres are real coordinates.
import { theme } from './color.js?v=22';

// ------------------------------------------------------------------- shape
const P = new Uint8Array(512);
{ let s = 11; const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255]; }
function noise(x, y, z) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  x -= X; y -= Y; z -= Z;
  const f = (t) => t * t * t * (t * (t * 6 - 15) + 10), u = f(x), v = f(y), w = f(z);
  const g = (h, a, b, c) => { h &= 15; const p = h < 8 ? a : b, q = h < 4 ? b : h === 12 || h === 14 ? a : c; return (h & 1 ? -p : p) + (h & 2 ? -q : q); };
  const A = P[X & 255] + Y & 255, B = P[X + 1 & 255] + Y & 255, a = P[A] + Z & 255, b = P[A + 1 & 255] + Z & 255, c = P[B] + Z & 255, d = P[B + 1 & 255] + Z & 255;
  const l = (t, m, n) => m + t * (n - m);
  return l(w, l(v, l(u, g(P[a], x, y, z), g(P[c], x - 1, y, z)), l(u, g(P[b], x, y - 1, z), g(P[d], x - 1, y - 1, z))),
    l(v, l(u, g(P[a + 1], x, y, z - 1), g(P[c + 1], x - 1, y, z - 1)), l(u, g(P[b + 1], x, y - 1, z - 1), g(P[d + 1], x - 1, y - 1, z - 1))));
}
function icosphere(depth) {
  const t = (1 + Math.sqrt(5)) / 2, v = [], n = (a) => { const l = Math.hypot(...a); v.push(a[0] / l, a[1] / l, a[2] / l); return v.length / 3 - 1; };
  [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].forEach(n);
  let f = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  for (let d = 0; d < depth; d++) {
    const m = new Map(), g = [];
    const mid = (a, b) => { const k = a < b ? a * 1e6 + b : b * 1e6 + a; let i = m.get(k); if (i === undefined) { i = n([v[a * 3] + v[b * 3], v[a * 3 + 1] + v[b * 3 + 1], v[a * 3 + 2] + v[b * 3 + 2]]); m.set(k, i); } return i; };
    for (let i = 0; i < f.length; i += 3) { const [a, b, c] = [f[i], f[i + 1], f[i + 2]], x = mid(a, b), y = mid(b, c), z = mid(c, a); g.push(a, x, z, b, y, x, c, z, y, x, y, z); }
    f = g;
  }
  return { v: new Float32Array(v), f: new Uint32Array(f) };
}
const step = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

function hemisphere(s, sphere) {
  const { v, f } = sphere, n = v.length / 3, pos = new Float32Array(n * 3), fold = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = v[i * 3], b = v[i * 3 + 1], c = v[i * 3 + 2];
    let x = a > 0 ? 2.6 + 60.5 * Math.pow(a, 0.8) : 2.6 + a, y = -17 + 87 * b, z = 14 + (c > 0 ? 60 : 44) * c;
    x *= 1 - 0.20 * step(0.35, 1, b) - 0.16 * step(0.45, 1, -b);
    const temporal = Math.exp(-(((a - 0.72) / 0.42) ** 2 + ((b - 0.12) / 0.42) ** 2 + ((c + 0.62) / 0.26) ** 2));
    z -= 17 * temporal; x += 3 * temporal; y += 10 * temporal;
    z += 9 * step(0.3, 0.9, b) * step(0.1, 0.7, -c);                       // raise the underside of the frontal lobe
    const line = c + 0.24 - 0.42 * (-b - 0.05);                            // the long side groove
    const groove = a > 0.25 ? Math.exp(-((line / 0.045) ** 2)) * step(-0.62, -0.4, b) * (1 - step(0.42, 0.6, b)) : 0;
    const w = 0.95, q = [x * 0.04 + (s > 0 ? 7 : 31), y * 0.04, z * 0.04];
    const wx = noise(...q) * w, wy = noise(q[0] + 9, q[1] + 3, q[2]) * w, wz = noise(q[0], q[1] + 17, q[2] + 5) * w;
    const r = Math.abs(noise(x * 0.083 + wx, y * 0.083 + wy, z * 0.083 + wz)) * 2.6;
    const deep = Math.max(1 - step(0, 0.42, r), groove);
    const k = -(3.6 * deep + 3.5 * groove) * (a < -0.1 ? 0.35 : 1);
    pos[i * 3] = s * Math.max(x + a * k, 0.9); pos[i * 3 + 1] = y + b * k; pos[i * 3 + 2] = z + c * k;
    fold[i] = deep;
  }
  return { pos, fold, f: s > 0 ? f : f.map((_, i) => f[i - (i % 3) + [0, 2, 1][i % 3]]) };
}
function blob(sphere, cx, cy, cz, rx, ry, rz, ridges) {
  const { v, f } = sphere, n = v.length / 3, pos = new Float32Array(n * 3), fold = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]], g = ridges ? 0.5 + 0.5 * Math.sin(c * 34 + 3 * noise(a * 2, b * 2, c * 2)) : 0;
    const k = 1 - 0.05 * g - (ridges ? 0.22 * Math.exp(-((a / 0.13) ** 2)) * step(0, 0.6, -b) : 0);
    pos.set([cx + rx * a * k, cy + ry * b * k, cz + rz * c * k], i * 3); fold[i] = g * 0.8;
  }
  return { pos, fold, f };
}
function normals(pos, f) {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < f.length; i += 3) {
    const [a, b, c] = [f[i] * 3, f[i + 1] * 3, f[i + 2] * 3];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const k of [a, b, c]) { n[k] += x; n[k + 1] += y; n[k + 2] += z; }
  }
  return n;
}

// ----------------------------------------------------------------- shaders
const SURF_V = `#version 300 es
in vec3 p; in vec3 n; in float fold; in float region;
uniform mat4 mvp; uniform mat3 rot; uniform sampler2D colors; uniform vec3 base; uniform float sel, ids;
out vec3 N; out vec3 C; out float F; out float S; flat out float R;
void main(){ gl_Position = mvp*vec4(p,1.); N = rot*normalize(n); F = fold; R = region;
  vec4 t = region < 0. ? vec4(base,1.) : texelFetch(colors, ivec2(int(region)%1024, int(region)/1024), 0);
  C = mix(base, t.rgb, t.a); S = region == sel && sel >= 0. ? 1. : 0.; }`;
const SURF_F = `#version 300 es
precision highp float; in vec3 N; in vec3 C; in float F; in float S; flat in float R;
uniform float alpha, ids; uniform vec3 mark; out vec4 o;
void main(){
  if(ids > .5){ if(R < 0.) o = vec4(0.); else { float r = R + 1.; o = vec4(mod(r,256.)/255., floor(r/256.)/255., 0., 1.); } return; }
  vec3 n = normalize(N); if(!gl_FrontFacing) n = -n;
  float d = max(dot(n, normalize(vec3(-.35,.55,.8))), 0.), e = pow(1. - max(n.z, 0.), 2.5);
  vec3 c = C * (.50 + .58*d) * (1. - .30*F);
  float spec = pow(max(dot(n, normalize(vec3(-.18,.3,1.))), 0.), 40.) * .13;
  float edge = S * (1. - S) * 4.;
  c = mix(c + spec, mark, smoothstep(.35, .9, edge));
  if(alpha < 1.) { float a = alpha * (.25 + 2.6*e); o = vec4(C*(.7+.3*d)*a, a); } else o = vec4(c, 1.);
}`;
const BALL_V = `#version 300 es
in vec3 p; in vec4 at; in vec4 col; in float id;
uniform mat4 mvp; uniform mat3 rot; out vec3 N; out vec4 C; flat out float R;
void main(){ gl_Position = mvp*vec4(at.xyz + p*at.w, 1.); N = rot*p; C = col; R = id; }`;
const BALL_F = `#version 300 es
precision highp float; in vec3 N; in vec4 C; flat in float R; uniform float ids; uniform vec3 mark; out vec4 o;
void main(){ if(ids > .5){ float r = R + 1.; o = vec4(mod(r,256.)/255., floor(r/256.)/255., 0., 1.); return; }
  vec3 n = normalize(N); float d = max(dot(n, normalize(vec3(-.35,.55,.8))), 0.);
  vec3 c = C.rgb*(.58+.52*d); if(C.a > .5) c = mix(c, mark, smoothstep(.62,.4,n.z)); o = vec4(c,1.); }`;
const EDGE_V = `#version 300 es
in vec2 q; in vec3 a; in vec3 b; in vec4 col; uniform mat4 mvp; uniform vec2 px; out vec4 C; out float T;
void main(){ vec4 A = mvp*vec4(a,1.), B = mvp*vec4(b,1.); vec2 d = normalize((B.xy/B.w - A.xy/A.w)/px); vec4 P = mix(A,B,q.x);
  P.xy += vec2(-d.y,d.x)*q.y*col.a*px*P.w; gl_Position = P; C = col; T = q.y; }`;
const EDGE_F = `#version 300 es
precision highp float; in vec4 C; in float T; out vec4 o; void main(){ float a = .8*(1.-smoothstep(.6,1.,abs(T))); o = vec4(C.rgb*a, a); }`;

const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };

export const VIEWS = { left: [-Math.PI / 2, 0], right: [Math.PI / 2, 0], top: [0, Math.PI / 2], front: [Math.PI, 0], back: [0, 0], angle: [-0.85, 0.38] };

export class Brain3D {
  constructor(canvas, { onPick, onHover }) {
    this.c = canvas; this.on = { onPick, onHover };
    this.yaw = VIEWS.angle[0]; this.pitch = VIEWS.angle[1]; this.zoom = 1;
    this.mode = 'surface'; this.sel = -1; this.selE = -1; this.balls = []; this.edges = [];
    const gl = this.gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
    if (!gl) { this.failed = true; return; }
    this.prog = { surf: this._prog(SURF_V, SURF_F), ball: this._prog(BALL_V, BALL_F), edge: this._prog(EDGE_V, EDGE_F) };
    this._geometry(); this._events();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.failed = true; });
    new ResizeObserver(() => this.draw()).observe(canvas);
  }

  _prog(v, f) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
      const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h);
      if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h));
      gl.attachShader(p, h);
    }
    gl.linkProgram(p);
    const u = {}, a = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) { const n = gl.getActiveAttrib(p, i).name; a[n] = gl.getAttribLocation(p, n); }
    return { p, u, a };
  }

  _buf(data, target = this.gl.ARRAY_BUFFER, use = this.gl.STATIC_DRAW) { const gl = this.gl, b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, use); return b; }
  _attr(loc, buf, size, stride = 0, off = 0, div = 0) { if (loc === undefined) return; const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); gl.vertexAttribDivisor(loc, div); }

  _geometry() {
    const gl = this.gl, big = icosphere(6), mid = icosphere(5), small = icosphere(3);
    const parts = [hemisphere(-1, big), hemisphere(1, big), blob(mid, 0, -62, -38, 48, 29, 21, true), blob(small, 0, -30, -40, 9, 10, 30, false)];
    const nv = parts.reduce((s, p) => s + p.fold.length, 0), nf = parts.reduce((s, p) => s + p.f.length, 0);
    this.pos = new Float32Array(nv * 3); this.reg = new Float32Array(nv).fill(-1);
    const nor = new Float32Array(nv * 3), fold = new Float32Array(nv), idx = new Uint32Array(nf);
    let v = 0, k = 0;
    for (const p of parts) { this.pos.set(p.pos, v * 3); nor.set(normals(p.pos, p.f), v * 3); fold.set(p.fold, v); idx.set(p.f.map((i) => i + v), k); v += p.fold.length; k += p.f.length; }
    this.cortex = parts[0].fold.length * 2; this.nIdx = nf;
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    const A = this.prog.surf.a;
    this._attr(A.p, this._buf(this.pos), 3); this._attr(A.n, this._buf(nor), 3); this._attr(A.fold, this._buf(fold), 1);
    this.regBuf = this._buf(this.reg); this._attr(A.region, this.regBuf, 1);
    this._buf(idx, gl.ELEMENT_ARRAY_BUFFER);
    this.ballVao = gl.createVertexArray(); gl.bindVertexArray(this.ballVao);
    const B = this.prog.ball.a; this._attr(B.p, this._buf(small.v), 3); this._buf(small.f, gl.ELEMENT_ARRAY_BUFFER); this.nBall = small.f.length;
    this.ballBuf = this._buf(new Float32Array(9), gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);
    this._attr(B.at, this.ballBuf, 4, 36, 0, 1); this._attr(B.col, this.ballBuf, 4, 36, 16, 1); this._attr(B.id, this.ballBuf, 1, 36, 32, 1);
    this.edgeVao = gl.createVertexArray(); gl.bindVertexArray(this.edgeVao);
    const E = this.prog.edge.a; this._attr(E.q, this._buf(new Float32Array([0, -1, 1, -1, 0, 1, 1, 1])), 2);
    this.edgeBuf = this._buf(new Float32Array(10), gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);
    this._attr(E.a, this.edgeBuf, 3, 40, 0, 1); this._attr(E.b, this.edgeBuf, 3, 40, 12, 1); this._attr(E.col, this.edgeBuf, 4, 40, 24, 1);
    gl.bindVertexArray(null);
    this.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.setColors(new Uint8Array(4));
  }

  setRegions(xyz) {
    if (this.failed) return;
    const n = xyz ? xyz.length / 3 : 0;
    this.xyz = xyz; this.n = n; this.reg.fill(-1);
    for (let i = 0; i < this.cortex && n; i++) {
      const x = this.pos[i * 3], y = this.pos[i * 3 + 1], z = this.pos[i * 3 + 2];
      let best = 1e9, b = -1;
      for (let j = 0; j < n; j++) {
        const px = xyz[j * 3]; if (px * x < 0 && Math.abs(px) > 3) continue;
        const d = (px - x) ** 2 + (xyz[j * 3 + 1] - y) ** 2 + (xyz[j * 3 + 2] - z) ** 2;
        if (d < best) { best = d; b = j; }
      }
      this.reg[i] = b;
    }
    const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.regBuf); gl.bufferData(gl.ARRAY_BUFFER, this.reg, gl.STATIC_DRAW); this._ids = null;
  }

  setColors(rgba) {
    if (this.failed) return;
    const gl = this.gl, n = rgba.length / 4, h = Math.max(1, Math.ceil(n / 1024)), full = new Uint8Array(1024 * h * 4); full.set(rgba);
    gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1024, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, full);
  }

  // balls: [{p, r, c:[0..255], id, on}], edges: [{a, b, c, w}]
  setMarks(balls, edges) {
    if (this.failed) return;
    const gl = this.gl, B = new Float32Array(balls.length * 9), E = new Float32Array(edges.length * 10);
    balls.forEach((b, i) => B.set([...b.p, b.r, b.c[0] / 255, b.c[1] / 255, b.c[2] / 255, b.on ? 1 : 0, b.id], i * 9));
    edges.forEach((e, i) => E.set([...e.a, ...e.b, e.c[0] / 255, e.c[1] / 255, e.c[2] / 255, e.w], i * 10));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ballBuf); gl.bufferData(gl.ARRAY_BUFFER, B, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeBuf); gl.bufferData(gl.ARRAY_BUFFER, E, gl.DYNAMIC_DRAW);
    this.nb = balls.length; this.ne = edges.length; this._ids = null;
  }

  _camera(w, h) {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    // screen right, up, toward viewer in brain axes (x right, y front, z up)
    const right = [cy, sy, 0], to = [cp * sy, -cp * cy, sp], up = [-sp * sy, sp * cy, cp];
    const dist = 460, near = 200, far = 760, asp = w / h, half = (asp < 1.22 ? 1.22 / asp : 1) * 0.212 / this.zoom;
    const c = [0, -18, 6], tr = (v) => -(v[0] * c[0] + v[1] * c[1] + v[2] * c[2]);
    const view = new Float32Array([right[0], up[0], to[0], 0, right[1], up[1], to[1], 0, right[2], up[2], to[2], 0, tr(right), tr(up), tr(to) - dist, 1]);
    const proj = new Float32Array([1 / (half * asp), 0, 0, 0, 0, 1 / half, 0, 0, 0, 0, -(far + near) / (far - near), -1, 0, 0, -2 * far * near / (far - near), 0]);
    return { mvp: mul(proj, view), rot: new Float32Array([right[0], up[0], to[0], right[1], up[1], to[1], right[2], up[2], to[2]]) };
  }

  _pass(w, h, ids) {
    const gl = this.gl, { mvp, rot } = this._camera(w, h), glass = this.mode === 'glass', S = this.prog.surf, B = this.prog.ball, E = this.prog.edge;
    const mark = theme.mark.map((v) => v / 255);
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const surf = (alpha) => {
      gl.useProgram(S.p); gl.bindVertexArray(this.vao); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.uniformMatrix4fv(S.u.mvp, false, mvp); gl.uniformMatrix3fv(S.u.rot, false, rot); gl.uniform1i(S.u.colors, 0); gl.uniform3fv(S.u.base, theme.back.map((v) => v / 255));
      gl.uniform1f(S.u.sel, glass ? -1 : this.sel); gl.uniform1f(S.u.ids, ids ? 1 : 0); gl.uniform1f(S.u.alpha, alpha); gl.uniform3fv(S.u.mark, mark);
      gl.drawElements(gl.TRIANGLES, this.nIdx, gl.UNSIGNED_INT, 0);
    };
    gl.disable(gl.BLEND); gl.depthMask(true);
    if (!glass) surf(1);
    if (this.nb) {
      gl.useProgram(B.p); gl.bindVertexArray(this.ballVao); gl.uniformMatrix4fv(B.u.mvp, false, mvp); gl.uniformMatrix3fv(B.u.rot, false, rot); gl.uniform1f(B.u.ids, ids ? 1 : 0); gl.uniform3fv(B.u.mark, mark);
      gl.drawElementsInstanced(gl.TRIANGLES, this.nBall, gl.UNSIGNED_INT, 0, this.nb);
    }
    if (!ids) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      if (this.ne && glass) { const d = this.dpr || 1; gl.useProgram(E.p); gl.bindVertexArray(this.edgeVao); gl.uniformMatrix4fv(E.u.mvp, false, mvp); gl.uniform2f(E.u.px, 2 * d / w, 2 * d / h); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.ne); }
      if (glass) surf(0.16);
      gl.depthMask(true);
    }
    gl.bindVertexArray(null);
  }

  draw() { if (this.failed || this._queued) return; this._queued = true; requestAnimationFrame(() => { this._queued = false; this._render(); }); }
  _render() {
    this.dpr = Math.min(devicePixelRatio || 1, 2) * Math.min(this.sharp || 1, 1.5);
    const w = Math.round(this.c.clientWidth * this.dpr), h = Math.round(this.c.clientHeight * this.dpr);
    if (!w || !h || this.failed) return;
    if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; this._ids = null; }
    this._pass(w, h, false);
  }

  pick(e) {
    if (this.failed) return -1;
    const gl = this.gl, r = this.c.getBoundingClientRect(), w = Math.round(r.width / 2), h = Math.round(r.height / 2);
    if (!this._ids || this._ids.w !== w || this._ids.h !== h) {
      const fb = gl.createFramebuffer(), t = gl.createRenderbuffer(), d = gl.createRenderbuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.bindRenderbuffer(gl.RENDERBUFFER, t); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, t);
      gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
      this._pass(w, h, true);
      const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); gl.deleteRenderbuffer(t); gl.deleteRenderbuffer(d);
      this._ids = { w, h, px };
    }
    const x = Math.floor((e.clientX - r.left) / 2), y = h - 1 - Math.floor((e.clientY - r.top) / 2), i = (y * w + x) * 4;
    return x < 0 || y < 0 || x >= w || y >= h ? -1 : this._ids.px[i] + this._ids.px[i + 1] * 256 - 1;
  }

  view(name) { [this.yaw, this.pitch] = VIEWS[name]; this._ids = null; this.draw(); this.on.onTurn?.(); }
  zoomBy(k) { this.zoom = Math.max(0.6, Math.min(4, this.zoom * k)); this._ids = null; this.draw(); this.on.onTurn?.(); }

  _events() {
    let last = null, moved = 0;
    this.c.addEventListener('pointerdown', (e) => { last = [e.clientX, e.clientY]; moved = 0; this.c.setPointerCapture(e.pointerId); });
    this.c.addEventListener('pointermove', (e) => {
      if (!last) return this.on.onHover(this.pick(e), e);
      const dx = e.clientX - last[0], dy = e.clientY - last[1]; moved += Math.abs(dx) + Math.abs(dy); last = [e.clientX, e.clientY];
      this.yaw -= dx * 0.008; this.pitch = Math.max(-1.57, Math.min(1.57, this.pitch + dy * 0.008)); this._ids = null; this.on.onHover(-1, e); this.draw();
    });
    this.c.addEventListener('pointerup', (e) => { if (last && moved < 5) this.on.onPick(this.pick(e)); else if (last) this.on.onTurn?.(); last = null; });
    this.c.addEventListener('pointercancel', () => { last = null; });
    this.c.addEventListener('pointerleave', (e) => { if (!last) this.on.onHover(-1, e); });
    this.c.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); this.zoomBy(Math.exp(-e.deltaY * 0.01)); }, { passive: false });
    this.c.addEventListener('keydown', (e) => {
      const k = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12] }[e.key];
      if (k) { e.preventDefault(); this.yaw += k[0]; this.pitch = Math.max(-1.57, Math.min(1.57, this.pitch + k[1])); this._ids = null; this.draw(); this.on.onTurn?.(); }
      if (e.key === '+' || e.key === '=') this.zoomBy(1.2); if (e.key === '-') this.zoomBy(1 / 1.2);
    });
  }
}
