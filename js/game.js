/**
 * 流沙吸吸乐 SAND VORTEX - 核心玩法主控与 3D 玻璃瓶轨道渲染引擎
 * 融合：真实物理流沙画 + 环绕磁吸玻璃瓶 + 半满停机坪二次出击 + 双瓶共振大漩涡 + 三市场热切换
 */
window.SV = window.SV || {};

window.SV.Game = (() => {
  const SAVE_KEY = 'sand_vortex_save_v1';
  const canvas = document.getElementById('sand-canvas');
  const ctx = canvas.getContext('2d');

  let save = loadSave();

  function loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        return {
          themeId: p.themeId || 'cn',
          level: p.level || 1,
          maxLevel: p.maxLevel || 1,
          coins: typeof p.coins === 'number' ? p.coins : 120,
          streak: p.streak || 0,
          muted: !!p.muted
        };
      }
    } catch (_) {}
    return { themeId: 'cn', level: 1, maxLevel: 1, coins: 120, streak: 0, muted: false };
  }

  function persistSave() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (_) {}
  }

  const MAX_ORBIT_BOTTLES = 4;

  const state = {
    levelNum: 1,
    pattern: null,
    palette: [],
    columns: [[], [], []],     // 底部 3 列排队玻璃瓶: { id, colorIdx, cap, filled, isRainbow }
    dock: [],                  // 底部 4+1 暂存停机坪的半满瓶
    orbitBottles: [],          // 正在环绕沙框高速吸沙的瓶子: { ...bottle, p, laps, wx, wy, dirX, dirY, sucking, isTwin }
    maxDockSlots: 4,
    fifthUnlocked: false,
    freeQuakeLeft: 1,
    nextBottleId: 1,
    status: 'playing',         // 'playing' | 'won' | 'failed'
    quakeAnim: 0,
    twinBannerCooldown: 0,
    doubleClaimed: false,
    beatRate: '91.4',
    layout: null
  };

  let animTime = 0;
  let lastTs = 0;
  let canvasW = 360;
  let canvasH = 360;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  function getTheme() {
    return window.SV.THEMES[save.themeId] || window.SV.THEMES.cn;
  }

  function t(key, vars = {}) {
    let s = (getTheme().i18n && getTheme().i18n[key]) || key;
    Object.keys(vars).forEach(k => { s = s.replace(`{${k}}`, vars[k]); });
    return s;
  }

  function getPatternForLevel(themeId, levelNum) {
    const list = window.SV.PATTERNS[themeId] || window.SV.PATTERNS.cn;
    const idx = (levelNum - 1) % list.length;
    const mirror = Math.floor((levelNum - 1) / list.length) % 2 === 1;
    return { pattern: list[idx], mirror };
  }

  // ================== 关卡加载与精准玻璃瓶生成 ==================
  function startLevel(levelNum) {
    window.SV.VFX.clear();
    const { pattern, mirror } = getPatternForLevel(save.themeId, levelNum);
    window.SV.SandEngine.loadPattern(pattern, mirror);

    state.levelNum = levelNum;
    state.pattern = pattern;
    state.palette = [...pattern.palette];
    state.orbitBottles = [];
    state.dock = [];
    state.maxDockSlots = 4;
    state.fifthUnlocked = false;
    state.freeQuakeLeft = 1;
    state.status = 'playing';
    state.quakeAnim = 0;
    state.doubleClaimed = false;
    state.beatRate = Math.max(7.2, 92 - levelNum * 5.1).toFixed(1);

    // 严格按沙盘实际每种颜色的沙粒数拆分生成玻璃瓶（保证 100% 精准清光！）
    const stats = window.SV.SandEngine.getStats();
    const allBottles = [];

    // 统计每色在沙画外围边缘（底/左/右/顶 14 格内）的暴露度，把外围色排在前列方便顺滑开局！
    const targetBottleSize = levelNum === 1 ? 260 : levelNum === 2 ? 240 : 210;

    stats.colorCounts.forEach((cnt, colorIdx) => {
      if (cnt <= 0) return;
      const numBottles = Math.max(1, Math.round(cnt / targetBottleSize));
      let remaining = cnt;
      for (let i = 0; i < numBottles; i++) {
        const cap = i === numBottles - 1 ? remaining : Math.round(cnt / numBottles);
        remaining -= cap;
        if (cap > 0) {
          allBottles.push({
            id: state.nextBottleId++,
            colorIdx,
            cap,
            filled: 0,
            isRainbow: false,
            orderHint: i
          });
        }
      }
    });

    // 确定性轻度洗牌，保证每列前排既有易吸外围色、也有机会凑出【双瓶共振大漩涡】！
    let seed = levelNum * 4999 + save.themeId.charCodeAt(0) * 131;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = allBottles.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [allBottles[i], allBottles[j]] = [allBottles[j], allBottles[i]];
    }
    // 按画框外围暴露度排序，确保开局前排 3 只玻璃瓶一上轨就能立刻狂吸大片边缘彩沙！
    const rimExp = window.SV.SandEngine.getRimExposure();
    allBottles.sort((a, b) => {
      const scoreA = a.orderHint * 400 - rimExp[a.colorIdx];
      const scoreB = b.orderHint * 400 - rimExp[b.colorIdx];
      return (scoreA - scoreB) + (rng() - 0.5) * 180;
    });

    // 分配到 3 列排队队列
    state.columns = [[], [], []];
    allBottles.forEach((b, idx) => {
      state.columns[idx % 3].push(b);
    });

    // 确保第 1 关前排两列立刻有同色可触发【双瓶共振大漩涡】！
    if (levelNum === 1 && state.columns[0].length > 0 && state.columns[1].length > 0) {
      const c0 = state.columns[0][0].colorIdx;
      const matchInCol1 = state.columns[1].findIndex(b => b.colorIdx === c0);
      if (matchInCol1 > 0) {
        [state.columns[1][0], state.columns[1][matchInCol1]] = [state.columns[1][matchInCol1], state.columns[1][0]];
      }
    }

    hideAllModals();
    showHint(levelNum === 1 ? t('tut1') : levelNum === 2 ? t('tut2') : '');
    renderHudUI();
  }

  // ================== 轨道几何：环绕玻璃沙框四壁顺时针滑行 ==================
  function getLayout(w, h) {
    const trackMargin = 38;
    const boxSize = Math.floor(Math.min(w - trackMargin * 2, h - trackMargin * 2));
    const boxX = Math.floor((w - boxSize) * 0.5);
    const boxY = Math.floor((h - boxSize) * 0.5);
    const trackOffset = 21; // 瓶心距沙框边缘距离
    return {
      boxX, boxY, boxW: boxSize, boxH: boxSize,
      trackLeft: boxX - trackOffset,
      trackRight: boxX + boxSize + trackOffset,
      trackTop: boxY - trackOffset,
      trackBottom: boxY + boxSize + trackOffset
    };
  }

  /**
   * 将轨道进度 p ∈ [0, 1) 映射到画布位置、指向沙框内部的单位法向量和对应沙框边缘归一化坐标
   * 起点 p=0 为底部中央偏右，顺时针依次扫过：底边(0..0.25) -> 左边(0.25..0.5) -> 顶边(0.5..0.75) -> 右边(0.75..1.0)
   */
  function sampleTrack(p, layout) {
    const q = ((p % 1) + 1) % 1;
    const { boxX, boxY, boxW, boxH, trackLeft, trackRight, trackTop, trackBottom } = layout;

    if (q < 0.25) {
      // 底边：从右往左扫（紧贴底部沙层，吸完立刻触发全盘重力大沙崩！）
      const u = q / 0.25;
      return {
        wx: boxX + boxW * (1 - u),
        wy: trackBottom,
        dirX: 0, dirY: -1,
        normX: 1 - u, normY: 0.99
      };
    } else if (q < 0.5) {
      // 左边：从下往上扫
      const u = (q - 0.25) / 0.25;
      return {
        wx: trackLeft,
        wy: boxY + boxH * (1 - u),
        dirX: 1, dirY: 0,
        normX: 0.01, normY: 1 - u
      };
    } else if (q < 0.75) {
      // 顶边：从左往右扫
      const u = (q - 0.5) / 0.25;
      return {
        wx: boxX + boxW * u,
        wy: trackTop,
        dirX: 0, dirY: 1,
        normX: u, normY: 0.01
      };
    } else {
      // 右边：从上往下扫
      const u = (q - 0.75) / 0.25;
      return {
        wx: trackRight,
        wy: boxY + boxH * u,
        dirX: -1, dirY: 0,
        normX: 0.99, normY: u
      };
    }
  }

  // ================== 玩家核心交互：派瓶上轨 / 暂存坪二次出击 ==================
  function launchBottleObj(bottle, startP = 0.03) {
    if (state.status !== 'playing') return false;
    if (state.orbitBottles.length >= MAX_ORBIT_BOTTLES) {
      window.SV.VFX.triggerShake(3, 0.12);
      return false;
    }

    const layout = state.layout || getLayout(canvasW, canvasH);
    const pos = sampleTrack(startP, layout);
    const orbitEntry = {
      ...bottle,
      p: startP,
      traveled: 0,
      wx: pos.wx,
      wy: pos.wy,
      dirX: pos.dirX,
      dirY: pos.dirY,
      sucking: false,
      isTwin: false,
      suckPulse: 0
    };
    state.orbitBottles.push(orbitEntry);
    window.SV.Audio.launch();

    // 检测是否刚刚触发了【双瓶共振大漩涡】！
    if (!orbitEntry.isRainbow) {
      const sameOnOrbit = state.orbitBottles.filter(b => !b.isRainbow && b.colorIdx === orbitEntry.colorIdx);
      if (sameOnOrbit.length >= 2 && state.twinBannerCooldown <= 0) {
        state.twinBannerCooldown = 1.6;
        window.SV.Audio.twinVortex();
        window.SV.VFX.triggerShake(6, 0.25);
        window.SV.VFX.spawnText(canvasW * 0.5, canvasH * 0.45, t('twinBonus'), state.palette[orbitEntry.colorIdx], 1.15);
      }
    }

    renderHudUI();
    return true;
  }

  function onClickQueueColumn(colIdx) {
    if (state.status !== 'playing') return;
    const col = state.columns[colIdx];
    if (!col || col.length === 0) return;
    if (state.orbitBottles.length >= MAX_ORBIT_BOTTLES) return;

    const bottle = col.shift();
    // 稍微错开 3 列的入轨起点，视觉丝滑不重叠
    const startP = 0.02 + colIdx * 0.04;
    launchBottleObj(bottle, startP);
    if (state.levelNum === 1) showHint(t('tut2'));
  }

  function onClickDockSlot(dockIdx) {
    if (state.status !== 'playing') return;
    const bottle = state.dock[dockIdx];
    if (!bottle) return;
    if (state.orbitBottles.length >= MAX_ORBIT_BOTTLES) return;

    state.dock.splice(dockIdx, 1);
    launchBottleObj(bottle, 0.03);
    renderHudUI();
  }

  // ================== 轨道物理吸沙主循环 ==================
  function stepOrbitBottles(dt, layout) {
    if (state.twinBannerCooldown > 0) state.twinBannerCooldown -= dt;

    // 统计轨道上每种颜色的活跃瓶数（>=2 即开启【双瓶共振大漩涡】！）
    const colorActiveCount = [0, 0, 0, 0, 0];
    state.orbitBottles.forEach(b => {
      if (!b.isRainbow && b.colorIdx >= 0) colorActiveCount[b.colorIdx]++;
    });

    const stats = window.SV.SandEngine.getStats();

    for (let i = state.orbitBottles.length - 1; i >= 0; i--) {
      const b = state.orbitBottles[i];
      b.isTwin = !b.isRainbow && colorActiveCount[b.colorIdx] >= 2;

      // 吸沙时稍微放慢一点脚步让沙流吸得更饱更爽，空跑时加速滑过！
      const baseSpeed = b.isRainbow ? 0.34 : b.sucking ? 0.22 : 0.42;
      const stepP = baseSpeed * dt;
      b.p = (b.p + stepP) % 1;
      b.traveled += stepP;

      const sample = sampleTrack(b.p, layout);
      b.wx = sample.wx;
      b.wy = sample.wy;
      b.dirX = sample.dirX;
      b.dirY = sample.dirY;

      // 从沙画吸取匹配颜色细沙！
      const need = Math.max(0, b.cap - b.filled);
      const reachDepth = b.isRainbow ? 36 : b.isTwin ? 42 : 17;
      const spreadWidth = b.isRainbow ? 14 : b.isTwin ? 13 : 9;
      const maxPerFrame = Math.min(need, b.isRainbow ? 14 : b.isTwin ? 12 : 8);

      const pulled = maxPerFrame > 0
        ? window.SV.SandEngine.vacuumGrains(
            sample.normX, sample.normY, sample.dirX, sample.dirY,
            b.isRainbow ? -1 : b.colorIdx,
            maxPerFrame, reachDepth, spreadWidth
          )
        : [];

      if (pulled.length > 0) {
        b.sucking = true;
        b.suckPulse = 1;
        b.filled += pulled.length;
        const fillRatio = Math.min(1, b.filled / b.cap);
        window.SV.Audio.sandSip(fillRatio, b.isTwin || b.isRainbow);

        // 抽样生成极其丝滑的飞沙流粒子飞进瓶口！
        const stepGrain = Math.max(1, Math.floor(pulled.length / 3));
        for (let k = 0; k < pulled.length; k += stepGrain) {
          const g = pulled[k];
          const gx = layout.boxX + (g.gx / window.SV.SandEngine.GRID) * layout.boxW;
          const gy = layout.boxY + (g.gy / window.SV.SandEngine.GRID) * layout.boxH;
          window.SV.VFX.spawnSandStream(gx, gy, b, state.palette[g.colorIdx] || '#ff6b57');
        }
      } else {
        b.sucking = false;
        b.suckPulse = Math.max(0, b.suckPulse - dt * 5);
      }

      // 判定满瓶封存！（或该色全盘沙已彻底吸光时的零残留保护）
      const noColorLeft = !b.isRainbow && stats.colorCounts[b.colorIdx] === 0 && b.filled > 0;
      const allSandGone = window.SV.SandEngine.getStats().totalSand === 0;

      if (b.filled >= b.cap || noColorLeft || allSandGone) {
        completeBottle(i);
        continue;
      }

      // 绕完 1 整圈还没吸满 -> 停泊进底部暂存停机坪（彩虹瓶绕完 1 圈直接退场不占坪！）
      if (b.traveled >= 1.02) {
        state.orbitBottles.splice(i, 1);
        if (b.isRainbow) {
          window.SV.VFX.spawnBurst(b.wx, b.wy, '#f59e0b', 18);
        } else {
          parkBottleToDock(b);
        }
        renderHudUI();
      }
    }

    // 清理：如果某颜色的沙粒已经彻底 0 颗，暂存停机坪里该色半满瓶自动欢快满瓶腾空！
    const latestStats = window.SV.SandEngine.getStats();
    let dockCleaned = false;
    for (let d = state.dock.length - 1; d >= 0; d--) {
      const db = state.dock[d];
      if (latestStats.colorCounts[db.colorIdx] === 0) {
        state.dock.splice(d, 1);
        dockCleaned = true;
        window.SV.Audio.bottleFull();
      }
    }
    if (dockCleaned) renderHudUI();

    // 判定整幅沙画清光胜利！
    if (latestStats.totalSand === 0 && state.status === 'playing') {
      handleVictory();
    }
  }

  function completeBottle(orbitIdx) {
    const b = state.orbitBottles.splice(orbitIdx, 1)[0];
    const colHex = b.isRainbow ? '#f59e0b' : (state.palette[b.colorIdx] || '#e85d3f');
    save.coins += 20;
    persistSave();
    window.SV.Audio.bottleFull();
    window.SV.VFX.spawnBurst(b.wx, b.wy, colHex, 24);
    window.SV.VFX.spawnText(b.wx, b.wy - 18, t('bottleFull'), colHex, 0.96);
    window.SV.VFX.triggerShake(4, 0.14);
    renderHudUI();
  }

  function parkBottleToDock(b) {
    const cleanBottle = {
      id: b.id,
      colorIdx: b.colorIdx,
      cap: b.cap,
      filled: b.filled,
      isRainbow: false
    };

    if (state.dock.length < state.maxDockSlots) {
      state.dock.push(cleanBottle);
      window.SV.Audio.dockPark();
      if (state.dock.length === 1) {
        showHint(t('tapDockHint'));
      } else if (state.dock.length >= state.maxDockSlots - 1) {
        showHint(t('dangerWarn'), true);
      }
    } else {
      // 暂存停机坪满载溢出 -> 触发高转化复活弹窗！
      state.dock.push(cleanBottle);
      renderHudUI();
      handleFail();
      return;
    }

    // 如果停机坪刚满且轨道上已无瓶子在吸，检查是否进入死局
    if (state.dock.length >= state.maxDockSlots && state.orbitBottles.length === 0) {
      // 玩家仍可以点击暂存坪里的瓶子二次出击！只有当所有槽位满且连点也满时提示可二次出击或解锁第5槽
      showHint(t('dangerWarn'), true);
    }
  }

  function handleVictory() {
    state.status = 'won';
    state.orbitBottles = [];
    state.dock = [];
    state.columns = [[], [], []];

    save.streak += 1;
    const reward = 80 + state.levelNum * 20;
    save.coins += reward;
    if (state.levelNum + 1 > save.maxLevel) save.maxLevel = state.levelNum + 1;
    save.level = state.levelNum + 1;
    persistSave();

    window.SV.Audio.victory();
    window.SV.VFX.spawnConfetti(canvasW, canvasH);
    renderHudUI();
    setTimeout(() => showWinModal(reward), 680);
  }

  function handleFail() {
    if (state.status !== 'playing') return;
    state.status = 'failed';
    window.SV.Audio.fail();
    const st = window.SV.SandEngine.getStats();
    const pct = Math.max(3, Math.round((st.totalSand / Math.max(1, st.initialSand)) * 100));
    showFailModal(pct);
  }

  // ================== 高转化 IAA 激励道具 ==================
  function runQuake() {
    state.quakeAnim = 0.55;
    window.SV.SandEngine.quakeSand();
    window.SV.Audio.quake();
    window.SV.VFX.triggerShake(7, 0.3);
    window.SV.VFX.spawnText(canvasW * 0.5, canvasH * 0.5, t('shakeGo'), getTheme().accent, 1.1);
    renderHudUI();
  }

  function actionQuake() {
    if (state.status !== 'playing') return;
    window.SV.Audio.click();
    if (state.freeQuakeLeft > 0) {
      state.freeQuakeLeft -= 1;
      runQuake();
    } else {
      window.SV.IAA.showRewardedVideo('quake', getTheme(), runQuake);
    }
  }

  function actionRainbow() {
    if (state.status !== 'playing') return;
    if (state.orbitBottles.length >= MAX_ORBIT_BOTTLES) return;
    window.SV.Audio.click();
    window.SV.IAA.showRewardedVideo('rainbow', getTheme(), () => {
      const rb = {
        id: state.nextBottleId++,
        colorIdx: -1,
        cap: 420,
        filled: 0,
        isRainbow: true
      };
      launchBottleObj(rb, 0.02);
      window.SV.VFX.spawnText(canvasW * 0.5, canvasH * 0.45, t('rainbowGo'), '#f59e0b', 1.15);
    });
  }

  function actionAutoFill() {
    if (state.status !== 'playing') return;
    window.SV.Audio.click();
    window.SV.IAA.showRewardedVideo('fill', getTheme(), () => {
      // 优先清空暂存停机坪里装沙最多的半满瓶；否则直接满瓶发货队列最前排 1 只瓶！
      let target = null;
      if (state.dock.length > 0) {
        let bestIdx = 0;
        for (let i = 1; i < state.dock.length; i++) {
          if (state.dock[i].filled > state.dock[bestIdx].filled) bestIdx = i;
        }
        target = state.dock.splice(bestIdx, 1)[0];
      } else {
        const col = state.columns.find(c => c.length > 0);
        if (col) target = col.shift();
      }
      if (!target) return;

      const need = Math.max(10, target.cap - target.filled);
      const pulled = window.SV.SandEngine.vacuumAnyColorAnywhere(target.colorIdx, need);
      const layout = state.layout || getLayout(canvasW, canvasH);
      const fakeTarget = { wx: canvasW * 0.5, wy: canvasH * 0.85 };
      const colHex = state.palette[target.colorIdx] || '#e85d3f';
      for (let i = 0; i < pulled.length; i += Math.max(1, Math.floor(pulled.length / 26))) {
        const g = pulled[i];
        const gx = layout.boxX + (g.gx / window.SV.SandEngine.GRID) * layout.boxW;
        const gy = layout.boxY + (g.gy / window.SV.SandEngine.GRID) * layout.boxH;
        window.SV.VFX.spawnSandStream(gx, gy, fakeTarget, colHex);
      }
      window.SV.Audio.bottleFull();
      window.SV.VFX.spawnBurst(canvasW * 0.5, canvasH * 0.5, colHex, 26);
      save.coins += 20;
      persistSave();
      renderHudUI();
      if (window.SV.SandEngine.getStats().totalSand === 0) handleVictory();
    });
  }

  function actionUnlockSlot() {
    if (state.fifthUnlocked || state.status !== 'playing') return;
    window.SV.Audio.click();
    window.SV.IAA.showRewardedVideo('unlock_slot', getTheme(), () => {
      state.fifthUnlocked = true;
      state.maxDockSlots = 5;
      showHint('');
      renderHudUI();
    });
  }

  function actionRevive() {
    window.SV.Audio.click();
    window.SV.IAA.showRewardedVideo('revive', getTheme(), () => {
      hideAllModals();
      state.status = 'playing';
      // 满瓶清走暂存停机坪最多 2 只瓶子 + 赠送一次震盘塌沙！
      for (let k = 0; k < 2 && state.dock.length > 0; k++) {
        const b = state.dock.pop();
        window.SV.SandEngine.vacuumAnyColorAnywhere(b.colorIdx, Math.max(20, b.cap - b.filled));
      }
      runQuake();
      showHint('');
      renderHudUI();
      if (window.SV.SandEngine.getStats().totalSand === 0) handleVictory();
    });
  }

  // ================== Canvas 极简高级手作台面与 3D 玻璃瓶渲染 ==================
  function drawGlassBottleOnOrbit(ctx, b, time) {
    const colHex = b.isRainbow ? `hsl(${(time * 240) % 360}, 92%, 56%)` : (state.palette[b.colorIdx] || '#e85d3f');
    const ratio = Math.min(1, b.filled / Math.max(1, b.cap));

    ctx.save();
    ctx.translate(b.wx, b.wy);

    // 1. 瓶口指向沙框的旋风吸力光锥（吸沙时璀璨脉动！）
    if (b.suckPulse > 0.04) {
      ctx.save();
      const ang = Math.atan2(b.dirY, b.dirX);
      ctx.rotate(ang);
      const coneLen = b.isTwin || b.isRainbow ? 74 : 44;
      const coneW = b.isTwin || b.isRainbow ? 28 : 18;
      const g = ctx.createLinearGradient(8, 0, coneLen, 0);
      g.addColorStop(0, colHex);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.globalAlpha = 0.42 * b.suckPulse;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(8, -5);
      ctx.lineTo(coneLen, -coneW);
      ctx.lineTo(coneLen, coneW);
      ctx.lineTo(8, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 2. 双瓶共振光环
    if (b.isTwin) {
      ctx.save();
      ctx.strokeStyle = colHex;
      ctx.lineWidth = 2.6;
      ctx.globalAlpha = 0.75 + 0.25 * Math.sin(time * 12);
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 3. 晶莹 3D 小玻璃瓶主体
    const bw = 24;
    const bh = 30;
    const scale = 1 + b.suckPulse * 0.08;
    ctx.scale(scale, scale);

    // 投影
    ctx.fillStyle = 'rgba(40, 32, 24, 0.16)';
    ctx.beginPath();
    ctx.ellipse(0, bh * 0.52, bw * 0.52, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // 透明玻璃轮廓
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(-bw / 2, -bh / 2 + 4, bw, bh - 4, 8);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.fill();
    ctx.clip();

    // 内部实时波浪彩沙液面！
    const fillH = Math.max(3, (bh - 6) * ratio);
    ctx.fillStyle = colHex;
    ctx.fillRect(-bw / 2, bh / 2 - fillH, bw, fillH + 2);

    // 液面高光线
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.fillRect(-bw / 2, bh / 2 - fillH, bw, 2.5);
    ctx.restore();

    // 玻璃轮廓描边
    ctx.strokeStyle = colHex;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(-bw / 2, -bh / 2 + 4, bw, bh - 4, 8);
    ctx.stroke();

    // 瓶口彩色颈圈
    ctx.fillStyle = colHex;
    ctx.beginPath();
    ctx.roundRect(-7, -bh / 2 - 1, 14, 6, 3);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 左侧晶莹玻璃反光竖条
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    ctx.roundRect(-bw / 2 + 3.5, -bh / 2 + 7, 3.2, bh - 12, 2);
    ctx.fill();

    // 剩余进度小标签
    const pct = Math.round(ratio * 100);
    ctx.font = '900 9.5px "Inter", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.strokeText(b.isRainbow ? '🌈' : `${pct}%`, 0, 3);
    ctx.fillStyle = '#1e293b';
    ctx.fillText(b.isRainbow ? '🌈' : `${pct}%`, 0, 3);

    ctx.restore();
  }

  function renderCanvas() {
    const theme = getTheme();
    const layout = getLayout(canvasW, canvasH);
    state.layout = layout;
    const shake = window.SV.VFX.getShake();
    const qOffX = state.quakeAnim > 0 ? Math.sin(animTime * 68) * (state.quakeAnim / 0.55) * 9 : 0;

    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.save();
    ctx.translate(shake.x + qOffX, shake.y);

    // 1. 极简高级环形凹槽轨道（清晰引导瓶子绕框路线）
    const trPad = 21;
    ctx.save();
    ctx.strokeStyle = theme.trackColor;
    ctx.lineWidth = 18;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.roundRect(
      layout.boxX - trPad, layout.boxY - trPad,
      layout.boxW + trPad * 2, layout.boxH + trPad * 2,
      26
    );
    ctx.stroke();

    // 轨道中心淡雅流向虚线
    ctx.strokeStyle = 'rgba(130, 118, 105, 0.28)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 10]);
    ctx.lineDashOffset = -animTime * 28;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 2. 透明厚亚克力玻璃沙画框底板
    ctx.save();
    ctx.shadowColor = 'rgba(55, 45, 35, 0.12)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(layout.boxX - 6, layout.boxY - 6, layout.boxW + 12, layout.boxH + 12, 18);
    ctx.fill();
    ctx.restore();

    // 内部柔和空槽底色（让剩余沙子轮廓清清楚楚！）
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(layout.boxX, layout.boxY, layout.boxW, layout.boxH, 12);
    ctx.fillStyle = '#f5f1eb';
    ctx.fill();
    ctx.clip();

    // 3. 实时渲染 80x80 真物理 Falling Sand 彩沙画！
    window.SV.SandEngine.renderTo(ctx, layout.boxX, layout.boxY, layout.boxW, layout.boxH);

    // 玻璃画框右上角微妙斜向玻璃反光
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.moveTo(layout.boxX + layout.boxW * 0.62, layout.boxY);
    ctx.lineTo(layout.boxX + layout.boxW * 0.88, layout.boxY);
    ctx.lineTo(layout.boxX + layout.boxW * 0.35, layout.boxY + layout.boxH);
    ctx.lineTo(layout.boxX + layout.boxW * 0.12, layout.boxY + layout.boxH);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 画框精致边框
    ctx.strokeStyle = theme.frameBorder;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(layout.boxX - 6, layout.boxY - 6, layout.boxW + 12, layout.boxH + 12, 18);
    ctx.stroke();

    // 4. 双瓶共振能量电弧连线
    for (let i = 0; i < state.orbitBottles.length; i++) {
      for (let j = i + 1; j < state.orbitBottles.length; j++) {
        const a = state.orbitBottles[i];
        const b = state.orbitBottles[j];
        if (a.isTwin && b.isTwin && a.colorIdx === b.colorIdx) {
          ctx.save();
          ctx.strokeStyle = state.palette[a.colorIdx];
          ctx.lineWidth = 3.5;
          ctx.globalAlpha = 0.65;
          ctx.setLineDash([8, 6]);
          ctx.lineDashOffset = -animTime * 60;
          ctx.beginPath();
          ctx.moveTo(a.wx, a.wy);
          ctx.lineTo(b.wx, b.wy);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 5. 轨道上高速吸沙的 3D 玻璃瓶
    state.orbitBottles.forEach(b => drawGlassBottleOnOrbit(ctx, b, animTime));

    // 6. 飞沙流、满瓶彩沙烟花、浮动大字、庆典彩带
    window.SV.VFX.render(ctx);

    ctx.restore();
  }

  // ================== DOM UI 同步与极简高级主题切换 ==================
  function showHint(msg, isDanger = false) {
    const el = document.getElementById('hint-strip');
    if (!el) return;
    if (!msg) {
      el.textContent = t('queueLabel');
      el.classList.remove('danger');
      return;
    }
    el.textContent = msg;
    el.classList.toggle('danger', isDanger);
  }

  function applyTheme(themeId, reloadSand = true) {
    save.themeId = themeId;
    persistSave();
    const theme = getTheme();
    window.SV.Audio.setTheme(themeId);

    const root = document.documentElement;
    root.style.setProperty('--accent', theme.accent);
    root.style.setProperty('--accent-soft', theme.accentSoft);
    root.style.setProperty('--text-main', theme.textMain);
    root.style.setProperty('--text-muted', theme.textMuted);

    document.getElementById('app-frame').style.background = theme.deskBg;
    document.querySelectorAll('.market-pill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.market === themeId);
    });
    document.getElementById('brand-title').textContent = theme.title;

    if (reloadSand) {
      startLevel(state.levelNum);
    } else {
      renderHudUI();
    }
  }

  function renderBottleMiniHTML(b, isFront) {
    const hex = state.palette[b.colorIdx] || '#e85d3f';
    const pct = Math.min(100, Math.round((b.filled / Math.max(1, b.cap)) * 100));
    const rem = Math.max(0, b.cap - b.filled);
    return `
      <div class="glass-bottle ${isFront ? 'front' : 'back'}" style="--b-col:${hex};">
        <div class="bottle-cap"></div>
        <div class="bottle-body">
          <div class="bottle-fill" style="height:${Math.max(14, pct || 22)}%;"></div>
          <div class="bottle-gloss"></div>
          <span class="bottle-num">${pct > 0 ? `${pct}%` : rem}</span>
        </div>
      </div>
    `;
  }

  function renderHudUI() {
    const theme = getTheme();
    const stats = window.SV.SandEngine.getStats();
    const clearPct = stats.initialSand > 0
      ? Math.round(((stats.initialSand - stats.totalSand) / stats.initialSand) * 100)
      : 0;

    document.getElementById('hud-level').textContent = t('level', { n: state.levelNum });
    document.getElementById('art-name').textContent = state.pattern ? state.pattern.name : '';
    document.getElementById('hud-coins').textContent = save.coins;
    document.getElementById('progress-fill').style.width = `${clearPct}%`;
    document.getElementById('progress-text').textContent = `${clearPct}%`;
    document.getElementById('btn-gallery-label').textContent = t('galleryBtn');
    document.getElementById('btn-iaa-label').textContent = t('iaaBtn');
    document.getElementById('btn-mute').textContent = save.muted ? '🔇' : '🔊';

    const streakEl = document.getElementById('hud-streak');
    if (save.streak >= 2) {
      streakEl.textContent = t('streakBadge', { n: save.streak });
      streakEl.style.display = 'inline-flex';
    } else {
      streakEl.style.display = 'none';
    }

    // 暂存停机坪 (4 + 1 广告解锁)
    const dockEl = document.getElementById('dock-slots');
    let dHtml = '';
    for (let i = 0; i < 5; i++) {
      if (i === 4 && !state.fifthUnlocked) {
        const urgent = state.dock.length >= 3;
        dHtml += `
          <button class="dock-slot locked ${urgent ? 'pulse-urgent' : ''}" id="btn-unlock-dock">
            <span class="lock-plus">+1</span>
            <span class="lock-ad">▶ ${t('adTag')}</span>
          </button>
        `;
      } else {
        const db = state.dock[i];
        if (db) {
          dHtml += `
            <button class="dock-slot occupied" data-dock="${i}" title="${t('tapDockHint')}">
              ${renderBottleMiniHTML(db, true)}
            </button>
          `;
        } else {
          dHtml += `<div class="dock-slot empty"></div>`;
        }
      }
    }
    dockEl.innerHTML = dHtml;
    const unlockBtn = document.getElementById('btn-unlock-dock');
    if (unlockBtn) unlockBtn.onclick = actionUnlockSlot;
    dockEl.querySelectorAll('.dock-slot.occupied').forEach(btn => {
      btn.onclick = () => onClickDockSlot(parseInt(btn.dataset.dock, 10));
    });

    // 底部 3 列吸沙瓶排队队列
    const qEl = document.getElementById('queue-cols');
    const orbitFull = state.orbitBottles.length >= MAX_ORBIT_BOTTLES;
    let qHtml = '';
    for (let c = 0; c < 3; c++) {
      const col = state.columns[c];
      const front = col[0];
      const next1 = col[1];
      const restCount = Math.max(0, col.length - 1);
      if (front) {
        qHtml += `
          <button class="queue-col ${orbitFull ? 'busy' : ''}" data-col="${c}">
            <div class="queue-stack">
              ${next1 ? `<div class="queue-behind" style="background:${state.palette[next1.colorIdx]};"></div>` : ''}
              ${renderBottleMiniHTML(front, true)}
            </div>
            <span class="queue-rem">${restCount > 0 ? `+${restCount}` : 'LAST'}</span>
          </button>
        `;
      } else {
        qHtml += `<div class="queue-col empty-col">✓</div>`;
      }
    }
    qEl.innerHTML = qHtml;
    qEl.querySelectorAll('.queue-col[data-col]').forEach(btn => {
      btn.onclick = () => onClickQueueColumn(parseInt(btn.dataset.col, 10));
    });

    // 三大 IAA 道具栏
    document.getElementById('tool-shake-name').textContent = t('toolShake');
    document.getElementById('tool-rainbow-name').textContent = t('toolRainbow');
    document.getElementById('tool-fill-name').textContent = t('toolFill');

    const sb = document.getElementById('badge-shake');
    if (state.freeQuakeLeft > 0) {
      sb.textContent = `${t('freeTag')} x${state.freeQuakeLeft}`;
      sb.className = 'tool-free-badge';
    } else {
      sb.textContent = `▶ ${t('adTag')}`;
      sb.className = 'tool-ad-badge';
    }
    document.getElementById('badge-rainbow').textContent = `▶ ${t('adTag')}`;
    document.getElementById('badge-fill').textContent = `▶ ${t('adTag')}`;
  }

  // ================== 弹窗系统 ==================
  function hideAllModals() {
    document.querySelectorAll('.modal-backdrop').forEach(m => m.classList.remove('show'));
  }

  function showWinModal(reward) {
    const modal = document.getElementById('win-modal');
    document.getElementById('win-title').textContent = t('winTitle');
    document.getElementById('win-hook').textContent = t('winHook', { p: state.beatRate });
    document.getElementById('win-coins-label').textContent = t('winCoins');
    document.getElementById('win-coins-val').textContent = `+${reward}`;

    const dblBtn = document.getElementById('btn-win-double');
    dblBtn.textContent = `▶ ${t('winDoubleBtn', { c: reward })}`;
    dblBtn.style.display = 'flex';
    dblBtn.onclick = () => {
      if (state.doubleClaimed) return;
      window.SV.IAA.showRewardedVideo('double_reward', getTheme(), () => {
        state.doubleClaimed = true;
        save.coins += reward;
        persistSave();
        document.getElementById('win-coins-val').textContent = `+${reward * 2} (2X!)`;
        dblBtn.style.display = 'none';
        renderHudUI();
      });
    };

    const nextBtn = document.getElementById('btn-win-next');
    nextBtn.textContent = t('winNextBtn');
    nextBtn.onclick = () => {
      window.SV.Audio.click();
      modal.classList.remove('show');
      window.SV.IAA.maybeShowInterstitial(state.levelNum, getTheme(), () => {
        startLevel(state.levelNum + 1);
      });
    };
    modal.classList.add('show');
  }

  function showFailModal(remainPct) {
    const modal = document.getElementById('fail-modal');
    document.getElementById('fail-title').textContent = t('failTitle');
    document.getElementById('fail-progress').textContent = t('failProgress', { p: remainPct });

    document.getElementById('btn-fail-revive').textContent = `▶ ${t('failReviveBtn')}`;
    document.getElementById('btn-fail-revive').onclick = actionRevive;
    document.getElementById('btn-fail-retry').textContent = t('failRetryBtn');
    document.getElementById('btn-fail-retry').onclick = () => {
      window.SV.Audio.click();
      save.streak = 0;
      persistSave();
      startLevel(state.levelNum);
    };
    modal.classList.add('show');
  }

  // 生成沙画缩略图 DataURL 用于画册展示
  function renderPatternThumb(pattern) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#f5f1eb';
    g.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const ch = pattern.grid[y][x];
        if (ch >= '0' && ch <= '4') {
          g.fillStyle = pattern.palette[ch.charCodeAt(0) - 48];
          g.fillRect(x * 4, y * 4, 4, 4);
        }
      }
    }
    return c.toDataURL();
  }

  function showGalleryModal() {
    window.SV.Audio.click();
    const theme = getTheme();
    const list = window.SV.PATTERNS[theme.id] || window.SV.PATTERNS.cn;
    document.getElementById('gal-title').textContent = t('galleryTitle');
    document.getElementById('gal-sub').textContent = t('gallerySub');
    document.getElementById('gal-grid').innerHTML = list.map((pat, i) => {
      const lv = i + 1;
      const owned = save.maxLevel > lv;
      const thumb = renderPatternThumb(pat);
      return `
        <div class="gal-card ${owned ? 'owned' : 'locked'}">
          <img class="gal-thumb ${owned ? '' : 'dim'}" src="${thumb}" alt="${pat.name}" />
          <div class="gal-name">${pat.name}</div>
          <span class="gal-badge">${owned ? t('unlocked') : t('lockedAt', { n: lv })}</span>
        </div>
      `;
    }).join('');
    document.getElementById('gallery-modal').classList.add('show');
  }

  function showIaaModal() {
    window.SV.Audio.click();
    const theme = getTheme();
    const st = window.SV.IAA.getStats(theme);
    const ipu = st.rvViews + st.ivViews;
    document.getElementById('iaa-body').innerHTML = `
      <div class="iaa-market-banner">
        <span>当前市场：<strong>${theme.flag} ${theme.shortLabel}</strong></span>
        <span>RV eCPM: <strong>${st.cur}${st.rvEcpm}</strong> · IV eCPM: <strong>${st.cur}${st.ivEcpm}</strong></span>
      </div>
      <div class="iaa-kpi-grid">
        <div class="iaa-kpi"><div class="kpi-val">${st.rvViews}</div><div class="kpi-label">激励视频 (RV)</div></div>
        <div class="iaa-kpi"><div class="kpi-val">${st.ivViews}</div><div class="kpi-label">智能插屏 (IV)</div></div>
        <div class="iaa-kpi"><div class="kpi-val">${ipu}</div><div class="kpi-label">本会话 IPU</div></div>
        <div class="iaa-kpi highlight"><div class="kpi-val">${st.cur}${st.sessionRev.toFixed(3)}</div><div class="kpi-label">单用户贡献</div></div>
      </div>
      <div class="iaa-placement-list">
        <div class="iaa-row"><span>🔓 解锁第 5 停机坪</span><strong>${st.placements.unlock_slot} 次</strong></div>
        <div class="iaa-row"><span>🌪️ 震盘塌沙</span><strong>${st.placements.quake} 次</strong></div>
        <div class="iaa-row"><span>🌈 彩虹通吸瓶</span><strong>${st.placements.rainbow} 次</strong></div>
        <div class="iaa-row"><span>✨ 一键满瓶发货</span><strong>${st.placements.fill} 次</strong></div>
        <div class="iaa-row"><span>❤️ 满坪复活 / 💰 双倍</span><strong>${st.placements.revive + st.placements.double_reward} 次</strong></div>
      </div>
      <div class="iaa-projection">
        按当前市场基准测算，10 万 DAU 日均 IAA 流水预估约
        <strong>${st.cur}${Math.round(st.projected100kDau).toLocaleString()} / 天</strong>
      </div>
    `;
    document.getElementById('iaa-modal').classList.add('show');
  }

  // ================== 主循环 ==================
  function resizeCanvas() {
    const stage = document.getElementById('sand-stage');
    const rect = stage.getBoundingClientRect();
    const side = Math.max(260, Math.floor(Math.min(rect.width, rect.height)));
    canvasW = Math.floor(rect.width);
    canvasH = Math.max(side, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = canvasW * dpr;
    canvas.height = canvasH * dpr;
    canvas.style.width = `${canvasW}px`;
    canvas.style.height = `${canvasH}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  let hudThrottle = 0;
  function loop(ts) {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.04, (ts - lastTs) / 1000);
    lastTs = ts;
    animTime += dt;

    if (state.quakeAnim > 0) state.quakeAnim = Math.max(0, state.quakeAnim - dt);

    // 实时 Falling Sand 真物理沙崩模拟（每帧 2 步，60fps 丝滑流动！）
    window.SV.SandEngine.stepGravity(2);

    const layout = getLayout(canvasW, canvasH);
    state.layout = layout;
    if (state.status === 'playing') {
      stepOrbitBottles(dt, layout);
    }

    window.SV.VFX.update(dt);
    renderCanvas();

    // 轨道上有瓶子吸沙时每 120ms 轻刷新进度条
    hudThrottle += dt;
    if (hudThrottle >= 0.12 && state.orbitBottles.length > 0) {
      hudThrottle = 0;
      const stats = window.SV.SandEngine.getStats();
      const clearPct = stats.initialSand > 0
        ? Math.round(((stats.initialSand - stats.totalSand) / stats.initialSand) * 100)
        : 0;
      document.getElementById('progress-fill').style.width = `${clearPct}%`;
      document.getElementById('progress-text').textContent = `${clearPct}%`;
    }

    requestAnimationFrame(loop);
  }

  function init() {
    window.SV.Audio.setMuted(save.muted);
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    document.querySelectorAll('.market-pill').forEach(btn => {
      btn.onclick = () => {
        window.SV.Audio.click();
        applyTheme(btn.dataset.market, true);
      };
    });

    document.getElementById('btn-prev-lv').onclick = () => { window.SV.Audio.click(); startLevel(Math.max(1, state.levelNum - 1)); };
    document.getElementById('btn-next-lv').onclick = () => { window.SV.Audio.click(); startLevel(state.levelNum + 1); };
    document.getElementById('btn-restart').onclick = () => { window.SV.Audio.click(); startLevel(state.levelNum); };
    document.getElementById('btn-mute').onclick = () => {
      save.muted = !save.muted;
      window.SV.Audio.setMuted(save.muted);
      persistSave();
      renderHudUI();
      if (!save.muted) window.SV.Audio.click();
    };

    document.getElementById('btn-gallery').onclick = showGalleryModal;
    document.getElementById('btn-iaa').onclick = showIaaModal;
    document.getElementById('btn-tool-shake').onclick = actionQuake;
    document.getElementById('btn-tool-rainbow').onclick = actionRainbow;
    document.getElementById('btn-tool-fill').onclick = actionAutoFill;

    document.querySelectorAll('.modal-close-btn').forEach(btn => {
      btn.onclick = () => { window.SV.Audio.click(); hideAllModals(); };
    });
    document.getElementById('btn-iaa-reset').onclick = () => {
      window.SV.IAA.reset();
      showIaaModal();
    };

    const params = new URLSearchParams(window.location.search);
    const pm = params.get('market');
    const pl = parseInt(params.get('level'), 10);
    if (pm && window.SV.THEMES[pm]) save.themeId = pm;
    const initLv = Number.isFinite(pl) && pl >= 1 ? pl : save.level;

    state.levelNum = initLv;
    applyTheme(save.themeId, true);
    requestAnimationFrame(loop);
  }

  return { init, startLevel, applyTheme };
})();

window.addEventListener('DOMContentLoaded', () => {
  window.SV.Game.init();
});
