/**
 * 流沙吸吸乐 SAND VORTEX - 高性能 Falling Sand 真物理彩沙粒子引擎
 * 80x80 真实细沙网格（每颗自带微颗粒明暗质感）+ 重力直落/斜坡坍塌 + 离屏 ImageData 60fps 渲染
 */
window.SV = window.SV || {};

window.SV.SandEngine = (() => {
  const GRID = 80; // 80x80 = 6400 颗细密真实流沙
  const cells = new Uint8Array(GRID * GRID); // 0 = 空，1..5 = 对应 colorIdx + 1
  const shade = new Int8Array(GRID * GRID);  // -18..+18 真实沙粒微明暗噪点
  let paletteRGB = []; // [{r,g,b}, ...]
  let colorCounts = [0, 0, 0, 0, 0];
  let totalSand = 0;
  let initialSand = 0;

  // 离屏缓冲用于像素级超快绘制
  const offCanvas = document.createElement('canvas');
  offCanvas.width = GRID;
  offCanvas.height = GRID;
  const offCtx = offCanvas.getContext('2d');
  const imgData = offCtx.createImageData(GRID, GRID);
  let dirty = true;
  let tickFlip = 0;
  let gravityAwake = false; // 开局保持精美沙画完整轮廓，第一颗沙被吸走或震盘时瞬间激活全盘重力沙崩！

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  /**
   * 从 16x16 艺术模板加载生成 80x80 精细真沙盘
   */
  function loadPattern(pattern, mirrorX = false) {
    cells.fill(0);
    shade.fill(0);
    colorCounts = [0, 0, 0, 0, 0];
    totalSand = 0;
    paletteRGB = pattern.palette.map(hexToRgb);

    const srcH = pattern.grid.length;
    const srcW = pattern.grid[0].length;
    const scaleX = GRID / srcW;
    const scaleY = GRID / srcH;

    for (let y = 0; y < GRID; y++) {
      const sy = Math.min(srcH - 1, Math.floor(y / scaleY));
      for (let x = 0; x < GRID; x++) {
        let sx = Math.min(srcW - 1, Math.floor(x / scaleX));
        if (mirrorX) sx = srcW - 1 - sx;
        const ch = pattern.grid[sy][sx];
        if (ch >= '0' && ch <= '4') {
          const cIdx = ch.charCodeAt(0) - 48;
          const idx = y * GRID + x;
          cells[idx] = cIdx + 1;
          // 给每颗沙粒赋予细腻天然矿物微颗粒明暗质感
          shade[idx] = Math.floor((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453 % 1) * 28) - 14;
          colorCounts[cIdx]++;
          totalSand++;
        }
      }
    }
    initialSand = totalSand;
    dirty = true;
    gravityAwake = false;
  }

  /**
   * 实时 Falling Sand 重力流沙元胞自动机（每帧调用 2 次即可实现丝滑沙崩！）
   */
  function stepGravity(steps = 2) {
    if (!gravityAwake) return;
    let movedAny = false;
    for (let st = 0; st < steps; st++) {
      tickFlip ^= 1;
      for (let y = GRID - 2; y >= 0; y--) {
        const leftToRight = ((y + tickFlip) & 1) === 0;
        for (let i = 0; i < GRID; i++) {
          const x = leftToRight ? i : (GRID - 1 - i);
          const idx = y * GRID + x;
          const v = cells[idx];
          if (v === 0) continue;

          const below = (y + 1) * GRID + x;
          if (cells[below] === 0) {
            cells[below] = v;
            shade[below] = shade[idx];
            cells[idx] = 0;
            movedAny = true;
            continue;
          }

          // 斜向 45° 自然滑落形成真实沙堆斜坡！
          const dirA = ((x + y + tickFlip) & 1) === 0 ? -1 : 1;
          const dirB = -dirA;
          const nxA = x + dirA;
          if (nxA >= 0 && nxA < GRID && cells[(y + 1) * GRID + nxA] === 0) {
            const dst = (y + 1) * GRID + nxA;
            cells[dst] = v;
            shade[dst] = shade[idx];
            cells[idx] = 0;
            movedAny = true;
            continue;
          }
          const nxB = x + dirB;
          if (nxB >= 0 && nxB < GRID && cells[(y + 1) * GRID + nxB] === 0) {
            const dst = (y + 1) * GRID + nxB;
            cells[dst] = v;
            shade[dst] = shade[idx];
            cells[idx] = 0;
            movedAny = true;
          }
        }
      }
    }
    if (movedAny) dirty = true;
  }

  /**
   * 震盘塌沙（Quake）：向上抛起并斜向抖动沙粒，把压在深处和边角的沙层全部翻塌暴露出来！
   */
  function quakeSand() {
    gravityAwake = true;
    // 向上抖动空白区并把底层少量沙交换翻涌，制造肉眼可见的沙瀑重排效果
    const shift = Math.random() < 0.5 ? -3 : 3;
    for (let y = 2; y < GRID - 2; y++) {
      for (let x = 2; x < GRID - 2; x++) {
        const idx = y * GRID + x;
        if (cells[idx] === 0) continue;
        // 随机向上/向侧抛入附近空位，引发连环大沙崩
        if (Math.random() < 0.35) {
          const tx = Math.max(0, Math.min(GRID - 1, x + shift + Math.floor(Math.random() * 5 - 2)));
          const ty = Math.max(0, y - Math.floor(Math.random() * 6 + 1));
          const tidx = ty * GRID + tx;
          if (cells[tidx] === 0) {
            cells[tidx] = cells[idx];
            shade[tidx] = shade[idx];
            cells[idx] = 0;
          }
        }
      }
    }
    // 同时让靠近边缘的外壳稍微向内滚混一点，保证目标色露到边沿
    for (let k = 0; k < 220; k++) {
      const y1 = Math.floor(Math.random() * (GRID - 6)) + 3;
      const x1 = Math.floor(Math.random() * (GRID - 6)) + 3;
      const y2 = Math.min(GRID - 1, y1 + Math.floor(Math.random() * 14));
      const x2 = Math.max(0, Math.min(GRID - 1, x1 + Math.floor(Math.random() * 13 - 6)));
      const i1 = y1 * GRID + x1;
      const i2 = y2 * GRID + x2;
      if (cells[i1] > 0 && cells[i2] > 0 && cells[i1] !== cells[i2]) {
        const tmpC = cells[i1]; const tmpS = shade[i1];
        cells[i1] = cells[i2]; shade[i1] = shade[i2];
        cells[i2] = tmpC; shade[i2] = tmpS;
      }
    }
    dirty = true;
  }

  /**
   * 瓶口磁吸吸沙（核心爽感函数！）
   * 从瓶口指向画框内部的扇形区域内，高速吸出指定颜色（或彩虹万能任意色）的沙粒！
   * @param {number} normX 吸口对应画框归一化 X (0..1)
   * @param {number} normY 吸口对应画框归一化 Y (0..1)
   * @param {number} dirX 指向画框内部单位向量 X
   * @param {number} dirY 指向画框内部单位向量 Y
   * @param {number} colorIdx 目标色号 (0..4)，-1 表示彩虹万能通吸
   * @param {number} maxCount 本帧最多吸取颗数
   * @param {number} reachDepth 深入画框格数（普通单瓶 ~16 格，双瓶共振大漩涡 ~42 格！）
   * @param {number} spreadWidth 吸口横向宽度格数
   * @returns {Array<{gx, gy, colorIdx}>} 被成功吸出的沙粒坐标列表
   */
  function vacuumGrains(normX, normY, dirX, dirY, colorIdx, maxCount, reachDepth, spreadWidth) {
    const pulled = [];
    const baseX = Math.max(0, Math.min(GRID - 1, Math.round(normX * (GRID - 1))));
    const baseY = Math.max(0, Math.min(GRID - 1, Math.round(normY * (GRID - 1))));
    const perpX = -dirY;
    const perpY = dirX;

    // 优先从最外沿往里一层层剥离，视觉最自然解压！
    for (let d = 0; d < reachDepth && pulled.length < maxCount; d++) {
      const halfW = Math.floor(spreadWidth * 0.5) + Math.floor(d * 0.22);
      for (let w = -halfW; w <= halfW && pulled.length < maxCount; w++) {
        // 交错采样使吸口形状柔和自然
        const gx = Math.round(baseX + dirX * d + perpX * w);
        const gy = Math.round(baseY + dirY * d + perpY * w);
        if (gx < 0 || gx >= GRID || gy < 0 || gy >= GRID) continue;
        const idx = gy * GRID + gx;
        const v = cells[idx];
        if (v === 0) continue;
        const c = v - 1;
        if (colorIdx === -1 || c === colorIdx) {
          cells[idx] = 0;
          colorCounts[c] = Math.max(0, colorCounts[c] - 1);
          totalSand = Math.max(0, totalSand - 1);
          pulled.push({ gx, gy, colorIdx: c });
        }
      }
    }

    if (pulled.length > 0) {
      dirty = true;
      gravityAwake = true;
    }
    return pulled;
  }

  /**
   * 远程全盘吸取指定颜色的沙粒（用于【一键满瓶】和【满坪复活】激励道具）
   */
  function vacuumAnyColorAnywhere(colorIdx, maxCount) {
    const pulled = [];
    for (let y = GRID - 1; y >= 0 && pulled.length < maxCount; y--) {
      for (let x = 0; x < GRID && pulled.length < maxCount; x++) {
        const idx = y * GRID + x;
        const v = cells[idx];
        if (v > 0 && (colorIdx === -1 || v - 1 === colorIdx)) {
          const c = v - 1;
          cells[idx] = 0;
          colorCounts[c] = Math.max(0, colorCounts[c] - 1);
          totalSand = Math.max(0, totalSand - 1);
          pulled.push({ gx: x, gy: y, colorIdx: c });
        }
      }
    }
    if (pulled.length > 0) {
      dirty = true;
      gravityAwake = true;
    }
    return pulled;
  }

  // 统计画框外围（边缘 12 格内）各色暴露颗粒数，用于智能排布前排队列，开局一按即爽吸！
  function getRimExposure() {
    const exp = [0, 0, 0, 0, 0];
    const rim = 12;
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        if (x < rim || x >= GRID - rim || y < rim || y >= GRID - rim) {
          const v = cells[y * GRID + x];
          if (v > 0) exp[v - 1]++;
        }
      }
    }
    return exp;
  }

  function flushCanvas() {
    if (!dirty) return;
    const data = imgData.data;
    for (let i = 0; i < GRID * GRID; i++) {
      const v = cells[i];
      const o = i * 4;
      if (v === 0) {
        data[o + 3] = 0;
      } else {
        const rgb = paletteRGB[v - 1] || { r: 200, g: 200, b: 200 };
        const s = shade[i];
        data[o] = Math.max(0, Math.min(255, rgb.r + s));
        data[o + 1] = Math.max(0, Math.min(255, rgb.g + s));
        data[o + 2] = Math.max(0, Math.min(255, rgb.b + s));
        data[o + 3] = 255;
      }
    }
    offCtx.putImageData(imgData, 0, 0);
    dirty = false;
  }

  function renderTo(ctx, boxX, boxY, boxW, boxH) {
    flushCanvas();
    ctx.save();
    // 关闭插值模糊，保留每一颗彩沙清晰细腻的矿物颗粒质感！
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(offCanvas, boxX, boxY, boxW, boxH);
    ctx.restore();
  }

  function getStats() {
    return {
      gridSize: GRID,
      totalSand,
      initialSand,
      colorCounts: [...colorCounts]
    };
  }

  return {
    GRID,
    loadPattern,
    stepGravity,
    quakeSand,
    vacuumGrains,
    vacuumAnyColorAnywhere,
    getRimExposure,
    renderTo,
    getStats
  };
})();
