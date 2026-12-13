/* tour/js/core.js — 数学 / 缓动 / OKLab 色板 / 弹簧
   全部挂在 window.TourCore 上，供其它模块使用。 */
(function (global) {
  'use strict';

  /* ---------- 数值 ---------- */
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const inv = (a, b, v) => (b === a ? 0 : clamp((v - a) / (b - a), 0, 1));
  const mod = (v, n) => ((v % n) + n) % n;

  const smoothstep = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const easeInOutCubic = t => {
    t = clamp(t, 0, 1);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  };
  const easeOutCubic = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const easeInCubic = t => Math.pow(clamp(t, 0, 1), 3);

  /* 半线性缓动：匀速与缓入缓出的混合。
     k=0 纯匀速（机械、有节奏感），k=1 纯缓动（柔、容易发腻），
     0.55 保留中段的匀速推力，两端又不硬切。 */
  const easeSemi = (t, k) => {
    const x = clamp(t, 0, 1);
    return lerp(x, easeInOutCubic(x), k === undefined ? 0.55 : k);
  };

  /* ---------- sRGB / OKLab ---------- */
  const toLinear = c => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const fromLinear = c => {
    const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    return clamp(Math.round(v * 255), 0, 255);
  };

  function rgbToOklab(r, g, b) {
    const R = toLinear(r), G = toLinear(g), B = toLinear(b);
    const l = 0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B;
    const m = 0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B;
    const s = 0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B;
    const l_ = Math.cbrt(l), m_ = Math.cbrt(m), s_ = Math.cbrt(s);
    return [
      0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
      1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
      0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
    ];
  }

  function oklabToRgb(L, a, b) {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    return [
      fromLinear(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)
    ];
  }

  const hexToRgb = hex => {
    const h = hex.replace('#', '').trim();
    const v = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
    return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
  };

  const rgbCss = (rgb, a) =>
    a === undefined ? `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
      : `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;

  /* 色板：按 OKLab 弧长重新分配 t。
     这样无论中间色标放得疏还是密，相邻两幕之间的感知色差都是均匀的 —— 也就是“色系转换匀称”。 */
  function makePalette(stops) {
    const labs = stops.map(hex => { const c = hexToRgb(hex); return rgbToOklab(c[0], c[1], c[2]); });
    const acc = [0];
    for (let i = 1; i < labs.length; i++) {
      const d = Math.hypot(
        labs[i][0] - labs[i - 1][0],
        labs[i][1] - labs[i - 1][1],
        labs[i][2] - labs[i - 1][2]
      );
      acc.push(acc[i - 1] + (d || 1e-6));
    }
    const total = acc[acc.length - 1] || 1;
    return function at(t) {
      const target = clamp(t, 0, 1) * total;
      let i = 1;
      while (i < acc.length - 1 && acc[i] < target) i++;
      const span = acc[i] - acc[i - 1] || 1;
      const f = clamp((target - acc[i - 1]) / span, 0, 1);
      const A = labs[i - 1], B = labs[i];
      return oklabToRgb(
        lerp(A[0], B[0], f),
        lerp(A[1], B[1], f),
        lerp(A[2], B[2], f)
      );
    };
  }

  function mixRgb(a, b, t) {
    const A = rgbToOklab(a[0], a[1], a[2]);
    const B = rgbToOklab(b[0], b[1], b[2]);
    return oklabToRgb(lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t));
  }

  /* ---------- 弹簧 ---------- */
  function Spring(freq, zeta) {
    this.f = freq; this.z = zeta === undefined ? 0.75 : zeta;
    this.value = 0; this.target = 0; this.velocity = 0;
  }
  Spring.prototype.set = function (v) { this.value = this.target = v; this.velocity = 0; return this; };
  Spring.prototype.step = function (dt, target) {
    if (target !== undefined) this.target = target;
    const w = this.f * Math.PI * 2;
    const steps = Math.min(4, Math.max(1, Math.ceil(dt / 0.008)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const a = w * w * (this.target - this.value) - 2 * this.z * w * this.velocity;
      this.velocity += a * h;
      this.value += this.velocity * h;
    }
    return this.value;
  };

  /* ---------- 噪声（确定性，便于截图复现） ---------- */
  function hash(n) {
    let x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
  function noise1(x) {
    const i = Math.floor(x), f = x - i;
    const u = f * f * (3 - 2 * f);
    return lerp(hash(i), hash(i + 1), u);
  }
  function makeRng(seed) {
    let s = seed >>> 0 || 1;
    return function () {
      s ^= s << 13; s >>>= 0;
      s ^= s >> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }

  /* ---------- 形状权重 ---------- */
  /* 椭圆软遮罩：中心 1，边缘 0 */
  function softMask(u, v, z) {
    const dx = (u - z.u) / z.ru;
    const dy = (v - z.v) / z.rv;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d >= 1) return 0;
    return smoothstep(1 - d);
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
    const x1 = x, y1 = y, x2 = x + w, y2 = y + h;
    ctx.beginPath();
    ctx.moveTo(x1 + rr, y1);
    ctx.lineTo(x2 - rr, y1);
    ctx.arcTo(x2, y1, x2, y1 + rr, rr);
    ctx.lineTo(x2, y2 - rr);
    ctx.arcTo(x2, y2, x2 - rr, y2, rr);
    ctx.lineTo(x1 + rr, y2);
    ctx.arcTo(x1, y2, x1, y2 - rr, rr);
    ctx.lineTo(x1, y1 + rr);
    ctx.arcTo(x1, y1, x1 + rr, y1, rr);
    ctx.closePath();
  }

  global.TourCore = {
    clamp, lerp, inv, mod,
    smoothstep, easeInOutCubic, easeOutCubic, easeInCubic, easeSemi,
    rgbToOklab, oklabToRgb, hexToRgb, rgbCss, makePalette, mixRgb,
    Spring, hash, noise1, makeRng, softMask, roundRectPath,
    TAU: Math.PI * 2
  };
})(window);
