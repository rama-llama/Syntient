// NeuroBridge — small canvas plotter (no dependencies).
// One y-axis per chart, recessive grid, thin marks, hover crosshair + tooltip.
// Give colors as names from assets/css/theme.css, such as '--neu'. They are looked up
// at each draw, so a chart follows the theme by itself.

function niceStep(span, target) {
  const raw = span / Math.max(target, 1);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10;
  return step * mag;
}

export function niceTicks(min, max, target = 5) {
  if (!(max > min)) return [min];
  const step = niceStep(max - min, target);
  const start = Math.ceil(min / step - 1e-9) * step;
  const ticks = [];
  for (let v = start; v <= max + step * 1e-9; v += step) ticks.push(+v.toFixed(10));
  return ticks;
}

function fmt(v) {
  const a = Math.abs(v);
  if (a === 0) return '0';
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return (Math.round(v * 10) / 10).toString();
  return (Math.round(v * 100) / 100).toString();
}

export class Plot {
  constructor(container, opts = {}) {
    this.el = container;
    this.opts = {
      height: 260,
      xLabel: '',
      yLabel: '',
      xDomain: null,
      yDomain: null,
      yPad: 0.08,
      ariaLabel: 'Chart',
      tooltip: null, // (x, data) => html string, or null for default
      margin: { top: 14, right: 18, bottom: 44, left: 58 },
      bare: false, // no axes, labels or margins
      ...opts,
    };
    if (this.opts.bare) this.opts.margin = { top: 0, right: 0, bottom: 0, left: 0 };
    this.data = { lines: [], points: [], vlines: [], hlines: [], bands: [] };
    this.el.classList.add('plot');
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', this.opts.ariaLabel);
    this.canvas.tabIndex = 0;
    this.tip = document.createElement('div');
    this.tip.className = 'plot-tip';
    this.tip.hidden = true;
    this.el.append(this.canvas, this.tip);
    this.hoverX = null;
    this.canvas.addEventListener('pointermove', (e) => this._onMove(e));
    this.canvas.addEventListener('pointerleave', () => { this.hoverX = null; this.tip.hidden = true; this.draw(); });
    this.canvas.addEventListener('keydown', (e) => this._onKey(e));
    this.canvas.addEventListener('blur', () => { this.hoverX = null; this.tip.hidden = true; this.draw(); });
    this._ro = new ResizeObserver(() => this.draw());
    this._ro.observe(this.el);
    addEventListener('themechange', () => this.draw());
    document.fonts?.ready.then(() => this.draw());
  }

  set(data) {
    this.data = { lines: [], points: [], vlines: [], hlines: [], bands: [], ...data };
    this.draw();
  }

  _css(name) { return getComputedStyle(this.el).getPropertyValue(name).trim(); }

  _domains() {
    const { lines, points, hlines } = this.data;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const l of lines) for (let i = 0; i < l.x.length; i++) {
      const x = l.x[i], y = l.y[i];
      if (!Number.isFinite(y)) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    for (const p of points) for (let i = 0; i < p.x.length; i++) {
      if (!Number.isFinite(p.y[i])) continue;
      x0 = Math.min(x0, p.x[i]); x1 = Math.max(x1, p.x[i]);
      y0 = Math.min(y0, p.y[i]); y1 = Math.max(y1, p.y[i]);
    }
    for (const h of hlines) { y0 = Math.min(y0, h.y); y1 = Math.max(y1, h.y); }
    if (!Number.isFinite(x0)) { x0 = 0; x1 = 1; }
    if (!Number.isFinite(y0)) { y0 = 0; y1 = 1; }
    if (this.opts.xDomain) [x0, x1] = this.opts.xDomain;
    if (this.opts.yDomain) [y0, y1] = this.opts.yDomain;
    else {
      if (y1 === y0) { y0 -= 1; y1 += 1; }
      const pad = (y1 - y0) * this.opts.yPad;
      y0 -= pad; y1 += pad;
    }
    return { x0, x1, y0, y1 };
  }

