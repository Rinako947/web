/* 导览：画布、立绘与文字共用一条可跳转、可重播的时间轴。 */
(function (global) {
  'use strict';
  const { clamp, lerp, inv, smoothstep, easeOutCubic, Spring, mod } = global.TourCore;
  const CFG = global.TOUR_CONFIG;
  const I = CFG.intro, R = I.reveal, ringTime = I.times[I.times.length - 1];
  const root = document.documentElement;
  const $ = id => document.getElementById(id);
  const scene = $('scene'), canvas = $('intro-canvas');
  const figure = $('actor'), plane = $('actor-plane'), img = figure.querySelector('img');
  const index = $('index'), links = Array.from($('nav').querySelectorAll('a'));
  const skip = $('skip'), replay = $('replay'), hud = scene.querySelector('.hud');
  const backdropTitle = $('backdrop-title');
  const titleLine = $('title-line'), titleText = backdropTitle.querySelector('text');
  const titleMask = $('title-cut'), titleMaskImg = $('title-cut-img'), titleCutLead = $('title-cut-lead');
  const symbols = scene.querySelectorAll('.sequence i');
  const motion = global.matchMedia('(prefers-reduced-motion: reduce)');
  const q = new URLSearchParams(location.search);
  const freeze = q.has('freeze') ? Math.max(0, Number(q.get('freeze')) || 0) : null;
  let reduced = q.get('motion') === 'reduce' || (q.get('motion') !== 'full' && motion.matches);
  let time = reduced || q.get('settle') === '1' ? I.end : q.get('intro') === '0' ? ringTime : freeze ?? 0;
  let playing = time < I.end && freeze === null;
  const intro = global.TourIntro.make(canvas);
  let last = 0, lastDraw = -1, hover = null;
  const view = { w: 0, h: 0, x: 0, y: 0, size: 0, radius: 0 };
  const pointer = { x: 0, y: 0, age: Infinity };
  /* 立绘不再做网格扭曲：只保留指针驱动的轻微视差（画布与立绘层反向平移几像素）。 */
  const sp = {
    lookX: new Spring(2.2, .8), lookY: new Spring(2.2, .8),
    lagX: new Spring(1.1, .6), lagY: new Spring(1.1, .6)
  };
  const st = { look: { x: 0, y: 0 }, lag: { x: 0, y: 0 }, life: 0 };
  const offset = (x, y) => `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)`;

  function resize() {
    view.w = scene.clientWidth; view.h = scene.clientHeight;
    // 开场与终页共用人物最终落点：小球一出现就在终幕星球的位置，环就地成形，不需要整体位移。
    view.x = figure.offsetLeft; view.y = figure.offsetTop; view.size = figure.offsetWidth;
    view.radius = Math.min(view.size * .46, view.w * .48);
    intro.resize(view.x, view.y, view.radius);
    // 只把落在星球淡紫纹延长线上的字裁掉：同一法向（156deg = TILT -24°）、同一周期（radius * .024）
    // 且按星球条纹的实际相位对齐；延长线之外（其余 67%）字形完整保留。
    // 裁切只发生在纹理实际覆盖的那条斜带内：从纹理最高处切线（局部 y' = cut = .39r）到星球最低点
    // 切线（y' = r）之间；斜带之外的字完全不动。
    const pitch = Math.max(4, view.radius * .024);
    const gx = Math.sin(156 * Math.PI / 180), gy = -Math.cos(156 * Math.PI / 180);
    const planetR = view.radius * 1.55 / 2;
    const K = planetR + gx * view.x + gy * view.y;
    const step = pitch * .33;
    const mod = (v, n) => ((v % n) + n) % n;
    const P = mod(K - step, pitch);
    const f = v => v.toFixed(2) + 'px';
    // 透明 = 裁掉（落在淡紫纹延长线上的部分）；黑 = 保留。
    const stripe = P + step <= pitch
      ? `repeating-linear-gradient(156deg, #000 0 ${f(P)}, transparent ${f(P)} ${f(P + step)}, #000 ${f(P + step)} ${f(pitch)})`
      : `repeating-linear-gradient(156deg, transparent 0 ${f(P + step - pitch)}, #000 ${f(P + step - pitch)} ${f(P)}, transparent ${f(P)} ${f(pitch)})`;
    // 斜纹只作用于纹理带内：T0 = 最高纹线（y'=cut=.39r）→ T1 = 最低点切线（y'=r），带外全保留。
    const G = gx * view.x + gy * view.y;
    const T0 = G + planetR * .39, T1 = G + planetR;
    const gate = `linear-gradient(156deg, #000 0 ${f(T0)}, transparent ${f(T0)} ${f(T1)}, #000 ${f(T1)})`;
    // 两层遮罩取并集（默认 add）：带内由条纹层决定，带外由 gate 的黑色整块保留。
    const mask = `${stripe}, ${gate}`;
    backdropTitle.style.webkitMaskImage = mask;
    backdropTitle.style.maskImage = mask;
    backdropTitle.style.webkitMaskRepeat = backdropTitle.style.maskRepeat = 'no-repeat';
    backdropTitle.style.webkitMaskSize = backdropTitle.style.maskSize = '100% 100%';
    // 标题拉直、横贯整屏（textLength = 视口宽），竖屏略压到画面下方给人物让位；
    // 人物所在的整块区域由 title-mask.png 从遮罩里挖掉，文字不穿过角色。
    // 先按预估高度落一版直线，再按实测 bbox 回补偏移，让整行字的视觉中心落在预定高度。
    const { w, h } = view;
    const yc = h * (w <= h ? .585 : .5);
    const line = y => `M0 ${y} L${w} ${y}`;
    titleLine.setAttribute('d', line(yc));
    titleText.setAttribute('textLength', w);
    const box = titleText.getBBox();
    const shift = yc - (box.y + box.height / 2);
    titleLine.setAttribute('d', line(yc + shift));
    titleMask.setAttribute('width', w);
    titleMask.setAttribute('height', h);
    // 遮罩图与立绘盒重合：view.x / view.y 是人物中心（transform 不改变 offset 读数），换成盒的左上角。
    const boxLeft = view.x - view.size / 2;
    titleMaskImg.setAttribute('x', boxLeft);
    titleMaskImg.setAttribute('y', view.y - view.size / 2);
    titleMaskImg.setAttribute('width', view.size);
    titleMaskImg.setAttribute('height', view.size);
    // 剪影左缘只到屏幕内 4–9px 时，标题首字母会在最左侧漏出一条细缝；直接把剪影左侧整条挖掉。
    // 竖屏时标题位于人物下方、不与剪影相交，不能加这条（否则会把开头的 S 一起盖掉）。
    const lead = w > h ? Math.max(0, boxLeft + view.size * .30) : 0;
    titleCutLead.setAttribute('x', 0);
    titleCutLead.setAttribute('y', 0);
    titleCutLead.setAttribute('width', lead);
    titleCutLead.setAttribute('height', lead ? h : 0);
    lastDraw = -1;
    compose();
  }

  function reveal(el, p, shift) {
    el.style.opacity = p.toFixed(3);
    el.style.transform = p === 1 ? '' : offset(0, (1 - easeOutCubic(p)) * shift);
  }

  function compose() {
    const t = time - ringTime;
    const drawTime = Math.min(time, ringTime);
    if (lastDraw !== drawTime) {
      intro.draw(drawTime);
      lastDraw = drawTime;
    }
    const ready = time >= I.end;
    index.inert = t < R.nav + (links.length - 1) * R.stagger + .5;
    hud.inert = t < R.hud + .5;
    skip.hidden = !playing || ready;
    replay.hidden = reduced;
    // 第三幕背景提亮成白昼后，开场专属的「跳过」和右上图符改用深墨色，避免浅底上看不见。
    root.classList.toggle('is-light', time >= ringTime - .7);
    symbols.forEach((s, i) => {
      const p = i ? inv(I.times[i] - I.trans[i - 1], I.times[i], time) : 1;
      s.style.opacity = ((.23 + .77 * smoothstep(p)) * (1 - smoothstep(inv(0, .24, t)))).toFixed(3);
    });
    backdropTitle.style.opacity = smoothstep(inv(.08, .68, t)).toFixed(3);
    links.forEach((link, i) => {
      const start = R.nav + i * R.stagger;
      reveal(link, smoothstep(inv(start, start + .46, t)), 14);
    });
    reveal(hud, smoothstep(inv(R.hud, R.hud + .45, t)), 8);
    const p = inv(R.delay, R.delay + R.fade, t);
    const e = easeOutCubic(p);
    figure.style.opacity = smoothstep(p).toFixed(3);
    figure.style.transform = `translate(-50%, -50%) translateY(${(1 - e) * 3}%) scale(${lerp(.93, 1, e)})`;
    figure.style.clipPath = p === 1 ? '' : `circle(${lerp(24, 58, e)}% at 50% 50%)`;
    st.life = smoothstep(p);
  }

  function gazeTarget() {
    const el = links.includes(document.activeElement) ? document.activeElement : hover;
    // 指针静置后回到正面；人物只响应指针/焦点，不再自己走神。
    if (!el && pointer.age > 3.2) return [0, 0];
    let { x, y } = pointer;
    if (el) {
      const r = el.getBoundingClientRect();
      x = r.left + r.width / 2; y = r.top + r.height / 2;
    }
    const f = CFG.rig.face;
    const fx = view.x + (f.u - .5) * view.size, fy = view.y + (f.v - .5) * view.size;
    return [clamp((x - fx) / (view.w * .4), -1, 1), clamp((y - fy) / (view.h * .4), -1, 1)];
  }

  function drawActor(dt) {
    if (!st.life) return;
    pointer.age += dt;
    const life = reduced ? 0 : st.life;
    const [x, y] = gazeTarget();
    st.look.x = sp.lookX.step(dt, x * life);
    st.look.y = sp.lookY.step(dt, y * life);
    st.lag.x = sp.lagX.step(dt, st.look.x);
    st.lag.y = sp.lagY.step(dt, st.look.y);
    const L = CFG.camera.layers;
    const dx = (st.look.x - st.lag.x * .25), dy = (st.look.y - st.lag.y * .25);
    canvas.style.transform = offset(-dx * L.orbit, -dy * L.orbit);
    plane.style.transform = offset(dx * L.actor, dy * L.actor);
  }

  let raf = 0;
  function schedule() { if (!raf) raf = requestAnimationFrame(frame); }
  function frame(ts) {
    raf = 0;
    const dt = last ? Math.min(.06, (ts - last) / 1000) : 0;
    last = ts;
    if (playing) {
      time = Math.min(I.end, time + dt);
      if (time === I.end) playing = false;
      compose();
    }
    drawActor(dt);
    if (playing || (!reduced && time >= I.end && freeze === null)) schedule();
  }

  function finish() {
    playing = false; time = I.end;
    compose(); drawActor(0); schedule();
  }

  function reset() {
    for (const spring of Object.values(sp)) spring.set(0);
    pointer.age = Infinity; hover = null;
    st.look.x = st.look.y = st.lag.x = st.lag.y = 0;
    last = 0;
    plane.style.transform = canvas.style.transform = '';
  }

  function bind() {
    skip.addEventListener('click', finish);
    replay.addEventListener('click', () => {
      reset(); time = 0; playing = true; compose(); schedule();
    });
    document.addEventListener('keydown', ev => {
      if (playing) {
        if (['Escape', ' ', 'Enter'].includes(ev.key)) { ev.preventDefault(); finish(); }
        return;
      }
      if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
      const cur = links.indexOf(document.activeElement);
      const step = ev.key === 'ArrowDown' ? 1 : -1;
      const next = cur < 0 ? (step > 0 ? 0 : links.length - 1) : mod(cur + step, links.length);
      links[next].focus(); ev.preventDefault();
    });
    links.forEach(a => {
      a.addEventListener('pointerenter', ev => { if (ev.pointerType === 'mouse') hover = a; });
      a.addEventListener('pointerleave', () => { if (hover === a) hover = null; });
    });
    scene.addEventListener('pointermove', ev => {
      if (time < I.end || reduced) return;
      pointer.x = ev.clientX; pointer.y = ev.clientY; pointer.age = 0;
    });
    global.addEventListener('resize', () => { resize(); drawActor(0); });
    motion.addEventListener('change', ev => {
      if (q.has('motion')) return;
      reduced = ev.matches; reset(); finish();
    });
  }

  function boot() {
    Object.entries(CFG.palette).forEach(([name, value]) => root.style.setProperty('--' + name, value));
    links.forEach((a, i) => {
      const it = CFG.tour[i];
      a.href = it.href;
      a.querySelector('.nav__zh').textContent = it.zh;
      if (it.external) { a.target = '_blank'; a.rel = 'noopener'; }
      else { a.removeAttribute('target'); a.removeAttribute('rel'); }
    });
    bind(); resize(); drawActor(0); schedule();
  }
  if (img.complete && img.naturalWidth) boot();
  else img.addEventListener('load', boot, { once: true });
})(window);
