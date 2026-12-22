// The window: every voice as a run of coloured glass, the lead lines between notes
// tracing its shape, and the interval between you and each voice marked where it falls.

import { inKey, mod } from './theory.js';

export const COLOURS = { you: '#f4b92f', two: '#e0364f', three: '#35ab7c', four: '#6a8cf0', over: '#ffe7a3' };
const PAST = 6.5;
const ORDER = ['four', 'three', 'two', 'you', 'over'];

const mix = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t));
const css = (c, alpha = 1) => `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;

export class Score {
  constructor(canvas, inst) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.inst = inst;
    this.lo = 44;
    this.hi = 78;
    this.ahead = 0.8;
    this.glass = null;
  }

  size() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.glass = null;
    }
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h, dpr };
  }

  // Diamond panes, each a slightly different batch of glass. Blue for church, bottle
  // green and brown for the pub.
  panes(w, h, dpr) {
    const m = Math.round(this.inst.state.manners * 20) / 20;
    if (this.glass && this.glass.m === m) return this.glass.canvas;
    const c = document.createElement('canvas');
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    const base = m < 0.6 ? mix([21, 32, 84], [18, 58, 58], m / 0.6) : mix([18, 58, 58], [62, 36, 16], (m - 0.6) / 0.4);
    g.fillStyle = css(base);
    g.fillRect(0, 0, w, h);
    const dx = 46; const dy = 62;
    let n = 7;
    for (let row = -1; row * dy / 2 < h + dy; row++) {
      for (let col = -1; col * dx < w + dx; col++) {
        n = (n * 16807) % 2147483647;
        const x = col * dx + (row % 2 ? dx / 2 : 0);
        const y = row * dy / 2;
        g.beginPath();
        g.moveTo(x, y - dy / 2); g.lineTo(x + dx / 2, y); g.lineTo(x, y + dy / 2); g.lineTo(x - dx / 2, y);
        g.closePath();
        const v = (n % 100) / 100;
        g.fillStyle = v > 0.5 ? `rgba(255,255,255,${(v - 0.5) * 0.07})` : `rgba(0,0,0,${(0.5 - v) * 0.25})`;
        g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.3)';
        g.lineWidth = 1.5;
        g.stroke();
      }
    }
    this.glass = { m, canvas: c };
    return c;
  }

  draw() {
    const { w, h, dpr } = this.size();
    if (!w) return;
    const { g, inst } = this;
    const now = inst.clock.now();
    const known = inst.playing() || inst.state.style === 'canon';
    this.ahead += ((known ? 2.6 : 0.8) - this.ahead) * 0.06;
    const past = w < 500 ? PAST * 0.62 : PAST;
    const ahead = w < 500 ? this.ahead * 0.7 : this.ahead;
    const px = w / (past + ahead);
    const X = (t) => (t - now + past) * px;
    const future = inst.upcoming(now + ahead);
    const seen = inst.roll.filter((n) => (n.end ?? now) > now - past - 1);

    // Ease the vertical range so everything fits.
    let lo = 50; let hi = 76;
    if (seen.length + future.length) {
      const all = [...seen, ...future].map((n) => n.note);
      lo = Math.min(...all) - 3;
      hi = Math.max(...all) + 3;
      if (hi - lo < 26) { const c = (hi + lo) / 2; lo = c - 13; hi = c + 13; }
    }
    this.lo += (lo - this.lo) * 0.08;
    this.hi += (hi - this.hi) * 0.08;
    const row = h / (this.hi - this.lo + 1);
    const Y = (n) => h - (n - this.lo + 0.5) * row;

    g.drawImage(this.panes(w, h, dpr), 0, 0, w, h);
    const key = inst.key();
    for (let n = Math.ceil(this.lo); n <= this.hi; n++) {
      if (!inKey(n, key)) continue;
      const home = mod(n - key.tonic, 12) === 0;
      g.fillStyle = home ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.07)';
      g.fillRect(0, Y(n) - 0.75, w, home ? 1.5 : 1);
    }
    if (inst.playing()) {
      const spb = inst.spb();
      for (let b = Math.max(0, Math.ceil(inst.beatAt(now - past))); inst.timeAt(b) < now + ahead; b++) {
        const seam = mod(b, inst.loop.length) < 1e-6;
        g.fillStyle = seam ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.07)';
        g.fillRect(X(inst.timeAt(b)), 0, seam ? 2 : 1, h);
        if (spb * px < 6) break;
      }
    }

    const thick = Math.max(9, Math.min(20, row * 1.5));
    const piece = (n, ghost) => {
      const x0 = X(n.start);
      const x1 = Math.max(x0 + 5, X(n.end ?? now));
      const y = Y(n.note);
      g.globalAlpha = ghost ? 0.34 : 1;
      g.fillStyle = COLOURS[n.voice];
      g.fillRect(x0, y - thick / 2, x1 - x0, thick);
      if (!ghost) {
        g.fillStyle = 'rgba(255,255,255,0.28)';
        g.fillRect(x0 + 2, y - thick / 2 + 2, Math.max(0, x1 - x0 - 4), thick * 0.25);
      }
      g.strokeStyle = '#0b0d18';
      g.lineWidth = 2.5;
      g.strokeRect(x0, y - thick / 2, x1 - x0, thick);
      g.globalAlpha = 1;
    };
    for (const v of ORDER) {
      const line = seen.filter((n) => n.voice === v && n.start <= now + 0.02);
      g.lineWidth = 3;
      g.strokeStyle = COLOURS[v];
      g.globalAlpha = 0.65;
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1]; const b = line[i];
        if (a.end === null || b.start - a.end > 0.7) continue;
        g.beginPath();
        g.moveTo(X(a.end), Y(a.note));
        g.lineTo(X(b.start), Y(b.note));
        g.stroke();
      }
      g.globalAlpha = 1;
      for (const n of future) if (n.voice === v) piece(n, true);
      for (const n of line) piece(n, false);
    }

    // Interval marks, thinned out where they would collide.
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const lastX = {};
    for (const mark of inst.marks) {
      const x = X(mark.t);
      if (x < -20 || mark.t > now + 0.01) continue;
      if (x - (lastX[mark.voice] ?? -99) < 21) continue;
      lastX[mark.voice] = x;
      const y0 = Y(mark.you); const y1 = Y(mark.me);
      const tint = mark.consonant ? 'rgba(255,255,255,0.9)' : mark.passing ? '#ffd98a' : '#ff9c9c';
      g.strokeStyle = tint;
      g.lineWidth = 1;
      g.setLineDash(mark.consonant ? [] : [3, 3]);
      g.beginPath(); g.moveTo(x + 1, y0); g.lineTo(x + 1, y1); g.stroke();
      g.setLineDash([]);
      if (Math.abs(y1 - y0) < thick + 17) continue;
      const y = (y0 + y1) / 2;
      g.fillStyle = '#0b0d18';
      g.beginPath(); g.arc(x + 1, y, 10.5, 0, 7); g.fill();
      g.strokeStyle = tint;
      if (mark.perfect) { g.lineWidth = 1.5; g.stroke(); }
      g.fillStyle = tint;
      g.font = '600 13px "Gill Sans", "Gill Sans MT", Optima, sans-serif';
      g.fillText(mark.figure, x + 1, y + 0.5);
    }

    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.fillRect(X(now), 0, 1.5, h);
  }
}
