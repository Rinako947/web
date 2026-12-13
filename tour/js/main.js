/* tour/js/main.js — 冷冽极简第二屏：靠左大立绘与短促轮廓出场
   双层几何轨道、镜像引线导航、四层独立视差，以及开场主弧向暗色舞台的交接。 */
(function (global) {
  'use strict';

  const C = global.TourCore;
  const CFG = global.TOUR_CONFIG;
  const { clamp, lerp, inv, mod, smoothstep, easeSemi, easeOutCubic, noise1, makeRng, hexToRgb, rgbCss, Spring, TAU } = C;
  const doc = document;
  const root = doc.documentElement;
  const $ = id => doc.getElementById(id);

  const els = {
    scene: $('scene'), world: $('world'),
    backgroundPlane: $('background-plane'), orbitPlane: $('orbit-plane'), actorPlane: $('actor-plane'),
    actor: $('actor'), img: doc.querySelector('.actor__img'),
    nav: $('nav'), spiral: $('spiral'), spiralPath: $('spiral-path'), spiralInner: $('spiral-inner'),
    rotator: $('orbit-rotator'), ticks: $('orbit-ticks'), geometry: $('geometry'), geometryLine: $('geometry-line'),
    intro: $('intro'), introCanvas: $('intro-canvas'), skip: $('skip'), replay: $('replay'),
    back: $('particles-back'), front: $('particles-front'), hint: doc.querySelector('.hint')
  };

  /* ?intro=0 从环成处开始 · ?freeze=秒 定格 · ?settle=1 完成态 · ?motion=reduce|full */
  const Q = new URLSearchParams(global.location.search);
  const DEBUG = {
    skipIntro: Q.get('intro') === '0',
    freeze: Q.has('freeze') ? Math.max(0, parseFloat(Q.get('freeze')) || 0) : null,
    pose: Q.get('pose'),
    settle: Q.get('settle') === '1',
    motion: Q.get('motion')
  };

  Object.keys(CFG.palette).forEach(k => root.style.setProperty('--' + k, CFG.palette[k]));

  const mq = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const fineMQ = global.matchMedia ? global.matchMedia('(hover: hover) and (pointer: fine)') : null;
  let reduced = !!(mq && mq.matches);
  if (DEBUG.motion === 'reduce') reduced = true;
  if (DEBUG.motion === 'full') reduced = false;
  if (mq && mq.addEventListener) {
    mq.addEventListener('change', ev => {
      if (DEBUG.motion) return;
      reduced = ev.matches;
      if (reduced && stage !== 'boot') {
        if (stage === 'intro') skipIntro();
        stageT = 1e3;
      }
    });
  }

  const I = CFG.intro;
  const R = I.reveal;
  const RING_T = I.times[I.times.length - 1];
  const view = { W: 1, H: 1, A: 1, dpr: 1, narrow: false, actorX: 0.39, actorY: 0.5 };

  function measure() {
    view.W = global.innerWidth;
    view.H = global.innerHeight;
    view.dpr = Math.min(global.devicePixelRatio || 1, 2);
    view.A = els.actor.offsetWidth || Math.min(view.H * 0.9, 1040);
    view.narrow = view.W <= 760;
    const P = CFG.composition;
    view.actorX = view.narrow ? P.narrowX : P.x;
    view.actorY = view.narrow ? P.narrowY : P.y;
    els.actor.style.left = (view.actorX * 100).toFixed(2) + '%';
    els.actor.style.top = (view.actorY * 100).toFixed(2) + '%';
    /* 桌面主弧与靠左轨道共用圆心、直径；窄屏轨道隐藏，保留居中的开场环。 */
    I.ring.x = view.narrow ? 0.5 : view.actorX;
    I.ring.y = view.narrow ? 0.5 : view.actorY;
    I.ring.d = view.narrow ? 0.58 : CFG.orbit.radius * 2 * view.A / Math.min(view.W, view.H);
  }

  /* ---------- 轻微推近相机 + 原有拖动视点 ---------- */
  const cam = { zoom: 1, cx: 0.5, cy: 0.5, e: 0 };
  const dragS = { x: new Spring(1.3, 0.9), y: new Spring(1.3, 0.9) };
  let dragging = null;

  function poseAt(e) {
    const m = CFG.camera.mid, c = CFG.camera.close;
    const zoom = lerp(m.scale, c.scale, e);
    const ax = lerp(m.ax, c.ax, e), ay = lerp(m.ay, c.ay, e);
    return { zoom, cx: 0.5 - (ax - 0.5) / zoom, cy: 0.5 - (ay - 0.5) / zoom };
  }

  function applyCamera() {
    const p = poseAt(cam.e);
    cam.zoom = p.zoom;
    cam.cx = p.cx + dragS.x.value;
    cam.cy = p.cy + dragS.y.value;
    const tx = view.W * 0.5 - cam.cx * view.W * cam.zoom;
    const ty = view.H * 0.5 - cam.cy * view.H * cam.zoom;
    els.world.style.transform = 'translate3d(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px,0) scale(' + cam.zoom.toFixed(4) + ')';
  }

  function actorBox(e) {
    const p = e === undefined ? cam : poseAt(e);
    const s = view.A * p.zoom;
    const cx = (view.W * 0.5 - p.cx * view.W) * p.zoom + view.actorX * view.W;
    const cy = (view.H * 0.5 - p.cy * view.H) * p.zoom + view.actorY * view.H;
    return { x: cx - s / 2, y: cy - s / 2, s };
  }

  function faceScreen() {
    const b = actorBox(), f = CFG.rig.face;
    return [b.x + f.u * b.s, b.y + f.v * b.s];
  }

  /* ---------- 贴合 PNG 透明轮廓的纯描边：挖掉本体，绝不用矩形边框 ---------- */
  let outline = null;
  let lastBodyAlpha = -1, lastOutlineKey = '';

  function makeOutline(size) {
    const base = doc.createElement('canvas');
    base.width = base.height = size;
    base.getContext('2d').drawImage(els.img, 0, 0, size, size);
    const cv = doc.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    const r = Math.max(1.5, size / 420);
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * TAU;
      ctx.drawImage(base, Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.drawImage(base, 0, 0);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(base, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = CFG.palette.paper;
    ctx.fillRect(0, 0, size, size);
    return cv;
  }

  function buildOutline() {
    if (outline) outline.remove();
    outline = makeOutline(Math.max(2, Math.round(view.A * view.dpr)));
    outline.className = 'actor__outline';
    outline.setAttribute('aria-hidden', 'true');
    els.actor.appendChild(outline);
    lastOutlineKey = '';
  }

  /* ---------- 低亮、低密度尘点 ---------- */
  function makeSprite() {
    const cv = doc.createElement('canvas');
    cv.width = cv.height = 64;
    const g2 = cv.getContext('2d');
    const g = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
    const c = hexToRgb(CFG.palette.paper);
    g.addColorStop(0, rgbCss(c, 1));
    g.addColorStop(0.3, rgbCss(c, 0.85));
    g.addColorStop(1, rgbCss(c, 0));
    g2.fillStyle = g;
    g2.fillRect(0, 0, 64, 64);
    return cv;
  }

  function makeParticles(cv, cfg, sprite, seed) {
    const ctx = cv.getContext('2d');
    const rng = makeRng(seed);
    const ps = [];
    for (let i = 0; i < cfg.n; i++) {
      ps.push({
        x: rng(), y: rng(), r: lerp(cfg.r[0], cfg.r[1], rng()),
        a: lerp(cfg.alpha[0], cfg.alpha[1], rng()), v: lerp(cfg.speed[0], cfg.speed[1], rng()),
        ph: rng() * TAU, tw: lerp(0.35, 1.1, rng()), sw: lerp(0.004, 0.012, rng())
      });
    }
    return {
      resize(w, h, dpr) {
        cv.width = Math.max(2, Math.round(w * dpr));
        cv.height = Math.max(2, Math.round(h * dpr));
      },
      draw(t, ox, oy, w, h, dpr) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        for (let i = 0; i < ps.length; i++) {
          const p = ps[i];
          const x = mod(p.x + Math.sin(t * p.tw + p.ph) * p.sw + ox, 1) * w;
          const y = mod(p.y - t * p.v + oy, 1) * h;
          ctx.globalAlpha = clamp(p.a * (0.62 + 0.38 * Math.sin(t * p.tw * 1.7 + p.ph * 2)), 0, 1);
          ctx.drawImage(sprite, x - p.r, y - p.r, p.r * 2, p.r * 2);
        }
        ctx.globalAlpha = 1;
      }
    };
  }

  const sprite = makeSprite();
  const backP = makeParticles(els.back, CFG.particles.back, sprite, 20261113);
  const frontP = makeParticles(els.front, CFG.particles.front, sprite, 325);

  /* ---------- 双层轨道、几何背景与镜像导航 ---------- */
  let navLinks = [];
  let railTimers = [];
  let railOn = false, navOn = false;
  let orbitAngle = I.gap.at + I.gap.width / 2;
  let orbitVelocity = CFG.orbit.speed;
  let lastOrbitTransform = '';

  function syncNav() {
    const all = Array.from(els.nav.querySelectorAll('.nav__link'));
    navLinks = all.slice(0, CFG.tour.length);
    navLinks.forEach((a, i) => {
      const it = CFG.tour[i];
      a.href = it.href;
      a.querySelector('.nav__num').textContent = it.num;
      a.querySelector('.nav__zh').textContent = it.zh;
      if (it.external) { a.target = '_blank'; a.rel = 'noopener'; }
      else { a.removeAttribute('target'); a.removeAttribute('rel'); }
    });
  }

  function setCircle(el, cx, cy, r) {
    el.setAttribute('cx', cx.toFixed(2));
    el.setAttribute('cy', cy.toFixed(2));
    el.setAttribute('r', r.toFixed(2));
  }

  function setOrbitTransform() {
    const value = 'rotate(' + orbitAngle.toFixed(3) + ' ' + (view.actorX * view.W).toFixed(2) + ' ' + (view.actorY * view.H).toFixed(2) + ')';
    if (value !== lastOrbitTransform) {
      els.rotator.setAttribute('transform', value);
      lastOrbitTransform = value;
    }
  }

  function buildOrbit() {
    const cx = view.actorX * view.W, cy = view.actorY * view.H, r = view.A * CFG.orbit.radius;
    els.spiral.setAttribute('viewBox', '0 0 ' + view.W + ' ' + view.H);
    els.spiral.setAttribute('preserveAspectRatio', 'none');
    setCircle(els.spiralPath, cx, cy, r);
    setCircle(els.spiralInner, cx, cy, r * CFG.orbit.inner);
    setOrbitTransform();

    els.ticks.replaceChildren();
    for (let i = 0; i < 8; i++) {
      const a = (i * 45 + 15) * Math.PI / 180;
      const line = doc.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', (cx + Math.cos(a) * (r - 3)).toFixed(2));
      line.setAttribute('y1', (cy + Math.sin(a) * (r - 3)).toFixed(2));
      line.setAttribute('x2', (cx + Math.cos(a) * (r + 4)).toFixed(2));
      line.setAttribute('y2', (cy + Math.sin(a) * (r + 4)).toFixed(2));
      els.ticks.appendChild(line);
    }

    els.geometry.setAttribute('viewBox', '0 0 ' + view.W + ' ' + view.H);
    els.geometry.setAttribute('preserveAspectRatio', 'none');
    const points = [
      [cx - r * 1.18, cy + r * 0.58],
      [cx + r * 1.18, cy - r * 0.58],
      [cx + r * 0.78, cy + r * 0.45]
    ];
    els.geometryLine.setAttribute('x1', points[0][0].toFixed(2));
    els.geometryLine.setAttribute('y1', points[0][1].toFixed(2));
    els.geometryLine.setAttribute('x2', points[1][0].toFixed(2));
    els.geometryLine.setAttribute('y2', points[1][1].toFixed(2));
    els.geometry.querySelectorAll('circle').forEach((dot, i) => {
      dot.setAttribute('cx', points[i][0].toFixed(2));
      dot.setAttribute('cy', points[i][1].toFixed(2));
    });
  }

  function updateOrbit(dt) {
    const target = (hoverEl || focusEl) ? CFG.orbit.hoverSpeed : CFG.orbit.speed;
    orbitVelocity = lerp(orbitVelocity, target, Math.min(1, dt * 4.5));
    if (railOn && !reduced) orbitAngle = mod(orbitAngle + dt * orbitVelocity, 360);
    setOrbitTransform();
  }

  function layoutNav() {
    if (view.narrow) {
      navLinks.forEach(a => { a.style.removeProperty('--x'); a.style.removeProperty('--y'); });
      return;
    }
    const box = actorBox();
    const cx = box.x + box.s / 2, cy = box.y + box.s / 2;
    const r = box.s * CFG.orbit.radius;
    navLinks.forEach((a, i) => {
      const angle = CFG.orbit.slots[i] * Math.PI / 180;
      const x = cx + Math.cos(angle) * r;
      const y = clamp(cy + Math.sin(angle) * r, 64, view.H - 64);
      a.classList.toggle('is-left', Math.cos(angle) < 0);
      a.style.setProperty('--x', x.toFixed(2) + 'px');
      a.style.setProperty('--y', y.toFixed(2) + 'px');
    });
  }

  function showRail() {
    railOn = true;
    root.style.setProperty('--rail', 1);
    root.style.setProperty('--backdrop', 0.05);
  }

  function showNav(instant) {
    if (navOn) return;
    navOn = true;
    navLinks.forEach((a, i) => {
      if (instant || reduced) a.classList.add('is-on');
      else railTimers.push(global.setTimeout(() => a.classList.add('is-on'), i * R.stagger));
    });
  }

  function hideRail() {
    railOn = navOn = false;
    railTimers.forEach(id => global.clearTimeout(id));
    railTimers = [];
    root.style.setProperty('--rail', 0);
    root.style.setProperty('--backdrop', 0);
    navLinks.forEach(a => a.classList.remove('is-on'));
  }

  /* ---------- 角色状态 ---------- */
  const st = { t: 0, breath: 0, lean: 0, look: { x: 0, y: 0 }, lag: { x: 0, y: 0 }, hop: 0, life: 0 };
  const sp = {
    lookX: new Spring(2.2, 0.8), lookY: new Spring(2.2, 0.8),
    lagX: new Spring(1.1, 0.6), lagY: new Spring(1.1, 0.6),
    lean: new Spring(0.7, 0.6), hop: new Spring(3.4, 0.35)
  };
  const TINT = hexToRgb(CFG.palette.mist);
  const pointer = { x: 0, y: 0, t: -1e9 };
  let hoverEl = null, focusEl = null;

  function gazeTarget() {
    const el = focusEl || hoverEl;
    if (!el && clock - pointer.t > 3.2) {
      return [(noise1(st.t * 0.23) - 0.5) * 0.5, (noise1(st.t * 0.19 + 9.1) - 0.5) * 0.32];
    }
    let px = pointer.x, py = pointer.y;
    if (el) {
      const r = el.querySelector('.nav__tick').getBoundingClientRect();
      px = r.left + r.width / 2;
      py = r.top + r.height / 2;
    }
    const f = faceScreen();
    return [clamp((px - f[0]) / (view.W * 0.4), -1, 1), clamp((py - f[1]) / (view.H * 0.4), -1, 1)];
  }

  /* ---------- 四层鼠标视差：只写专用容器，不覆盖拖动、入场或导航 transform ---------- */
  const parallax = { tx: 0, ty: 0, x: 0, y: 0 };
  let lastParallaxKey = '';

  function resetParallaxTarget() { parallax.tx = parallax.ty = 0; }

  function applyParallax(dt) {
    const enabled = !reduced && !!fineMQ && fineMQ.matches && stage === 'stage';
    if (!enabled) resetParallaxTarget();
    if (enabled) {
      const f = Math.min(1, dt * 7);
      parallax.x = lerp(parallax.x, parallax.tx, f);
      parallax.y = lerp(parallax.y, parallax.ty, f);
    } else {
      parallax.x = parallax.y = 0;
    }
    const L = CFG.camera.layers;
    const key = parallax.x.toFixed(3) + '|' + parallax.y.toFixed(3);
    if (key === lastParallaxKey) return;
    lastParallaxKey = key;
    els.backgroundPlane.style.transform = 'translate3d(' + (parallax.x * L.back).toFixed(2) + 'px,' + (parallax.y * L.back).toFixed(2) + 'px,0)';
    els.orbitPlane.style.transform = 'translate3d(' + (parallax.x * L.orbit).toFixed(2) + 'px,' + (parallax.y * L.orbit).toFixed(2) + 'px,0)';
    els.actorPlane.style.transform = 'translate3d(' + (parallax.x * L.actor).toFixed(2) + 'px,' + (parallax.y * L.actor).toFixed(2) + 'px,0)';
    els.nav.style.transform = 'translate3d(' + (parallax.x * L.nav).toFixed(2) + 'px,' + (parallax.y * L.nav).toFixed(2) + 'px,0)';
  }

  /* ---------- 交互：保留拖动、注视、点击、键盘 ---------- */
  els.scene.addEventListener('pointerdown', ev => {
    if (ev.target.closest('a, button')) return;
    resetParallaxTarget();
    dragging = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
    try { els.scene.setPointerCapture(ev.pointerId); } catch (err) { /* 不影响拖动 */ }
  });

  els.scene.addEventListener('pointermove', ev => {
    pointer.x = ev.clientX;
    pointer.y = ev.clientY;
    pointer.t = clock;
    if (ev.pointerType === 'mouse' && fineMQ && fineMQ.matches && !reduced && stage === 'stage' && !dragging) {
      parallax.tx = clamp(ev.clientX / view.W * 2 - 1, -1, 1);
      parallax.ty = clamp(ev.clientY / view.H * 2 - 1, -1, 1);
    } else if (ev.pointerType === 'touch') {
      resetParallaxTarget();
    }
    if (!dragging || ev.pointerId !== dragging.id) return;
    const D = CFG.camera.drag;
    dragS.x.set(clamp(dragS.x.value - (ev.clientX - dragging.x) / view.W / cam.zoom, -D.maxX, D.maxX));
    dragS.y.set(clamp(dragS.y.value - (ev.clientY - dragging.y) / view.H / cam.zoom, -D.maxY, D.maxY));
    dragging.x = ev.clientX;
    dragging.y = ev.clientY;
  });

  els.scene.addEventListener('pointerleave', resetParallaxTarget);
  const endDrag = ev => {
    if (dragging && ev.pointerId === dragging.id) dragging = null;
    resetParallaxTarget();
  };
  els.scene.addEventListener('pointerup', endDrag);
  els.scene.addEventListener('pointercancel', endDrag);
  els.actor.addEventListener('click', () => { sp.hop.velocity = 3; });

  function bindNav() {
    navLinks.forEach(a => {
      a.addEventListener('pointerenter', ev => {
        if (ev.pointerType === 'mouse' && fineMQ && fineMQ.matches) hoverEl = a;
      });
      a.addEventListener('pointerleave', () => { if (hoverEl === a) hoverEl = null; });
      a.addEventListener('focus', () => { focusEl = a; });
      a.addEventListener('blur', () => { if (focusEl === a) focusEl = null; });
    });
  }

  doc.addEventListener('keydown', ev => {
    if (stage === 'intro') {
      if (ev.key === 'Escape' || ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); skipIntro(); }
      return;
    }
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    const cur = navLinks.indexOf(doc.activeElement);
    const step = ev.key === 'ArrowDown' ? 1 : -1;
    const next = cur < 0 ? (step > 0 ? 0 : navLinks.length - 1) : mod(cur + step, navLinks.length);
    navLinks[next].focus();
    ev.preventDefault();
  });

  els.skip.addEventListener('click', skipIntro);
  els.replay.addEventListener('click', () => {
    if (reduced || !intro) return;
    hideRail();
    revealed = false;
    els.scene.classList.remove('is-revealed');
    root.style.setProperty('--hud', 0);
    root.style.setProperty('--glow', 0);
    orbitAngle = I.gap.at + I.gap.width / 2;
    orbitVelocity = CFG.orbit.speed;
    setOrbitTransform();
    Object.values(sp).forEach(spring => spring.set(0));
    dragS.x.set(0);
    dragS.y.set(0);
    st.t = st.breath = st.lean = st.hop = st.life = 0;
    st.look.x = st.look.y = st.lag.x = st.lag.y = 0;
    pointer.t = -1e9;
    hoverEl = focusEl = null;
    prevCx = 0.5;
    cam.e = 0;
    lastCam = '';
    lastScale = -1;
    lastBodyAlpha = -1;
    lastOutlineKey = '';
    if (actor) actor.canvas.style.opacity = '0';
    if (outline) {
      outline.style.opacity = '0';
      outline.style.visibility = 'hidden';
      outline.style.transform = 'scale(1)';
      outline.style.filter = 'none';
    }
    els.intro.classList.remove('is-done', 'is-gone');
    els.skip.classList.remove('is-hidden');
    intro.resize();
    introT = 0;
    stage = 'intro';
    resetParallaxTarget();
    parallax.x = parallax.y = 0;
    lastParallaxKey = '';
    applyCamera();
    applyParallax(0);
  });

  /* ---------- 开场 ↔ 第二屏 ---------- */
  let stage = 'boot';
  let intro = null, actor = null;
  let introT = 0, stageT = 0, clock = 0, last = 0, prevCx = 0.5;
  let revealed = false;
  let lastCam = '', lastScale = -1;

  function endIntro() {
    stage = 'stage';
    stageT = 0;
    els.intro.classList.add('is-done');
    els.skip.classList.add('is-hidden');
    global.setTimeout(() => els.intro.classList.add('is-gone'), 280);
  }

  function skipIntro() {
    if (stage !== 'intro') return;
    intro.draw(I.end);
    endIntro();
  }

  function frame(ts) {
    requestAnimationFrame(frame);
    const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0;
    last = ts;
    clock += dt;

    if (stage === 'intro') {
      introT = DEBUG.freeze !== null ? DEBUG.freeze : introT + dt;
      const done = intro.draw(introT);
      if (done && DEBUG.freeze === null) endIntro();
    } else {
      stageT += dt;
    }

    const since = (stage === 'intro' ? introT : I.end + stageT) - RING_T;
    const shown = since > 0;
    const instant = reduced || DEBUG.settle;
    const fade = instant ? 1 : easeOutCubic(inv(R.delay, R.delay + R.fade, since));
    const life = instant ? 1 : smoothstep(inv(R.delay + 0.05, R.delay + R.fade + 0.24, since));
    const spread = clamp(inv(R.delay, R.delay + R.spread, since), 0, 1);
    const outlineIn = smoothstep(inv(R.outline, R.outline + 0.035, since));
    const outlineAlpha = instant ? 0 : 0.62 * outlineIn * (1 - smoothstep(spread));
    const outlineScale = spread >= 1 ? 1 : 1 + 0.028 * easeOutCubic(spread);
    const outlineBlur = spread > 0 && spread < 1 ? 1.1 * smoothstep(spread) : 0;

    let e = easeSemi(inv(R.delay, R.delay + R.camera, since), CFG.camera.ease);
    if (instant) e = 1;
    if (DEBUG.pose === 'mid') e = 0;
    if (DEBUG.pose === 'close') e = 1;
    cam.e = e;
    if (!dragging) { dragS.x.step(dt, 0); dragS.y.step(dt, 0); }
    applyCamera();
    applyParallax(dt);

    const camKey = cam.e.toFixed(4) + '|' + dragS.x.value.toFixed(4) + '|' + dragS.y.value.toFixed(4);
    if (camKey !== lastCam) { lastCam = camKey; layoutNav(); }
    if (!shown) return;

    if (!revealed && since >= R.delay) {
      revealed = true;
      root.style.setProperty('--glow', 1);
    }
    if (!railOn && since >= R.rail) showRail();
    if (since >= R.hud) {
      root.style.setProperty('--hud', 1);
      els.scene.classList.add('is-revealed');
    }
    if (since >= R.nav) showNav(DEBUG.settle);

    st.t += dt * (reduced ? 0 : 1);
    st.life = life;
    st.breath = Math.sin(st.t * 1.5) * (reduced ? 0 : 1) * life;
    const cvx = dt > 0 ? (cam.cx - prevCx) / dt : 0;
    prevCx = cam.cx;
    st.lean = sp.lean.step(dt,
      clamp(cvx * 9, -1, 1) * (reduced ? 0 : 1) + (noise1(st.t * 0.21) - 0.5) * (reduced ? 0 : 0.28)) * life;
    const g = gazeTarget();
    const lk = (reduced ? 0 : 1) * life;
    st.look.x = sp.lookX.step(dt, g[0] * lk);
    st.look.y = sp.lookY.step(dt, g[1] * lk);
    st.lag.x = sp.lagX.step(dt, st.look.x);
    st.lag.y = sp.lagY.step(dt, st.look.y);
    st.hop = sp.hop.step(dt, 0) * life;
    actor.draw(st, TINT, lerp(0.12, 0, fade), 1);
    if (fade !== lastBodyAlpha) {
      actor.canvas.style.opacity = fade.toFixed(3);
      lastBodyAlpha = fade;
    }

    /* 纯轮廓先显；随后短位移、轻缩放、轮廓外扩淡出与轻推镜共同收定。 */
    const scale = lerp(R.scale, 1, fade);
    if (fade !== lastScale) {
      els.actor.style.transform = 'translate(-50%, -50%) translate3d(0,' + ((1 - fade) * R.shift).toFixed(2) + 'px,0) scale(' + scale.toFixed(4) + ')';
      lastScale = fade;
    }
    if (outline) {
      const visibility = outlineAlpha > 0.002 ? 'visible' : 'hidden';
      const key = [outlineAlpha.toFixed(3), outlineScale.toFixed(4), outlineBlur.toFixed(2), visibility].join('|');
      if (key !== lastOutlineKey) {
        outline.style.opacity = outlineAlpha.toFixed(3);
        outline.style.visibility = visibility;
        outline.style.transform = 'scale(' + outlineScale.toFixed(4) + ')';
        outline.style.filter = outlineBlur > 0.01 ? 'blur(' + outlineBlur.toFixed(2) + 'px)' : 'none';
        lastOutlineKey = key;
      }
    }

    updateOrbit(dt);

    const mp = poseAt(0);
    const dxn = cam.cx - mp.cx, dyn = cam.cy - mp.cy;
    const pt = clock * (reduced ? 0 : 1);
    backP.draw(pt, -dxn * CFG.camera.parallax.back, -dyn * CFG.camera.parallax.back, view.W, view.H, view.dpr);
    frontP.draw(pt, -dxn * CFG.camera.parallax.front, -dyn * CFG.camera.parallax.front, view.W, view.H, view.dpr);

    /* 冷暗背光固定在胸腰后侧，不再跟随面部或照亮顶部。 */
    const b = actorBox();
    const gx = ((b.x + b.s * 0.5) / view.W * 100).toFixed(1) + '%';
    const gy = ((b.y + b.s * 0.49) / view.H * 100).toFixed(1) + '%';
    root.style.setProperty('--glow-x', gx);
    root.style.setProperty('--glow-y', gy);
  }

  function resizeAll() {
    measure();
    if (actor) {
      actor.resize(view.A * view.dpr, view.A * view.dpr);
      buildOutline();
    }
    backP.resize(view.W, view.H, view.dpr);
    frontP.resize(view.W, view.H, view.dpr);
    if (stage === 'intro' && intro) intro.resize();
    buildOrbit();
    lastCam = '';
    layoutNav();
    applyCamera();
    applyParallax(0);
  }

  global.addEventListener('resize', resizeAll);
  if (fineMQ && fineMQ.addEventListener) fineMQ.addEventListener('change', resetParallaxTarget);

  function boot() {
    if (DEBUG.settle) root.classList.add('is-settled');
    syncNav();
    bindNav();
    if (fineMQ && !fineMQ.matches) els.hint.textContent = '拖动 · 触摸';
    resizeAll();
    actor = global.TourActor.makeActor(els.actor, els.img);
    actor.resize(view.A * view.dpr, view.A * view.dpr);
    buildOutline();
    intro = global.TourIntro.make(els.introCanvas);

    if (reduced || DEBUG.settle) {
      els.intro.classList.add('is-gone');
      els.skip.classList.add('is-hidden');
      stage = 'stage';
      stageT = 1e3;
    } else if (DEBUG.skipIntro) {
      els.intro.classList.add('is-gone');
      els.skip.classList.add('is-hidden');
      stage = 'stage';
      stageT = RING_T - I.end;
    } else {
      intro.draw(0);
      els.intro.classList.add('is-live');
      stage = 'intro';
      if (DEBUG.freeze !== null) els.skip.classList.add('is-hidden');
    }
    requestAnimationFrame(frame);
  }

  if (els.img.complete && els.img.naturalWidth) boot();
  else els.img.addEventListener('load', boot, { once: true });
})(window);
