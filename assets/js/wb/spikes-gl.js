// Draws every spike on the graphics card (WebGL2), so hundreds of thousands stay smooth.
// Times stay whole numbers until the last step, so nothing blurs in long recordings.
const VERT = `#version 300 es
precision highp float; precision highp int;
layout(location=0) in int tick; layout(location=1) in uint unit;
uniform highp sampler2D look;            // per neuron: row, red, green, blue
uniform int from, picked; uniform float span, rows, wide; uniform vec2 size;
out vec4 ink;
void main() {
  vec4 q = texelFetch(look, ivec2(int(unit), 0), 0);
  float me = int(unit) == picked ? 1. : 0., x = float(tick - from) / span, h = max(size.y / rows, 1.), w = (wide + me * .6) / size.x;
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  float tall = min(1., max(.82, 2. / h)), y = (q.x + .5 + (c.y - .5) * tall) / rows;
  gl_Position = vec4((x + (c.x - .5) * w) * 2. - 1., 1. - y * 2., 0, 1);
  ink = vec4(q.yzw, me);
}`;
const FRAG = `#version 300 es
precision highp float; in vec4 ink; out vec4 o; uniform float alpha;
void main() { float a = mix(alpha, 1., ink.a); o = vec4(ink.rgb * a, a); }`;

export class SpikeArt {
  constructor(ticks, start) {
    const c = this.c = document.createElement('canvas'), g = this.g = c.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!g) throw new Error('no WebGL2');
    const p = this.p = g.createProgram();
    for (const [t, s] of [[g.VERTEX_SHADER, VERT], [g.FRAGMENT_SHADER, FRAG]]) { const h = g.createShader(t); g.shaderSource(h, s); g.compileShader(h); g.attachShader(p, h); }
    g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(p) || 'shader');
    // Sorted by time, so only the spikes on screen are drawn
    const n = this.n = ticks.length, unit = new Uint32Array(n), order = new Uint32Array(n); for (let u = 0; u + 1 < start.length; u++) unit.fill(u, start[u], start[u + 1]);
    for (let i = 0; i < n; i++) order[i] = i; order.sort((a, b) => ticks[a] - ticks[b]);
    this.t = new Int32Array(n); const w = new Uint32Array(n); for (let i = 0; i < n; i++) { this.t[i] = ticks[order[i]]; w[i] = unit[order[i]]; }
    this.bufs = [this.t, w].map((d, i) => { const b = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, b); g.bufferData(g.ARRAY_BUFFER, d, g.STATIC_DRAW); g.enableVertexAttribArray(i); g.vertexAttribDivisor(i, 1); return b; });
    this.tex = g.createTexture(); g.bindTexture(g.TEXTURE_2D, this.tex); for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, g.NEAREST);
    this.u = Object.fromEntries(['from', 'picked', 'span', 'rows', 'wide', 'size', 'alpha'].map((k) => [k, g.getUniformLocation(p, k)]));
  }
  first(t) { let a = 0, b = this.n; while (a < b) { const m = (a + b) >> 1; if (this.t[m] < t) a = m + 1; else b = m; } return a; }
  // look: Float32Array of [row, r, g, b] per neuron (colours 0 to 1)
  // finer: how many times sharper than the screen, for saved pictures, so marks keep their width and strength
  draw(w, h, from, span, look, picked, finer = 1) {
    const { g, c, u } = this; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    g.viewport(0, 0, w, h); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); g.useProgram(this.p); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    g.bindTexture(g.TEXTURE_2D, this.tex); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA32F, look.length / 4, 1, 0, g.RGBA, g.FLOAT, look);
    const a = this.first(from), n = this.first(from + span) - a, crowd = n / (look.length / 4) / (w / finer) * 2;
    g.uniform1i(u.from, from); g.uniform1i(u.picked, picked); g.uniform1f(u.span, span); g.uniform1f(u.rows, look.length / 4); g.uniform1f(u.wide, (crowd > 0.3 ? 1 : 1.6 * (devicePixelRatio || 1)) * finer); g.uniform2f(u.size, w, h);
    g.uniform1f(u.alpha, Math.max(0.22, Math.min(0.95, 0.95 / Math.max(1, crowd * 1.6))));
    g.bindBuffer(g.ARRAY_BUFFER, this.bufs[0]); g.vertexAttribIPointer(0, 1, g.INT, 0, a * 4); g.bindBuffer(g.ARRAY_BUFFER, this.bufs[1]); g.vertexAttribIPointer(1, 1, g.UNSIGNED_INT, 0, a * 4);
    g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, n); return c;
  }
  free() { this.g.getExtension('WEBGL_lose_context')?.loseContext(); }
}