  draw() {
    const w = this.el.clientWidth;
    if (!w) return;
    const h = this.opts.height;
    const dpr = window.devicePixelRatio || 1;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
    }
    const ctx = this.canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const m = this.opts.margin;
    const pw = w - m.left - m.right, ph = h - m.top - m.bottom;
    const d = this._domains();
    this._geom = { m, pw, ph, d, w, h };
    const sx = (x) => m.left + ((x - d.x0) / (d.x1 - d.x0)) * pw;
    const sy = (y) => m.top + (1 - (y - d.y0) / (d.y1 - d.y0)) * ph;
    this._sx = sx; this._sy = sy;

    const grid = this._css('--plot-grid');
    const axis = this._css('--plot-axis');
    const text2 = this._css('--text-2');
    const font = this._css('--plot-font');
    ctx.font = font;

    // bands (shaded x-ranges, e.g. refractory windows or stimulus on)
    for (const b of this.data.bands) {
      ctx.fillStyle = this._css(b.color);
      const xa = Math.max(sx(b.x0), m.left), xb = Math.min(sx(b.x1), m.left + pw);
      if (xb > xa) ctx.fillRect(xa, m.top, xb - xa, ph);
    }

    // grid + tick labels
    if (!this.opts.bare) {
    ctx.lineWidth = 1;
    ctx.strokeStyle = grid;
    ctx.fillStyle = text2;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const t of niceTicks(d.y0, d.y1, Math.max(3, Math.round(ph / 48)))) {
      const y = Math.round(sy(t)) + 0.5;
      ctx.beginPath(); ctx.moveTo(m.left, y); ctx.lineTo(m.left + pw, y); ctx.stroke();
      ctx.fillText(fmt(t), m.left - 8, y);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const t of niceTicks(d.x0, d.x1, Math.max(3, Math.round(pw / 90)))) {
      const x = Math.round(sx(t)) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, m.top + ph); ctx.lineTo(x, m.top + ph + 4); ctx.strokeStyle = axis; ctx.stroke();
      ctx.fillText(fmt(t), x, m.top + ph + 7);
    }
    // baseline axis
    ctx.lineWidth = 1; ctx.strokeStyle = axis;
    ctx.beginPath(); ctx.moveTo(m.left, m.top + ph + 0.5); ctx.lineTo(m.left + pw, m.top + ph + 0.5); ctx.stroke();

    // axis titles
    ctx.fillStyle = text2;
    if (this.opts.xLabel) { ctx.textBaseline = 'bottom'; ctx.fillText(this.opts.xLabel, m.left + pw / 2, h - 4); }
    if (this.opts.yLabel) {
      ctx.save(); ctx.translate(14, m.top + ph / 2); ctx.rotate(-Math.PI / 2);
      ctx.textBaseline = 'middle'; ctx.fillText(this.opts.yLabel, 0, 0); ctx.restore();
    }

    }
    ctx.save();
    ctx.beginPath(); ctx.rect(m.left, m.top - 2, pw, ph + 4); ctx.clip();

    // horizontal reference lines (threshold, rest...)
    for (const r of this.data.hlines) {
      const y = Math.round(sy(r.y)) + 0.5;
      ctx.strokeStyle = r.color ? this._css(r.color) : text2;
      ctx.lineWidth = 1;
      ctx.setLineDash(r.dash || [4, 4]);
      ctx.beginPath(); ctx.moveTo(m.left, y); ctx.lineTo(m.left + pw, y); ctx.stroke();
      ctx.setLineDash([]);
    }

    // vertical marks (spikes)
    for (const v of this.data.vlines) {
      ctx.strokeStyle = this._css(v.color);
      ctx.lineWidth = v.width || 1.5;
      ctx.beginPath();
      for (const x of v.x) {
        const px = sx(x);
        ctx.moveTo(px, sy(v.y0)); ctx.lineTo(px, sy(v.y1));
      }
      ctx.stroke();
    }

    // lines
    for (const l of this.data.lines) {
      ctx.strokeStyle = this._css(l.color);
      ctx.lineWidth = l.width || 2.2;
      ctx.lineJoin = 'round';
      ctx.setLineDash(l.dash || []);
      ctx.beginPath();
      let pen = false;
      for (let i = 0; i < l.x.length; i++) {
        const y = l.y[i];
        if (!Number.isFinite(y)) { pen = false; continue; }
        const px = sx(l.x[i]), py = sy(y);
        if (!pen) { ctx.moveTo(px, py); pen = true; } else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // points (≥ 8 px markers with a surface ring)
    const surface = this._css('--plot');
    for (const p of this.data.points) {
      const r = p.r || 4;
      for (let i = 0; i < p.x.length; i++) {
        if (!Number.isFinite(p.y[i])) continue;
        ctx.beginPath(); ctx.arc(sx(p.x[i]), sy(p.y[i]), r, 0, Math.PI * 2);
        ctx.fillStyle = this._css(p.color); ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = surface; ctx.stroke();
      }
    }
    ctx.restore();

    // direct labels for reference lines (text ink, not series color)
    ctx.font = font;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = text2;
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = surface;
    for (const r of this.data.hlines) {
      if (!r.label) continue;
      const below = r.labelBelow;
      ctx.textBaseline = below ? 'top' : 'bottom';
      const y = sy(r.y) + (below ? 3 : -3);
      ctx.strokeText(r.label, m.left + pw - 4, y);
      ctx.fillText(r.label, m.left + pw - 4, y);
    }

    // hover crosshair
    if (this.hoverX !== null) {
      const x = Math.round(sx(this.hoverX)) + 0.5;
      ctx.strokeStyle = axis; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, m.top); ctx.lineTo(x, m.top + ph); ctx.stroke();
      for (const l of this.data.lines) {
        if (l.hover === false) continue;
        const i = this._nearest(l.x, this.hoverX);
        if (i < 0 || !Number.isFinite(l.y[i])) continue;
        ctx.beginPath(); ctx.arc(sx(l.x[i]), sy(l.y[i]), 4, 0, Math.PI * 2);
        ctx.fillStyle = this._css(l.color); ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = surface; ctx.stroke();
      }
    }
  }

  _nearest(xs, x) {
    if (!xs.length) return -1;
    let lo = 0, hi = xs.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] < x) lo = mid; else hi = mid; }
    return Math.abs(xs[lo] - x) <= Math.abs(xs[hi] - x) ? lo : hi;
  }

  _showTip(x) {
    const g = this._geom;
    if (!g) return;
    this.hoverX = Math.min(Math.max(x, g.d.x0), g.d.x1);
    this.draw();
    if (this.opts.bare) return;
    let html = '';
    if (this.opts.tooltip) html = this.opts.tooltip(this.hoverX, this.data, (xs) => this._nearest(xs, this.hoverX));
    else {
      html = `<b>${this.opts.xLabel}: ${fmt(this.hoverX)}</b>`;
      for (const l of this.data.lines) {
        if (l.hover === false) continue;
        const i = this._nearest(l.x, this.hoverX);
        if (i >= 0) html += `<br><span class="sw" style="background:var(${l.color})"></span>${l.label || ''}: ${fmt(l.y[i])}`;
      }
    }
    this.tip.innerHTML = html;
    this.tip.hidden = false;
    const px = this._sx(this.hoverX);
    const tw = this.tip.offsetWidth;
    const left = px + 14 + tw > g.w ? px - 14 - tw : px + 14;
    this.tip.style.left = Math.max(0, left) + 'px';
    this.tip.style.top = g.m.top + 4 + 'px';
  }

  _onMove(e) {
    const g = this._geom;
    if (!g) return;
    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    if (px < g.m.left || px > g.m.left + g.pw) { this.hoverX = null; this.tip.hidden = true; this.draw(); return; }
    this._showTip(g.d.x0 + ((px - g.m.left) / g.pw) * (g.d.x1 - g.d.x0));
  }

  _onKey(e) {
    const g = this._geom;
    if (!g || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    const step = (g.d.x1 - g.d.x0) / 50;
    const cur = this.hoverX ?? g.d.x0;
    this._showTip(cur + (e.key === 'ArrowRight' ? step : -step));
  }
}
