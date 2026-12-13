/* tour/js/actor.js — 角色的“类 Live2D”网格形变
   · 图像坐标 u∈[0,1] 向右、v∈[0,1] 向下（与 1800×1800 方图一致）
   · 形变由 config.js 里 RIG 的区域权重驱动：呼吸 / 摆动 / 转头 / 发丝 / 荷叶边
   · 优先 WebGL 顶点变形；file:// 下读不到纹理或 WebGL 不可用时，退回 Canvas2D 条带形变 */
(function (global) {
  'use strict';

  const C = global.TourCore;
  const { clamp, lerp, softMask } = C;

  const RIG = global.TOUR_CONFIG.rig;
  const INK = [13, 17, 23];

  /* 形变：输入图像坐标，返回位移（同为图像坐标，1 = 画面宽）
     s.life 是"活起来"的进度（0 = 刚出现、静止；1 = 完全活起来），用来收放随时间摆动的部位 */
  function deform(u, v, s) {
    const A = RIG.amp;
    const life = s.life === undefined ? 1 : s.life;
    let du = 0, dv = 0;

    /* 1) 整体摆动：以脚为支点，越高摆幅越大 */
    const up = clamp((RIG.feetV - v) / (RIG.feetV - 0.05), 0, 1);
    du += s.lean * A.sway * up * up;

    /* 2) 呼吸：胸廓上下起伏，横向轻微外扩 */
    const wc = softMask(u, v, RIG.chest);
    dv -= A.breath * s.breath * wc;
    du += (u - 0.5) * A.breath * 0.55 * s.breath * wc;

    /* 3) 转头：头区绕颈枢轴做小角度旋转 + 平移；越靠脸的中间动得越多，
          发梢与帽檐因为权重低而滞后，于是有了后手的“被带着动”的感觉 */
    const wh = softMask(u, v, RIG.head);
    if (wh > 0.001) {
      const a = (s.look.x * A.headTurn) + ((s.lag.x - s.look.x) * A.headTurn * 0.35);
      const cos = Math.cos(a), sin = Math.sin(a);
      const px = RIG.head.u, py = RIG.neckV;
      const dx = u - px, dy = v - py;
      const rx = dx * cos - dy * sin;
      const ry = dx * sin + dy * cos;
      du += (rx - dx) * wh;
      dv += (ry - dy) * wh;
      du += s.look.x * A.headShift * wh;
      dv += s.look.y * A.headNod * wh;
      dv += Math.abs(s.look.x) * 0.004 * wh;
    }

    /* 4) 帽檐：反转一点点，制造质量感 */
    const what = softMask(u, v, RIG.hat) * (1 - wh * 0.4);
    du += (s.lag.x - s.look.x) * A.hatLag * 0.02 * what;
    dv += (s.lag.y - s.look.y) * A.hatLag * 0.012 * what;

    /* 5) 两侧发丝：沿高度做相位滞后的正弦摆动 */
    const hL = softMask(u, v, RIG.hairL);
    const hR = softMask(u, v, RIG.hairR);
    if (hL > 0.001) du += Math.sin(s.t * 1.25 + v * 5.2) * A.hair * hL * up * life;
    if (hR > 0.001) du += Math.sin(s.t * 1.18 + v * 4.6 + 1.7) * A.hair * hR * up * life;

    /* 6) 荷叶边与飘带 */
    const sL = softMask(u, v, RIG.skirtL);
    const sR = softMask(u, v, RIG.skirtR);
    const tR = softMask(u, v, RIG.tailR);
    if (sL > 0.001) du += Math.sin(s.t * 0.95 + u * 4.2) * A.skirt * sL * life;
    if (sR > 0.001) du += Math.sin(s.t * 0.88 + u * 4.0 + 2.1) * A.skirt * sR * life;
    if (tR > 0.001) {
      du += Math.sin(s.t * 0.72 + v * 3.4 + 0.6) * A.skirt * 1.6 * tR * life;
      dv += Math.cos(s.t * 0.66 + v * 3.1) * A.skirt * 0.9 * tR * life;
    }

    /* 7) 整体浮沉 + 点击回弹 */
    dv += Math.sin(s.t * 0.62) * A.float * life;
    dv -= s.hop * A.hop;

    return [du, dv];
  }

  /* ---------- 渲染器：WebGL 网格 ---------- */
  function makeMesh(canvas, img, cols, rows) {
    let gl;
    try {
      gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true });
      if (!gl) gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true });
    } catch (e) { return null; }
    if (!gl) return null;

    const vs = [
      'attribute vec2 a_uv;',
      'attribute vec2 a_pos;',
      'varying vec2 v_uv;',
      'void main(){ v_uv = a_uv; gl_Position = vec4(a_pos, 0.0, 1.0); }'
    ].join('\n');
    const fs = [
      'precision mediump float;',
      'varying vec2 v_uv;',
      'uniform sampler2D u_tex;',
      'uniform vec3 u_tint;',
      'uniform float u_tintAmt;',
      'uniform float u_alpha;',
      'void main(){',
      '  vec4 c = texture2D(u_tex, v_uv);',
      '  if (c.a < 0.004) discard;',
      '  vec3 rgb = mix(c.rgb, u_tint, u_tintAmt);',
      '  gl_FragColor = vec4(rgb * c.a, c.a) * u_alpha;',
      '}'
    ].join('\n');

    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(sh) || 'shader');
      }
      return sh;
    };

    let prog;
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
    } catch (e) { return null; }

    gl.useProgram(prog);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);   /* 网格里 v=0 就是画面顶端，不要再翻 */
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    } catch (e) {
      return null;  /* file:// 下跨源纹理会抛 SecurityError —— 交给条带渲染器 */
    }
    if (gl.getError() !== gl.NO_ERROR) return null;

    const isGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    if (isGL2) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    /* 网格 */
    const nvx = cols + 1, nvy = rows + 1;
    const uv = new Float32Array(nvx * nvy * 2);
    for (let j = 0; j < nvy; j++) {
      for (let i = 0; i < nvx; i++) {
        const k = (j * nvx + i) * 2;
        uv[k] = i / cols;
        uv[k + 1] = j / rows;
      }
    }
    const idx = [];
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const a = j * nvx + i, b = a + 1, c = a + nvx, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    const index = new Uint16Array(idx);
    const pos = new Float32Array(nvx * nvy * 2);
    const verts = uv.length / 2;

    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
    const aUV = gl.getAttribLocation(prog, 'a_uv');
    gl.enableVertexAttribArray(aUV);
    gl.vertexAttribPointer(aUV, 2, gl.FLOAT, false, 0, 0);

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);

    const uTint = gl.getUniformLocation(prog, 'u_tint');
    const uTintAmt = gl.getUniformLocation(prog, 'u_tintAmt');
    const uAlpha = gl.getUniformLocation(prog, 'u_alpha');

    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    return {
      kind: 'mesh',
      resize(w, h) {
        canvas.width = Math.max(2, Math.round(w));
        canvas.height = Math.max(2, Math.round(h));
        gl.viewport(0, 0, canvas.width, canvas.height);
      },
      draw(state, tint, tintAmt, alpha) {
        const W = canvas.width, H = canvas.height;
        for (let j = 0; j < nvy; j++) {
          for (let i = 0; i < nvx; i++) {
            const u = i / cols, v = j / rows;
            const d = deform(u, v, state);
            const k = (j * nvx + i) * 2;
            pos[k] = (u + d[0]) * 2 - 1;
            pos[k + 1] = 1 - (v + d[1]) * 2;
          }
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
        gl.uniform3f(uTint, tint[0] / 255, tint[1] / 255, tint[2] / 255);
        gl.uniform1f(uTintAmt, tintAmt);
        gl.uniform1f(uAlpha, alpha);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0);
      },
      dispose() { }
    };
  }

  /* ---------- 渲染器：Canvas2D 条带（兜底） ---------- */
  function makeStrip(canvas, img, rows) {
    const ctx = canvas.getContext('2d');
    const off = document.createElement('canvas');
    const octx = off.getContext('2d');
    const stripH = 1 / rows;

    return {
      kind: 'strip',
      resize(w, h) {
        canvas.width = Math.max(2, Math.round(w));
        canvas.height = Math.max(2, Math.round(h));
        const sw = Math.min(1100, Math.round(w * 1.05));
        off.width = Math.max(2, sw);
        off.height = Math.max(2, sw);
        octx.clearRect(0, 0, off.width, off.height);
        octx.imageSmoothingQuality = 'high';
        octx.drawImage(img, 0, 0, off.width, off.height);
      },
      draw(state, tint, tintAmt, alpha) {
        const W = canvas.width, H = canvas.height;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.globalAlpha = alpha;
        const srcH = off.height;

        for (let j = 0; j < rows; j++) {
          const v0 = j / rows, v1 = (j + 1) / rows, vm = (v0 + v1) / 2;

          const d0 = deform(0.5, v0, state);
          const d1 = deform(0.5, v1, state);
          const dm = deform(0.5, vm, state);
          const dL = deform(0.0, vm, state);
          const dR = deform(1.0, vm, state);

          const cx = (0.5 + dm[0]) * W;
          const kh = 1 + (dR[0] - dL[0]);              /* 横向拉伸 */
          const yTop = (v0 + d0[1]) * H;
          const yBot = (v1 + d1[1]) * H;
          const kv = (yBot - yTop) / (H * stripH);     /* 纵向拉伸 */
          const shear = (dR[1] - dL[1]) * H / W;       /* 左右两端的高差 */

          ctx.setTransform(kh, 0, shear, kv, cx - kh * W * 0.5, yTop);
          ctx.drawImage(
            off,
            0, v0 * srcH, off.width, Math.max(1, srcH * stripH + 1),
            0, 0, W, H * stripH + 0.6
          );
        }

        if (tintAmt > 0.002) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalCompositeOperation = 'source-atop';
          ctx.globalAlpha = tintAmt;
          ctx.fillStyle = C.rgbCss(tint);
          ctx.fillRect(0, 0, W, H);
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.globalAlpha = 1;
      },
      dispose() { }
    };
  }

  /* ---------- 对外 ---------- */
  function makeActor(figure, img, opts) {
    opts = opts || {};
    const canvas = document.createElement('canvas');
    canvas.className = 'actor__canvas';
    figure.insertBefore(canvas, figure.firstChild);

    let renderer = null;
    const isFile = location.protocol === 'file:';

    /* file:// 下 WebGL 纹理常被跨源策略拒绝，先试一次，失败立即退回条带 */
    if (!isFile || opts.forceMesh) {
      renderer = makeMesh(canvas, img, 22, 33);
    }
    if (!renderer) {
      /* 同一 canvas 一旦拿到过 webgl 上下文就不能再取 2d，换一个新的 */
      const fresh = document.createElement('canvas');
      fresh.className = 'actor__canvas';
      canvas.replaceWith(fresh);
      renderer = makeStrip(fresh, img, 96);
      figure.insertBefore(canvas, figure.firstChild);
      canvas.remove();
      figure.classList.add('is-warped');
      return build(figure.firstChild, renderer);
    }
    figure.classList.add('is-warped');
    return build(canvas, renderer);
  }

  function build(canvas, renderer) {
    return {
      canvas,
      kind: renderer.kind,
      resize(w, h) { renderer.resize(w, h); },
      draw(state, tint, tintAmt, alpha) {
        renderer.draw(state, tint || INK, tintAmt === undefined ? 0 : tintAmt, alpha === undefined ? 1 : alpha);
      }
    };
  }

  global.TourActor = {
    RIG, deform, makeActor,
    INK,
    /* 供调试：把区域画到 2D 画布上 */
    debugZones(ctx, w, h) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,80,120,.8)';
      ctx.lineWidth = 1;
      ['head', 'face', 'hat', 'chest', 'hairL', 'hairR', 'skirtL', 'skirtR', 'tailR'].forEach(k => {
        const z = RIG[k];
        ctx.beginPath();
        ctx.ellipse(z.u * w, z.v * h, z.ru * w, z.rv * h, 0, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.restore();
    }
  };
})(window);
