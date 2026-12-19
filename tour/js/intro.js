/* 点、线、面、环。开场和导览共用同一张画布，最后一帧留作立绘底图。 */
(function (global) {
  'use strict';
  const { clamp, lerp, inv, smoothstep, makePalette, roundRectPath, rgbCss, hexToRgb, mixRgb, TAU } = global.TourCore;
  const CFG = global.TOUR_CONFIG;
  const I = CFG.intro;
  const { times: TIMES, trans: TRANS, end: END } = I;
  const PALETTE_HEX = I.bg.map(k => CFG.palette[k]);
  const palette = makePalette(PALETTE_HEX);
  const PAPER = hexToRgb(CFG.palette.paper), MOON = hexToRgb(CFG.palette.moon);
  const PLANE = palette(2 / 3);
  const DAY = hexToRgb(CFG.palette.day), SLATE = hexToRgb(CFG.palette.slate);
  const LILAC = hexToRgb(CFG.palette.lilac), VIOLET = hexToRgb(CFG.palette.violet);
  const DEG = Math.PI / 180;
  const START = (I.gap.at + I.gap.width / 2) * DEG;
  const SPAN = TAU - I.gap.width * DEG;
  const TILT = -24 * DEG;

  /* x、y 为视口比例，尺寸与偏移按短边归一化。 */
  function R(x, y, w, h, r = 0, rot = 0, a = 1, ox = 0, oy = 0) {
    return { x, y, w, h, r, rot, a, ox, oy };
  }
  const Dot = (x, y, d, a, ox, oy) => R(x, y, d, d, d / 2, 0, a, ox, oy);
  const None = () => R(0.5, 0.5, 0.001, 0.001, 0, 0, 0);
  // 弧沿用相同的插值通道：w 为直径，h 为线宽，r 为弧长角。
  const Arc = (x, y, d, lw, rot, span, a) => R(x, y, d, lw, span, rot - Math.PI / 2, a);

  function scenes(x, y, rad) {
    const satellite = (deg, size, a = 1, scale = 1) => Dot(x, y, size * rad, a,
      Math.cos(deg * DEG) * rad * scale, Math.sin(deg * DEG) * rad * scale);
    return [
      [None(), None(), None(), None(), Dot(0.5, 0.5, 0.022), None(), None(), None(), None(),
        Arc(0.5, 0.5, 0.06, 0.0014, 0, TAU, 0.5)],
      [R(0.5, 0.58, 1.2, 0.0018),
        R(0.26, 0.50, 0.012, 0.17, 0.006),
        R(0.41, 0.44, 0.012, 0.30, 0.006),
        R(0.57, 0.53, 0.012, 0.11, 0.006),
        Dot(x, y, 0.034), /* 小球从第二幕起就落在星球（环心）的位置，原地长大成星球 */
        Dot(0.20, 0.66, 0.012, 0.8), Dot(0.31, 0.72, 0.008, 0.6),
        Dot(0.78, 0.66, 0.018, 0.9), Dot(0.87, 0.72, 0.010, 0.55),
        Arc(0.5, 0.5, 0.9, 0.0012, 0, TAU, 0)],
      [R(0.5, 0.54, 0.9, 0.0022, 0, Math.PI / 2 - 0.16),
        R(0.80, 0.34, 0.26, 0.38, 0.02, -0.16), /* 大面块移到右侧，给左端原地成形的小球/星球让位 */
        R(0.53, 0.22, 0.19, 0.25, 0.016, -0.16, 0.92),
        R(0.34, 0.60, 0.09, 0.09, 0.01, 0, 0.85),
        Dot(x, y, 0.15),
        Dot(0.40, 0.71, 0.014, 0.9), Dot(0.38, 0.78, 0.010, 0.7),
        Dot(0.74, 0.76, 0.016, 0.85), Dot(0.84, 0.64, 0.009, 0.6),
        Arc(0.44, 0.5, 0.74, 0.002, 0.3, Math.PI, 0.75)],
      [R(x, y, rad * 2.48, 0.0009, 0, Math.PI + TILT, 0.42),
        satellite(212, 0.092), satellite(275, 0.029, 0.8), satellite(156, 0.045),
        Dot(x, y, rad * 1.55),
        satellite(91, 0.023, 0.8), satellite(131, 0.017, 0.7, 1.12),
        satellite(42, 0.055), satellite(14, 0.02, 0.9, 1.13),
        Arc(x, y, rad * 2, 0.0011, START + Math.PI / 2, SPAN, 0.58)]
    ];
  }

  function make(canvas) {
    const ctx = canvas.getContext('2d');
    let W, H, S, dpr, data, X, Y, radius;

    function resize(cx, cy, r) {
      W = canvas.clientWidth; H = canvas.clientHeight; S = Math.min(W, H) || 1;
      dpr = Math.min(global.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(W * dpr));
      canvas.height = Math.max(1, Math.round(H * dpr));
      X = cx; Y = cy; radius = r;
      data = scenes(X / W, Y / H, radius / S);
    }

    function phase(t) {
      for (let i = 0; i < TRANS.length; i++) {
        if (t < TIMES[i + 1]) return { i, s: inv(TIMES[i + 1] - TRANS[i], TIMES[i + 1], t) };
      }
      return { i: 2, s: 1 };
    }

    function interpolate(i, s) {
      const a = I.sweeps[i];
      return data[i].map((from, k) => {
        const to = data[i + 1][k];
        if (s === 0 || s === 1) return s ? to : from;
        // 前两幕沿扫线错开起点，最后一幕先转动轴线、再让圆面沿弧落位。
        const d = clamp(0.5 + (from.x - 0.5) * Math.cos(a) + (from.y - 0.5) * Math.sin(a), 0, 1);
        const delay = i === 2 ? [0, .04, .1, .06, .12, .14, .12, .16, .18, 0][k] : d * .32;
        const e = smoothstep(inv(delay, i === 2 ? 1 : delay + .68, s));
        const out = {};
        for (const key in from) out[key] = lerp(from[key], to[key], e);
        // 只在变形中段微微舒展，维持点→线→面→环的阅读顺序。
        const breathe = 1 + Math.sin(Math.PI * e) * (i === 2 ? .024 : .038);
        out.w *= breathe; out.h *= breathe;
        return out;
      });
    }

    function star(x, y, r) {
      ctx.save(); ctx.translate(x, y); ctx.beginPath(); ctx.moveTo(0, -r);
      for (let i = 0; i < 4; i++) {
        ctx.bezierCurveTo(.09 * r, -.24 * r, .24 * r, -.09 * r, r, 0);
        ctx.rotate(Math.PI / 2);
      }
      ctx.fill(); ctx.restore();
    }

    function planet(x, y, r, progress) {
      // 斜切的平行线随圆面移动，始终限制在圆内，避免缩放中的纹理闪烁。
      ctx.save(); ctx.translate(x, y); ctx.rotate(TILT);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.clip();
      ctx.fillStyle = rgbCss(mixRgb(PAPER, MOON, smoothstep(progress)));
      ctx.fillRect(-r, -r, 2 * r, 2 * r);
      const spacing = Math.max(4, radius * .024);
      const cut = r * lerp(1, .39, smoothstep(inv(.42, 1, progress)));
      // 斜切条纹取当前背景色：像在星球上镂空，露出与背景完全一致的底色。
      ctx.fillStyle = rgbCss(mixRgb(PLANE, DAY, smoothstep(progress)));
      for (let h = r; h > cut; h -= spacing) ctx.fillRect(-r, h, 2 * r, spacing * .67);
      ctx.restore();
    }

    function constellation(p) {
      if (!p) return;
      const e = smoothstep(inv(.54, 1, p));
      const k = smoothstep(inv(.38, .64, p));
      const ink = rgbCss(mixRgb(PAPER, SLATE, k));
      const accent = rgbCss(mixRgb(LILAC, VIOLET, k));
      ctx.save(); ctx.translate(X, Y);
      ctx.globalAlpha = e * .76;
      ctx.strokeStyle = ink; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(0, 0, radius * 1.21, radius * .285, TILT, 0, TAU * e); ctx.stroke();
      ctx.globalAlpha = e; ctx.fillStyle = ink;
      star(radius * Math.cos(I.gap.at * DEG), radius * Math.sin(I.gap.at * DEG), radius * .14 * e);
      star(radius * .84, -radius * .81, radius * .042 * e);
      ctx.fillStyle = accent;
      star(-radius * .82, radius * .7, radius * .085 * e);
      ctx.restore();
    }

    function draw(t) {
      const { i, s } = phase(t);
      const items = interpolate(i, s);
      const p = i === 2 ? s : 0;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      // 第三幕（面→环）背景提亮为白昼；前景色同步从纸白过渡到深墨，终页在浅底上保持清晰。
      const day = i === 2 ? smoothstep(inv(.38, .64, p)) : 0;
      ctx.fillStyle = rgbCss(i === 2 ? mixRgb(PLANE, DAY, smoothstep(p)) : palette((i + smoothstep(s)) / 3));
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = ctx.fillStyle = rgbCss(day ? mixRgb(PAPER, SLATE, day) : PAPER);
      const sf = i + s;
      ctx.globalAlpha = .045 * (1 - Math.abs(sf - 1) / 2.2) * (1 - p);
      ctx.lineWidth = .6;
      const step = S / 12;
      ctx.beginPath();
      for (let x = (W / 2) % step; x < W; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      for (let y = (H / 2) % step; y < H; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke();

      // 环、星球与画面其余部分都直接画在终页落点上，不再整体位移/推近。
      ctx.save();
      const arc = items[9];
      ctx.globalAlpha = arc.a; ctx.lineWidth = Math.max(1, arc.h * S);
      ctx.beginPath(); ctx.arc(arc.x * W, arc.y * H, arc.w * S / 2, arc.rot, arc.rot + arc.r); ctx.stroke();
      for (let k = 0; k < 9; k++) {
        const it = items[k];
        if (!it.a) continue;
        ctx.globalAlpha = it.a * smoothstep(t / .3);
        const x = it.x * W + it.ox * S, y = it.y * H + it.oy * S;
        const w = Math.max(1, it.w * S), h = Math.max(1, it.h * S);
        if (p && k === 4) { planet(x, y, w / 2, p); continue; }
        ctx.save(); ctx.translate(x, y); ctx.rotate(it.rot);
        roundRectPath(ctx, -w / 2, -h / 2, w, h, it.r * S);
        ctx.fill(); ctx.restore();
      }
      constellation(p);
      ctx.restore();
      if (i < 2 && s > 0) {
        const c = Math.cos(I.sweeps[i]), sn = Math.sin(I.sweeps[i]);
        const along = (s - .5) * 1.5, len = Math.hypot(W, H);
        const x = (.5 + along * c) * W, y = (.5 + along * sn) * H;
        ctx.globalAlpha = .21 * Math.sin(Math.PI * s); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x + sn * len, y - c * len); ctx.lineTo(x - sn * len, y + c * len); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    return { resize, draw, END };
  }
  global.TourIntro = { make, END, TIMES, TRANS, palette, PALETTE_HEX };
})(window);
