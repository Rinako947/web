/* tour/js/intro.js — 开场动画（平面构成四幕：点 → 线 → 面 → 环）
   · 同一组 10 个元素贯穿四幕：每幕只是它们的另一种排布，所以前一幕的元素会“长成”后一幕的元素
   · 换幕是一条扫掠线：线扫过哪里，哪里的元素才开始变形；扫掠带里新旧形态同时存在 —— 前后元素融合
   · 每个元素的形变曲线 = easeSemi（匀速与缓入缓出各半）—— 半线性切换
   · 底色走 OKLab 弧长均分的色板：每次换幕的感知色差相等 —— 色系转换匀称，末色就是舞台底色
   · 环成之后画布撤掉底色、环向外扩散淡出，舞台上的角色（先描边、后本体）从环里出现
   · 时间轴与色板在 config.js */
(function (global) {
  'use strict';

  const C = global.TourCore;
  const { clamp, lerp, inv, smoothstep, easeSemi, easeOutCubic, makePalette, roundRectPath, rgbCss, hexToRgb, mixRgb, TAU } = C;

  /* 时间轴与色板都取自 config.js */
  const CFG = global.TOUR_CONFIG;
  const I = CFG.intro;
  const PALETTE_HEX = I.bg.map(k => CFG.palette[k]);
  const INK = hexToRgb(CFG.palette.ink);
  const PAPER = hexToRgb(CFG.palette.paper);
  const TIMES = I.times;
  const TRANS = I.trans;
  const BAND = I.band;
  const END = I.end;
  const SWEEPS = I.sweeps;
  const FG = I.fg;
  const LAST = TIMES.length - 1;

  const palette = makePalette(PALETTE_HEX);
  const FIELDS = ['x', 'y', 'ox', 'oy', 'w', 'h', 'r', 'rot', 'a', 'd', 'lw', 'span'];

  /* 元素：x,y 为屏幕比例；ox,oy,w,h,r,d,lw 以短边 S 为单位（不随屏幕比例变形） */
  function R(x, y, w, h, r, rot, a, ox, oy) {
    return { kind: 'rect', x, y, ox: ox || 0, oy: oy || 0, w, h, r: r || 0, rot: rot || 0,
      a: a === undefined ? 1 : a, d: 0, lw: 0, span: 0 };
  }
  function Arc(x, y, d, lw, rot, span, a) {
    return { kind: 'arc', x, y, ox: 0, oy: 0, w: 0, h: 0, r: 0, rot, a, d, lw, span };
  }
  const Dot = (x, y, s, a, ox, oy) => R(x, y, s, s, s / 2, 0, a, ox, oy);
  const None = () => R(0.5, 0.5, 0.001, 0.001, 0, 0, 0);

  /* 环：弧在右上留一个缺口；环成之后缺口向两侧拉开，人物从缺口方向显形 */
  const RING = I.ring;
  const GAP_AT = I.gap.at * Math.PI / 180;
  const GAP_HALF = I.gap.width * Math.PI / 360;
  const ARC_SPAN = TAU - GAP_HALF * 2;
  const ARC_ROT = GAP_AT + GAP_HALF + Math.PI / 2;   /* 弧从缺口的一侧起笔，绕到另一侧 */
  const RING_SCALE = 0.92;                            /* 收尾时扩至 1，正好对齐第二屏外圈 */

  /* 环上的点：沿弧均匀落位，避开缺口 */
  const ring = (k, rad, size, a) => {
    const ang = GAP_AT + GAP_HALF + (k + 0.5) / 8 * ARC_SPAN;
    return Dot(RING.x, RING.y, size, a, Math.cos(ang) * rad, Math.sin(ang) * rad);
  };

  /* 10 个槽位：0 基准线 · 1–3 竖条/色块 · 4 主点 · 5–8 小点 · 9 弧 */
  function scenes() {
    return [
      /* S0 点 */
      [None(), None(), None(), None(),
        Dot(0.5, 0.5, 0.022, 1),
        None(), None(), None(), None(),
        Arc(0.5, 0.5, 0.06, 0.0014, 0, TAU, 0.5)],

      /* S1 线 */
      [R(0.5, 0.58, 1.2, 0.0018, 0, 0, 1),
        R(0.26, 0.50, 0.012, 0.17, 0.006, 0, 1),
        R(0.41, 0.44, 0.012, 0.30, 0.006, 0, 1),
        R(0.57, 0.53, 0.012, 0.11, 0.006, 0, 1),
        Dot(0.72, 0.30, 0.034, 1),
        Dot(0.20, 0.66, 0.012, 0.8), Dot(0.31, 0.72, 0.008, 0.6),
        Dot(0.78, 0.66, 0.018, 0.9), Dot(0.87, 0.72, 0.010, 0.55),
        Arc(0.5, 0.5, 0.9, 0.0012, 0, TAU, 0)],

      /* S2 面 */
      [R(0.5, 0.54, 0.9, 0.0022, 0, Math.PI / 2 - 0.16, 1),
        R(0.20, 0.32, 0.26, 0.38, 0.02, -0.16, 1),
        R(0.53, 0.22, 0.19, 0.25, 0.016, -0.16, 0.92),
        R(0.34, 0.60, 0.09, 0.09, 0.01, 0, 0.85),
        Dot(0.66, 0.50, 0.15, 1),
        Dot(0.48, 0.70, 0.014, 0.9), Dot(0.38, 0.75, 0.010, 0.7),
        Dot(0.74, 0.76, 0.016, 0.85), Dot(0.84, 0.64, 0.009, 0.6),
        Arc(0.44, 0.5, 0.74, 0.002, 0.3, Math.PI, 0.75)],

      /* S3 环：先收至最终轨道的 92%，交接时扩张并对齐第二屏外圈 */
      [None(),
        ring(0, RING.d * RING_SCALE / 2, 0.014, 0.85), ring(1, RING.d * RING_SCALE / 2, 0.009, 0.7),
        ring(2, RING.d * RING_SCALE / 2, 0.018, 0.9), ring(3, RING.d * RING_SCALE / 2, 0.012, 0.75),
        ring(4, RING.d * RING_SCALE / 2, 0.008, 0.6), ring(5, RING.d * RING_SCALE / 2, 0.011, 0.7),
        ring(6, RING.d * RING_SCALE / 2, 0.007, 0.5), ring(7, RING.d * RING_SCALE / 2, 0.010, 0.6),
        Arc(RING.x, RING.y, RING.d * RING_SCALE, 0.0024, ARC_ROT, ARC_SPAN, 0.95)]
    ];
  }

  function make(canvas) {
    const ctx = canvas.getContext('2d');
    const view = { W: 1, H: 1, S: 1, dpr: 1 };
    const data = scenes();
    const items = data[0].map(it => Object.assign({}, it));

    function resize() {
      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      view.W = canvas.clientWidth || global.innerWidth;
      view.H = canvas.clientHeight || global.innerHeight;
      view.S = Math.min(view.W, view.H);
      view.dpr = dpr;
      canvas.width = Math.max(2, Math.round(view.W * dpr));
      canvas.height = Math.max(2, Math.round(view.H * dpr));
      const refreshed = scenes();   /* 视口变化时同步最新轨道圆心与直径 */
      for (let i = 0; i < data.length; i++) data[i] = refreshed[i];
    }

    /* 当前时间 → 第几次换幕、扫掠进度 */
    function phase(t) {
      for (let i = 0; i < LAST; i++) {
        const a = TIMES[i + 1] - TRANS, b = TIMES[i + 1];
        if (t < a) return { i, s: 0 };
        if (t < b) return { i, s: (t - a) / TRANS };
      }
      return { i: LAST, s: 0 };
    }

    function anchorOf(it) {
      return [it.x + it.ox * view.S / view.W, it.y + it.oy * view.S / view.H];
    }

    function build(t) {
      const p = phase(t);
      const A = data[p.i], B = data[Math.min(LAST, p.i + 1)];
      const ang = SWEEPS[Math.min(SWEEPS.length - 1, p.i)];
      const c = Math.cos(ang), s = Math.sin(ang);
      const q = lerp(-BAND, 1 + BAND, p.s);

      for (let k = 0; k < items.length; k++) {
        const out = items[k];
        if (p.s <= 0) { for (const f of FIELDS) out[f] = A[k][f]; continue; }
        const pa = anchorOf(A[k]), pb = anchorOf(B[k]);
        const mx = (pa[0] + pb[0]) / 2 - 0.5, my = (pa[1] + pb[1]) / 2 - 0.5;
        const d = clamp((mx * c + my * s) / 1.2 + 0.5, 0, 1) * 0.92 + (k % 3) * 0.03;
        const local = clamp((q - d) / (2 * BAND) + 0.5, 0, 1);
        const e = easeSemi(local, I.ease);
        for (const f of FIELDS) out[f] = lerp(A[k][f], B[k][f], e);
        /* 交汇时轻微鼓起：新旧两态在这一刻“粘”在一起 */
        const bulge = 1 + Math.sin(Math.PI * e) * 0.06;
        out.w *= bulge; out.h *= bulge; out.d *= 1 + Math.sin(Math.PI * e) * 0.03;
      }
      return { p, ang, q };
    }

    function arcPoints(it, W, H, S, n) {
      const cx = it.x * W + it.ox * S, cy = it.y * H + it.oy * S;
      const rad = it.d * S / 2;
      const a0 = it.rot - Math.PI / 2;
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        pts.push(cx + Math.cos(a0 + u * it.span) * rad, cy + Math.sin(a0 + u * it.span) * rad);
      }
      return pts;
    }

    function drawItem(it, col, W, H, S) {
      if (it.a <= 0.004) return;
      ctx.globalAlpha = clamp(it.a, 0, 1);
      if (it.kind === 'rect') {
        const w = Math.max(1, it.w * S), h = Math.max(1, it.h * S);
        ctx.save();
        ctx.translate(it.x * W + it.ox * S, it.y * H + it.oy * S);
        if (it.rot) ctx.rotate(it.rot);
        ctx.fillStyle = col;
        roundRectPath(ctx, -w / 2, -h / 2, w, h, it.r * S);
        ctx.fill();
        ctx.restore();
        return;
      }
      if (it.d * S < 1.2) return;
      const pts = arcPoints(it, W, H, S, 96);
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1, it.lw * S);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
      ctx.stroke();
    }

    function draw(t) {
      const { W, H, S, dpr } = view;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const st = build(t);
      const sf = st.p.i + st.p.s;
      const i1 = Math.min(FG.length - 1, st.p.i + 1);
      const ex = inv(TIMES[LAST], END, t);   /* 环成之后：浅灰渐隐、主弧扩至第二屏轨道 */
      const k = easeOutCubic(ex);

      if (ex <= 0) {
        /* 底色：OKLab 弧长均分 */
        ctx.globalAlpha = 1;
        ctx.fillStyle = rgbCss(palette(sf / LAST));
        ctx.fillRect(0, 0, W, H);
      } else {
        ctx.clearRect(0, 0, W, H);
        /* 浅灰不是瞬间切走，而是在主弧对齐轨道时逐渐露出暗色舞台 */
        ctx.globalAlpha = 1 - smoothstep(ex);
        ctx.fillStyle = rgbCss(palette(1));
        ctx.fillRect(0, 0, W, H);

        const scale = lerp(1, 1 / RING_SCALE, k);
        const arc = items[9];
        arc.d *= scale;
        arc.a *= 1 - k;
        for (let i = 0; i < 9; i++) {
          const it = items[i];
          it.a *= 1 - k;
          it.ox *= scale;
          it.oy *= scale;
        }
      }

      /* 墨线在浅灰上成形；随着暗色显露转为纸白，与第二屏轨道一致 */
      const fg0 = lerp(FG[st.p.i], FG[i1], easeSemi(st.p.s, I.ease));
      const fg = lerp(fg0, 1, k);
      const col = rgbCss(mixRgb(INK, PAPER, fg));

      /* 构成网格：极淡，前两幕最明显 */
      const gridA = 0.045 * clamp(1 - Math.abs(sf - 1) / 2.2, 0, 1) * (1 - ex);
      if (gridA > 0.002) {
        ctx.globalAlpha = gridA;
        ctx.strokeStyle = col;
        ctx.lineWidth = 0.6;
        const step = S / 12;
        ctx.beginPath();
        for (let x = (W / 2) % step; x < W; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
        for (let y = (H / 2) % step; y < H; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
        ctx.stroke();
      }

      /* S0 开头：点从无到有 */
      const intro = clamp(t / 0.3, 0, 1);
      drawItem(items[9], col, W, H, S);
      for (let k = 0; k < 9; k++) {
        if (t < 0.3) { const a = items[k].a; items[k].a *= intro; drawItem(items[k], col, W, H, S); items[k].a = a; }
        else drawItem(items[k], col, W, H, S);
      }

      /* 扫掠线：垂直于扫掠方向，位置与元素变形的前沿一致 */
      if (st.p.s > 0) {
        const c = Math.cos(st.ang), s = Math.sin(st.ang);
        const along = (st.q - 0.5) * 1.2;
        const px = (0.5 + along * c) * W, py = (0.5 + along * s) * H;
        const len = Math.hypot(W, H);
        ctx.globalAlpha = 0.28 * Math.sin(Math.PI * st.p.s);
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px + s * len, py - c * len);
        ctx.lineTo(px - s * len, py + c * len);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      return t >= END;
    }

    resize();
    return { resize, draw, END };
  }

  global.TourIntro = { make, END, TIMES, TRANS, palette, PALETTE_HEX };
})(window);
