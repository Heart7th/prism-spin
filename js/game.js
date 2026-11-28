/**
 * 折光匣 Prism Spin - 核心游戏主控引擎
 * 完整串联：同心环拖拽旋转物理、共振贯通/棱镜折光射线追踪、破冰连锁、
 * 订单匣自动回流、三道具技能、三市场实时热切换、图鉴持久化和 IAA 变现闭环
 */
window.PS = window.PS || {};

window.PS.Game = (() => {
  const SAVE_KEY = 'prism_spin_save_v1';

  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  // 持久化玩家存档
  let save = loadSave();

  function loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          themeId: parsed.themeId || 'cn',
          level: parsed.level || 1,
          maxLevel: parsed.maxLevel || 1,
          coins: typeof parsed.coins === 'number' ? parsed.coins : 120,
          streak: parsed.streak || 0,
          muted: !!parsed.muted
        };
      }
    } catch (_) {}
    return { themeId: 'cn', level: 1, maxLevel: 1, coins: 120, streak: 0, muted: false };
  }

  function persistSave() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    } catch (_) {}
  }

  // 运行期关卡状态
  const state = {
    levelNum: 1,
    rings: 2,
    sectors: 6,
    numColors: 3,
    grid: [],
    ringAngles: [],
    orderQueue: [],
    activeOrders: [null, null], // 顶部 2 个活跃订单匣: { id, color, filled, incoming }
    dock: [],                   // 底部暂存槽: { color, isWild, arriving }
    maxDockSlots: 4,
    fifthSlotUnlocked: false,
    totalGems: 0,
    clearedGems: 0,
    activeRays: [],
    pendingFlights: 0,
    dragRing: -1,
    dragStartAngle: 0,
    dragLastAngle: 0,
    dragMovedRad: 0,
    dragStartTime: 0,
    dragTargetCell: null,
    hint: null,
    tutorialMode: 'none',
    beatRate: '88.6',
    status: 'playing', // 'playing' | 'won' | 'failed'
    doubleClaimed: false,
    lastLayout: null,
    nextOrderUid: 1
  };

  let animTime = 0;
  let lastFrameTs = 0;
  let canvasW = 390;
  let canvasH = 420;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let failCheckTimeout = null;

  function getTheme() {
    return window.PS.THEMES[save.themeId] || window.PS.THEMES.cn;
  }

  function t(key, vars = {}) {
    const theme = getTheme();
    let str = (theme.i18n && theme.i18n[key]) || key;
    Object.keys(vars).forEach(k => {
      str = str.replace(`{${k}}`, vars[k]);
    });
    return str;
  }

  // ================== 折光与共振射线核心寻路算法 ==================
  function computeActiveRays() {
    const rays = [];
    const { rings, sectors, grid } = state;

    for (let s = 0; s < sectors; s++) {
      let r = rings - 1;
      let curS = s;
      const pathNodes = [];
      const gems = [];
      const prisms = [];
      const blockingIce = [];
      let rayColor = -1; // -1 表示尚未锁定颜色（比如起始是 wild 或棱镜）
      let hasRefract = false;

      // 从最外环向盘心探测
      while (r >= 0) {
        const cell = grid[r][curS];
        if (!cell) {
          // 空槽直接穿透
          r--;
          continue;
        }

        if (cell.type === 'prism') {
          pathNodes.push({ r, s: curS });
          prisms.push({ r, s: curS, dir: cell.dir });
          hasRefract = true;
          curS = (curS + cell.dir + sectors) % sectors;
          r--;
          continue;
        }

        if (cell.frozen) {
          // 遇到冰封阻挡：若已有已采集晶核，记录这颗紧邻的冰封以便震碎
          if (gems.length > 0) {
            blockingIce.push({ r, s: curS });
          }
          break;
        }

        // 普通 gem 或 wild
        if (gems.length === 0) {
          gems.push({ r, s: curS, cell });
          pathNodes.push({ r, s: curS });
          if (cell.type === 'gem') rayColor = cell.color;
          r--;
        } else {
          const matches = cell.type === 'wild' || rayColor === -1 || cell.color === rayColor;
          if (matches) {
            gems.push({ r, s: curS, cell });
            pathNodes.push({ r, s: curS });
            if (rayColor === -1 && cell.type === 'gem') rayColor = cell.color;
            r--;
          } else {
            break;
          }
        }
      }

      if (gems.length > 0) {
        rays.push({
          entrySector: s,
          color: rayColor,
          gems,
          prisms,
          pathNodes,
          blockingIce,
          hasRefract: hasRefract && gems.length >= 2
        });
      }
    }

    state.activeRays = rays;
  }

  // 检查是否极端情况只剩冰封，若是则自动融解保护 100% 可解
  function ensureNotIceLocked() {
    let anyUnfrozen = false;
    const frozenCells = [];
    for (let r = 0; r < state.rings; r++) {
      for (let s = 0; s < state.sectors; s++) {
        const c = state.grid[r][s];
        if (!c || c.type === 'prism') continue;
        if (!c.frozen) anyUnfrozen = true;
        else frozenCells.push({ r, s, cell: c });
      }
    }
    if (!anyUnfrozen && frozenCells.length > 0) {
      frozenCells.forEach(({ r, s, cell }) => {
        cell.frozen = false;
        if (state.lastLayout) {
          const pos = window.PS.Renderer.getSlotPos(state.lastLayout, r, s, state.sectors, state.ringAngles[r] || 0);
          window.PS.VFX.spawnIceShatter(pos.x, pos.y);
        }
      });
      window.PS.Audio.shatter();
      computeActiveRays();
    }
  }

  // 旋转某环整数步（steps > 0 顺时针，< 0 逆时针）
  function rotateRingData(r, steps) {
    const sectors = state.sectors;
    const norm = ((steps % sectors) + sectors) % sectors;
    if (norm === 0) return;
    const oldRow = state.grid[r];
    const newRow = Array(sectors);
    for (let s = 0; s < sectors; s++) {
      newRow[(s + norm) % sectors] = oldRow[s];
    }
    state.grid[r] = newRow;
    computeActiveRays();
  }

  // ================== 关卡加载与订单管理 ==================
  function startLevel(levelNum) {
    if (failCheckTimeout) {
      clearTimeout(failCheckTimeout);
      failCheckTimeout = null;
    }
    window.PS.VFX.clear();

    const data = window.PS.Levels.getLevel(levelNum);
    state.levelNum = data.id;
    state.rings = data.rings;
    state.sectors = data.sectors;
    state.numColors = data.numColors;
    state.grid = data.grid.map(row => row.map(cell => (cell ? { ...cell } : null)));
    state.ringAngles = Array(data.rings).fill(0);
    state.orderQueue = [...data.orders];
    state.activeOrders = [null, null];
    state.dock = [];
    state.maxDockSlots = 4;
    state.fifthSlotUnlocked = false;
    state.pendingFlights = 0;
    state.dragRing = -1;
    state.hint = null;
    state.tutorialMode = data.tutorial || 'none';
    state.beatRate = data.beatRate || '85.0';
    state.status = 'playing';
    state.doubleClaimed = false;

    // 统计本关需要消除的晶核总数
    let total = 0;
    for (let r = 0; r < state.rings; r++) {
      for (let s = 0; s < state.sectors; s++) {
        const c = state.grid[r][s];
        if (c && (c.type === 'gem' || c.type === 'wild')) total++;
      }
    }
    state.totalGems = total;
    state.clearedGems = 0;

    // 填充初始 2 个顶部订单匣
    refillActiveOrders();
    computeActiveRays();

    // 第 1 关自动设置清晰新手指引
    if (state.tutorialMode === 'spin_align') {
      state.hint = { type: 'spin', ring: state.rings - 1, dir: -1 };
      showBanner(t('tutSpin'));
    } else if (state.tutorialMode === 'prism') {
      showBanner(t('tutPrism'));
    } else if (state.tutorialMode === 'freeze') {
      showBanner(t('tutFreeze'));
    } else {
      hideBanner();
    }

    hideAllModals();
    renderHudUI();
  }

  function refillActiveOrders() {
    for (let i = 0; i < 2; i++) {
      if (!state.activeOrders[i] && state.orderQueue.length > 0) {
        const nextColor = state.orderQueue.shift();
        state.activeOrders[i] = {
          uid: state.nextOrderUid++,
          color: nextColor,
          filled: 0,
          incoming: 0
        };
      }
    }
  }

  // 查找顶部能接收某颜色/万能晶核的订单槽位索引
  function findMatchingOrderSlot(color, isWild) {
    let bestIdx = -1;
    let bestProgress = -1;
    for (let i = 0; i < 2; i++) {
      const ord = state.activeOrders[i];
      if (!ord) continue;
      if (ord.filled + ord.incoming >= 3) continue;
      if (isWild || ord.color === color) {
        const prog = ord.filled + ord.incoming;
        if (prog > bestProgress) {
          bestProgress = prog;
          bestIdx = i;
        }
      }
    }
    return bestIdx;
  }

  // 获取 DOM 元素在 Canvas 坐标系内的中心位置（用于精准飞行终点）
  function getDomCenterInCanvas(el) {
    if (!el) return { x: canvasW * 0.5, y: 20 };
    const cRect = canvas.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    return {
      x: eRect.left + eRect.width * 0.5 - cRect.left,
      y: eRect.top + eRect.height * 0.5 - cRect.top
    };
  }

  // 触发采集某条射线上的晶核
  function triggerRayHarvest(ray) {
    if (state.status !== 'playing') return;
    const theme = getTheme();
    const layout = state.lastLayout || window.PS.Renderer.getLayout(canvasW, canvasH, state.rings);

    // 取消当前指引
    if (state.hint) {
      state.hint = null;
      if (state.tutorialMode === 'spin_align') {
        state.tutorialMode = 'none';
        hideBanner();
      }
    }

    const chainLen = ray.gems.length;
    const rayColorObj = ray.color >= 0 ? theme.colors[ray.color] : { hex: '#ffe169', light: '#ffffff', glow: 'rgba(255,225,105,0.8)' };

    // 1. 若 >= 2 颗，触发震撼的折光激光束特效！
    if (chainLen >= 2) {
      const pts = ray.pathNodes.map(n => window.PS.Renderer.getSlotPos(layout, n.r, n.s, state.sectors, state.ringAngles[n.r] || 0));
      window.PS.VFX.spawnBeam(pts, rayColorObj.hex, rayColorObj.glow);
      window.PS.VFX.triggerShake(ray.hasRefract ? 8 : 5 + chainLen, 0.24);
      window.PS.Audio.beam(chainLen, ray.hasRefract);
      if (ray.hasRefract) window.PS.Audio.refract();

      const midPt = pts[Math.floor(pts.length / 2)];
      const label = ray.hasRefract
        ? t('comboRefract', { n: chainLen })
        : t('comboPierce', { n: chainLen });
      window.PS.VFX.spawnFloatingText(midPt.x, midPt.y - 18, label, theme.palette.accentStrong, 1.15);
    } else {
      const g0 = ray.gems[0];
      const pos0 = window.PS.Renderer.getSlotPos(layout, g0.r, g0.s, state.sectors, state.ringAngles[g0.r] || 0);
      window.PS.VFX.spawnBurst(pos0.x, pos0.y, rayColorObj.hex, 12, 0.85);
      window.PS.Audio.pluck(Math.max(0, ray.color), 0);
    }

    // 2. 破冰检测：相邻同环 / 同轴 / 射线末端顶到的冰封全部震碎
    const iceToShatter = new Map();
    ray.blockingIce.forEach(p => iceToShatter.set(`${p.r},${p.s}`, p));
    ray.gems.forEach(({ r, s }) => {
      const neighbors = [
        { r, s: (s + 1) % state.sectors },
        { r, s: (s - 1 + state.sectors) % state.sectors },
        { r: r + 1, s },
        { r: r - 1, s }
      ];
      neighbors.forEach(nb => {
        if (nb.r >= 0 && nb.r < state.rings) {
          const nc = state.grid[nb.r][nb.s];
          if (nc && nc.frozen) iceToShatter.set(`${nb.r},${nb.s}`, nb);
        }
      });
    });

    if (iceToShatter.size > 0) {
      window.PS.Audio.shatter();
      iceToShatter.forEach(({ r, s }) => {
        const cell = state.grid[r][s];
        if (cell && cell.frozen) {
          cell.frozen = false;
          const pos = window.PS.Renderer.getSlotPos(layout, r, s, state.sectors, state.ringAngles[r] || 0);
          window.PS.VFX.spawnIceShatter(pos.x, pos.y);
          window.PS.VFX.spawnFloatingText(pos.x, pos.y - 12, t('shatterText'), '#a6f0ff', 0.92);
        }
      });
    }

    // 3. 逐颗起飞前往顶部订单匣或底部暂存槽
    ray.gems.forEach(({ r, s, cell }, idx) => {
      const pos = window.PS.Renderer.getSlotPos(layout, r, s, state.sectors, state.ringAngles[r] || 0);
      state.grid[r][s] = null;
      state.clearedGems++;

      const isWild = cell.type === 'wild';
      const colorIdx = isWild ? -1 : cell.color;
      const colorObj = isWild ? { hex: '#ffe169', light: '#ffffff' } : theme.colors[colorIdx];

      // 延迟 45ms 错落起飞更有连珠快感
      setTimeout(() => {
        dispatchGemToTarget(pos.x, pos.y, colorIdx, isWild, colorObj);
      }, idx * 45);
    });

    ensureNotIceLocked();
    computeActiveRays();
    renderHudUI();
  }

  // 把采集下来的晶核分配到顶部订单匣或底部暂存槽
  function dispatchGemToTarget(startX, startY, colorIdx, isWild, colorObj) {
    const orderSlot = findMatchingOrderSlot(colorIdx, isWild);
    state.pendingFlights++;

    if (orderSlot !== -1) {
      const order = state.activeOrders[orderSlot];
      order.incoming += 1;
      const orderUid = order.uid;
      const trayEl = document.querySelector(`.order-tray[data-slot="${orderSlot}"]`);
      const targetPos = getDomCenterInCanvas(trayEl);

      window.PS.VFX.spawnFlyingGem(startX, startY, targetPos.x, targetPos.y, colorObj, isWild, () => {
        state.pendingFlights = Math.max(0, state.pendingFlights - 1);
        const curOrd = state.activeOrders[orderSlot];
        if (curOrd && curOrd.uid === orderUid) {
          curOrd.incoming = Math.max(0, curOrd.incoming - 1);
          curOrd.filled += 1;
          pulseElement(trayEl);

          if (curOrd.filled >= 3) {
            completeOrderSlot(orderSlot, targetPos.x, targetPos.y);
          } else {
            renderHudUI();
            checkGameEndConditions();
          }
        } else {
          renderHudUI();
          checkGameEndConditions();
        }
      });
    } else {
      // 落入底部暂存槽
      const dockIndex = state.dock.length;
      const item = { color: colorIdx, isWild, arriving: true };
      state.dock.push(item);
      renderHudUI();

      const slotEl = document.querySelector(`.dock-slot[data-index="${Math.min(dockIndex, state.maxDockSlots - 1)}"]`);
      const targetPos = getDomCenterInCanvas(slotEl);

      window.PS.VFX.spawnFlyingGem(startX, startY, targetPos.x, targetPos.y, colorObj, isWild, () => {
        state.pendingFlights = Math.max(0, state.pendingFlights - 1);
        item.arriving = false;
        pulseElement(slotEl);
        renderHudUI();

        // 落地后立即检查新订单是否已需要它，若需要立刻自动回流！
        if (!flushDockToOrders()) {
          // 如果暂存槽仅剩 1 格，触发温和危机警告与第 5 槽脉冲引导
          if (state.dock.length === state.maxDockSlots - 1 && !state.fifthSlotUnlocked) {
            window.PS.Audio.dockWarning();
            showBanner(t('dangerWarn'), true);
          }
          checkGameEndConditions();
        }
      });
    }
  }

  // 顶部订单匣满 3 颗封匣爆发
  function completeOrderSlot(slotIdx, fxX, fxY) {
    const theme = getTheme();
    const ord = state.activeOrders[slotIdx];
    const colorObj = theme.colors[ord.color] || { hex: '#ffe169' };

    save.coins += 25;
    persistSave();

    window.PS.Audio.trayComplete();
    window.PS.VFX.spawnBurst(fxX, fxY + 12, colorObj.hex, 24, 1.25);
    window.PS.VFX.spawnShockwave(fxX, fxY + 12, '#ffe47a', 68, 0.42);
    window.PS.VFX.spawnFloatingText(fxX, Math.max(40, fxY + 26), t('trayDone', { c: 25 }), '#ffe88a', 1.0);
    window.PS.VFX.triggerShake(4.5, 0.16);

    state.activeOrders[slotIdx] = null;
    refillActiveOrders();
    renderHudUI();

    // 紧接着让底部暂存槽中匹配新订单的晶核“嗖嗖”自动回流！
    setTimeout(() => {
      flushDockToOrders();
      checkGameEndConditions();
    }, 110);
  }

  // 底部暂存槽自动向顶部新订单匣回流连消
  function flushDockToOrders() {
    let movedAny = false;
    const theme = getTheme();

    for (let i = state.dock.length - 1; i >= 0; i--) {
      const item = state.dock[i];
      if (item.arriving) continue;
      const matchSlot = findMatchingOrderSlot(item.color, item.isWild);
      if (matchSlot !== -1) {
        movedAny = true;
        const slotEl = document.querySelector(`.dock-slot[data-index="${i}"]`);
        const startPos = getDomCenterInCanvas(slotEl);
        state.dock.splice(i, 1);

        const colorObj = item.isWild ? { hex: '#ffe169', light: '#ffffff' } : theme.colors[item.color];
        window.PS.Audio.pluck(Math.max(0, item.color), 2);
        dispatchGemToTarget(startPos.x, startPos.y, item.color, item.isWild, colorObj);
      }
    }

    if (movedAny) {
      if (state.dock.length < state.maxDockSlots - 1) hideBanner();
      renderHudUI();
    }
    return movedAny;
  }

  function checkGameEndConditions() {
    if (state.status !== 'playing') return;
    if (state.pendingFlights > 0) return;

    // 1. 判定胜利：盘面无剩余 gem/wild 且顶部无未完成订单且暂存槽清空
    const hasActiveOrders = state.activeOrders.some(Boolean) || state.orderQueue.length > 0;
    if (state.clearedGems >= state.totalGems && !hasActiveOrders && state.dock.length === 0) {
      handleVictory();
      return;
    }

    // 2. 判定失败：暂存槽已满，且没有可以自动回流的晶核
    const hasMatchInDock = state.dock.some(item => !item.arriving && findMatchingOrderSlot(item.color, item.isWild) !== -1);
    if (state.dock.length >= state.maxDockSlots && !hasMatchInDock) {
      if (failCheckTimeout) clearTimeout(failCheckTimeout);
      failCheckTimeout = setTimeout(() => {
        if (state.status !== 'playing' || state.pendingFlights > 0) return;
        const stillFull = state.dock.length >= state.maxDockSlots &&
          !state.dock.some(item => findMatchingOrderSlot(item.color, item.isWild) !== -1);
        if (stillFull) handleFail();
      }, 420);
    }
  }

  function handleVictory() {
    state.status = 'won';
    // 盘面上残留的折光棱镜化作星光庆祝消散
    const layout = state.lastLayout;
    for (let r = 0; r < state.rings; r++) {
      for (let s = 0; s < state.sectors; s++) {
        if (state.grid[r][s]) {
          if (layout) {
            const pos = window.PS.Renderer.getSlotPos(layout, r, s, state.sectors, state.ringAngles[r] || 0);
            window.PS.VFX.spawnBurst(pos.x, pos.y, '#8ef0ff', 14, 1.1);
          }
          state.grid[r][s] = null;
        }
      }
    }
    state.activeRays = [];

    save.streak += 1;
    const baseReward = 60 + state.levelNum * 15;
    save.coins += baseReward;
    if (state.levelNum + 1 > save.maxLevel) {
      save.maxLevel = state.levelNum + 1;
    }
    save.level = state.levelNum + 1;
    persistSave();

    window.PS.Audio.victory();
    window.PS.VFX.spawnConfetti(canvasW, canvasH);
    renderHudUI();

    setTimeout(() => {
      showWinModal(baseReward);
    }, 650);
  }

  function handleFail() {
    state.status = 'failed';
    window.PS.Audio.fail();
    const remainPct = Math.max(5, Math.round(((state.totalGems - state.clearedGems + state.dock.length * 0.5) / Math.max(1, state.totalGems)) * 100));
    showFailModal(remainPct);
  }

  // ================== IAA 激励道具技能实现 ==================

  // 1. 解锁第 5 暂存槽
  function actionUnlockFifthSlot() {
    if (state.fifthSlotUnlocked || state.status !== 'playing') return;
    window.PS.Audio.click();
    window.PS.IAA.showRewardedVideo('unlock_slot', getTheme(), () => {
      state.fifthSlotUnlocked = true;
      state.maxDockSlots = 5;
      hideBanner();
      renderHudUI();
      window.PS.VFX.spawnFloatingText(canvasW * 0.5, canvasH * 0.85, '+1 SLOT UNLOCKED!', '#ffe47a', 1.1);
    });
  }

  // 2. 星光吸纳 (Magnet)：直接从暂存槽+盘面凑满当前最急需订单匣
  function actionMagnet() {
    if (state.status !== 'playing') return;
    const targetIdx = state.activeOrders[0] ? 0 : state.activeOrders[1] ? 1 : -1;
    if (targetIdx === -1) return;

    window.PS.Audio.click();
    window.PS.IAA.showRewardedVideo('magnet', getTheme(), () => {
      const ord = state.activeOrders[targetIdx];
      if (!ord) return;
      const need = 3 - (ord.filled + ord.incoming);
      if (need <= 0) return;

      const theme = getTheme();
      const layout = state.lastLayout || window.PS.Renderer.getLayout(canvasW, canvasH, state.rings);
      let gathered = 0;

      // 先从暂存槽抽
      for (let i = state.dock.length - 1; i >= 0 && gathered < need; i--) {
        const it = state.dock[i];
        if (!it.arriving && (it.isWild || it.color === ord.color)) {
          const slotEl = document.querySelector(`.dock-slot[data-index="${i}"]`);
          const sp = getDomCenterInCanvas(slotEl);
          state.dock.splice(i, 1);
          dispatchGemToTarget(sp.x, sp.y, ord.color, it.isWild, theme.colors[ord.color]);
          gathered++;
        }
      }

      // 不足的直接无视层级与冰封从盘面吸出！
      for (let r = 0; r < state.rings && gathered < need; r++) {
        for (let s = 0; s < state.sectors && gathered < need; s++) {
          const cell = state.grid[r][s];
          if (cell && (cell.type === 'gem' || cell.type === 'wild') && (cell.type === 'wild' || cell.color === ord.color)) {
            const pos = window.PS.Renderer.getSlotPos(layout, r, s, state.sectors, state.ringAngles[r] || 0);
            if (cell.frozen) window.PS.VFX.spawnIceShatter(pos.x, pos.y);
            state.grid[r][s] = null;
            state.clearedGems++;
            const delay = gathered * 85;
            setTimeout(() => {
              window.PS.Audio.pluck(ord.color, 3);
              dispatchGemToTarget(pos.x, pos.y, ord.color, cell.type === 'wild', theme.colors[ord.color]);
            }, delay);
            gathered++;
          }
        }
      }

      window.PS.VFX.triggerShake(6, 0.2);
      ensureNotIceLocked();
      computeActiveRays();
      renderHudUI();
    });
  }

  // 3. 乾坤重排 (Shuffle)：洗牌盘面并智能保证构造一组匹配当前订单的贯通光束！
  function actionShuffle() {
    if (state.status !== 'playing') return;
    window.PS.Audio.click();
    window.PS.IAA.showRewardedVideo('shuffle', getTheme(), () => {
      const gemCells = [];
      const gemPositions = [];
      for (let r = 0; r < state.rings; r++) {
        for (let s = 0; s < state.sectors; s++) {
          const c = state.grid[r][s];
          if (c && (c.type === 'gem' || c.type === 'wild')) {
            c.frozen = false; // 净化顺带破冰，体验超值！
            gemCells.push(c);
            gemPositions.push({ r, s });
          }
        }
      }

      // 随机打乱
      for (let i = gemCells.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [gemCells[i], gemCells[j]] = [gemCells[j], gemCells[i]];
      }

      // 优先挑选当前顶部活跃订单颜色，尽量把 2~3 颗放在同一条扇区形成立即可触发的贯通射线！
      const priorityColor = state.activeOrders[0] ? state.activeOrders[0].color : -1;
      if (priorityColor >= 0) {
        const sameSectorSlots = [];
        for (let s = 0; s < state.sectors; s++) {
          const col = [];
          for (let r = state.rings - 1; r >= 0; r--) {
            const c = state.grid[r][s];
            if (c && (c.type === 'gem' || c.type === 'wild')) col.push({ r, s });
          }
          if (col.length >= 2) {
            sameSectorSlots.push(col);
            break;
          }
        }
        if (sameSectorSlots.length > 0) {
          const targetCol = sameSectorSlots[0];
          const matchingIndices = [];
          gemCells.forEach((g, idx) => {
            if (g.color === priorityColor || g.type === 'wild') matchingIndices.push(idx);
          });
          // 把匹配颜色交换到 targetCol 对应的位置索引中
          targetCol.forEach((pos, k) => {
            if (k < matchingIndices.length) {
              const pIdx = gemPositions.findIndex(gp => gp.r === pos.r && gp.s === pos.s);
              const mIdx = matchingIndices[k];
              if (pIdx >= 0 && mIdx >= 0) {
                [gemCells[pIdx], gemCells[mIdx]] = [gemCells[mIdx], gemCells[pIdx]];
              }
            }
          });
        }
      }

      gemPositions.forEach((pos, i) => {
        state.grid[pos.r][pos.s] = gemCells[i];
      });

      computeActiveRays();
      window.PS.Audio.beam(3, true);
      window.PS.VFX.spawnShockwave(canvasW * 0.5, canvasH * 0.5, getTheme().palette.accentStrong, 150, 0.5);
      window.PS.VFX.triggerShake(6, 0.22);
      renderHudUI();
    });
  }

  // 4. 灵光指引 (Hint)：免费/低门槛策略提示，搜寻“当前最佳点击”或“旋转某环 1~2 步可得最长贯通”
  function actionHint() {
    if (state.status !== 'playing') return;
    window.PS.Audio.click();
    const activeColors = new Set(state.activeOrders.filter(Boolean).map(o => o.color));

    // 先看当前盘面有没有现成的 >=2 连共振且匹配订单
    let bestRay = null;
    let bestScore = -1;
    state.activeRays.forEach(ray => {
      const matchBonus = ray.color === -1 || activeColors.has(ray.color) ? 10 : 0;
      const sc = ray.gems.length * 6 + matchBonus + (ray.hasRefract ? 4 : 0);
      if (sc > bestScore) {
        bestScore = sc;
        bestRay = ray;
      }
    });

    if (bestRay && bestRay.gems.length >= 2) {
      const g = bestRay.gems[0];
      state.hint = { type: 'tap', r: g.r, s: g.s };
      showBanner(t('tutTap'));
      return;
    }

    // 尝试模拟旋转每一个环 +1 / -1 / +2 / -2，找能否立刻凑出 >=2 连共振
    const backup = state.grid.map(row => [...row]);
    let bestSpin = null;
    let bestSpinScore = bestScore;

    for (let r = 0; r < state.rings; r++) {
      for (const step of [-1, 1, -2, 2]) {
        rotateRingData(r, step);
        state.activeRays.forEach(ray => {
          const matchBonus = ray.color === -1 || activeColors.has(ray.color) ? 10 : 0;
          const sc = ray.gems.length * 6 + matchBonus + (ray.hasRefract ? 5 : 0);
          if (sc > bestSpinScore) {
            bestSpinScore = sc;
            bestSpin = { type: 'spin', ring: r, dir: step > 0 ? 1 : -1 };
          }
        });
        state.grid = backup.map(row => [...row]);
      }
    }
    computeActiveRays();

    if (bestSpin) {
      state.hint = bestSpin;
      showBanner(t('tutSpin'));
    } else if (bestRay) {
      const g = bestRay.gems[0];
      state.hint = { type: 'tap', r: g.r, s: g.s };
      showBanner(t('tutTap'));
    }
  }

  // 5. 失败续命复活 (Revive)：清除暂存槽 2 颗并直接转化进活跃订单 / 放回盘面空位
  function actionRevive() {
    window.PS.Audio.click();
    window.PS.IAA.showRewardedVideo('revive', getTheme(), () => {
      hideAllModals();
      state.status = 'playing';

      // 从暂存槽移除最多 2 颗晶核并放回盘面空槽（若无空槽则自动扩展第 5 槽并清除 2 颗为匹配订单）
      let removed = 0;
      const toReturn = [];
      while (state.dock.length > 0 && removed < 2) {
        toReturn.push(state.dock.pop());
        removed++;
      }

      toReturn.forEach(item => {
        let placed = false;
        for (let r = state.rings - 1; r >= 0 && !placed; r--) {
          for (let s = 0; s < state.sectors && !placed; s++) {
            if (!state.grid[r][s]) {
              state.grid[r][s] = item.isWild
                ? { type: 'wild', color: -1, frozen: false }
                : { type: 'gem', color: item.color, frozen: false };
              state.clearedGems = Math.max(0, state.clearedGems - 1);
              placed = true;
            }
          }
        }
        if (!placed) {
          // 盘面极满时，直接扩 5 槽并保留复活优势
          state.fifthSlotUnlocked = true;
          state.maxDockSlots = 5;
        }
      });

      computeActiveRays();
      hideBanner();
      renderHudUI();
      window.PS.VFX.spawnShockwave(canvasW * 0.5, canvasH * 0.5, '#52f29c', 135, 0.45);
    });
  }

  // ================== 手势拖拽旋转与点击交互 ==================
  function pointerPos(e) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  function hitTestRing(x, y) {
    const layout = state.lastLayout || window.PS.Renderer.getLayout(canvasW, canvasH, state.rings);
    const dx = x - layout.cx;
    const dy = y - layout.cy;
    const dist = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);

    if (dist < layout.hubRadius || dist > layout.maxRadius + 14) {
      return { ring: -1, sector: -1, angle };
    }

    const r = Math.min(state.rings - 1, Math.max(0, Math.floor((dist - layout.hubRadius) / layout.ringWidth)));
    const step = (Math.PI * 2) / state.sectors;
    const relAng = angle - (-Math.PI / 2) - (state.ringAngles[r] || 0);
    const normAng = ((relAng % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const sector = Math.round(normAng / step) % state.sectors;
    return { ring: r, sector, angle };
  }

  function onPointerDown(e) {
    if (state.status !== 'playing') return;
    e.preventDefault();
    const pt = pointerPos(e);
    const hit = hitTestRing(pt.x, pt.y);
    if (hit.ring === -1) return;

    state.dragRing = hit.ring;
    state.dragStartAngle = hit.angle;
    state.dragLastAngle = hit.angle;
    state.dragMovedRad = 0;
    state.dragStartTime = performance.now();
    state.dragTargetCell = { r: hit.ring, s: hit.sector };
  }

  function normalizeAngleDelta(d) {
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  function onPointerMove(e) {
    if (state.dragRing === -1 || state.status !== 'playing') return;
    e.preventDefault();
    const pt = pointerPos(e);
    const layout = state.lastLayout || window.PS.Renderer.getLayout(canvasW, canvasH, state.rings);
    const curAng = Math.atan2(pt.y - layout.cy, pt.x - layout.cx);
    const delta = normalizeAngleDelta(curAng - state.dragLastAngle);
    state.dragLastAngle = curAng;
    state.dragMovedRad += Math.abs(delta);

    const r = state.dragRing;
    state.ringAngles[r] += delta;

    // 每转过半个扇区以上立即棘轮步进 + 实时重算折光共振预览！
    const step = (Math.PI * 2) / state.sectors;
    while (state.ringAngles[r] >= step * 0.5) {
      state.ringAngles[r] -= step;
      rotateRingData(r, 1);
      window.PS.Audio.tick(r);
      checkTutorialAfterSpin();
    }
    while (state.ringAngles[r] <= -step * 0.5) {
      state.ringAngles[r] += step;
      rotateRingData(r, -1);
      window.PS.Audio.tick(r);
      checkTutorialAfterSpin();
    }
  }

  function checkTutorialAfterSpin() {
    if (state.tutorialMode === 'spin_align') {
      const bigRay = state.activeRays.find(ray => ray.gems.length >= 2);
      if (bigRay) {
        const g = bigRay.gems[0];
        state.hint = { type: 'tap', r: g.r, s: g.s };
        showBanner(t('tutTap'));
      }
    }
  }

  function onPointerUp() {
    if (state.dragRing === -1) return;
    const r = state.dragRing;
    const moved = state.dragMovedRad;
    const target = state.dragTargetCell;
    state.dragRing = -1;
    state.dragTargetCell = null;

    // 移动角度小于 6 度判定为“点击采集”
    if (moved < 0.11 && target) {
      handleCellTap(target.r, target.s);
    } else {
      window.PS.Audio.snap();
    }
  }

  // 桌面端鼠标滚轮直接轻旋鼠标所在的同心环！
  function onWheel(e) {
    if (state.status !== 'playing') return;
    e.preventDefault();
    const pt = pointerPos(e);
    const hit = hitTestRing(pt.x, pt.y);
    if (hit.ring === -1) return;
    const dir = e.deltaY > 0 ? 1 : -1;
    const step = (Math.PI * 2) / state.sectors;
    rotateRingData(hit.ring, dir);
    state.ringAngles[hit.ring] -= dir * step * 0.65; // 带回弹动画
    window.PS.Audio.tick(hit.ring);
    checkTutorialAfterSpin();
  }

  function handleCellTap(r, s) {
    const cell = state.grid[r][s];
    if (!cell) return;

    // 查找包含该晶核（或折光棱镜）的活跃射线
    const ray = state.activeRays.find(ry =>
      ry.gems.some(g => g.r === r && g.s === s) ||
      ry.prisms.some(p => p.r === r && p.s === s)
    );

    if (ray) {
      triggerRayHarvest(ray);
    } else {
      // 被外层异色遮挡或冰封：给一个清晰轻微震动与视觉提示
      window.PS.Audio.dockWarning();
      window.PS.VFX.triggerShake(2.5, 0.12);
      if (state.lastLayout) {
        const pos = window.PS.Renderer.getSlotPos(state.lastLayout, r, s, state.sectors, state.ringAngles[r] || 0);
        window.PS.VFX.spawnShockwave(pos.x, pos.y, '#ff7373', 28, 0.25);
      }
    }
  }

  // ================== DOM UI 同步与三市场主题切换 ==================
  function pulseElement(el) {
    if (!el) return;
    el.classList.remove('pop-bump');
    void el.offsetWidth;
    el.classList.add('pop-bump');
  }

  function showBanner(msg, isDanger = false) {
    const el = document.getElementById('guide-banner');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('danger', isDanger);
    el.classList.add('show');
  }

  function hideBanner() {
    const el = document.getElementById('guide-banner');
    if (el) el.classList.remove('show');
  }

  function applyTheme(themeId) {
    save.themeId = themeId;
    persistSave();
    const theme = getTheme();
    window.PS.Audio.setTheme(themeId);

    const root = document.documentElement;
    root.style.setProperty('--accent', theme.palette.accent);
    root.style.setProperty('--accent-strong', theme.palette.accentStrong);
    root.style.setProperty('--accent-glow', theme.palette.accentGlow);
    root.style.setProperty('--panel-bg', theme.palette.panelBg);
    root.style.setProperty('--panel-border', theme.palette.panelBorder);
    root.style.setProperty('--text-primary', theme.palette.textPrimary);
    root.style.setProperty('--text-muted', theme.palette.textMuted);
    root.style.setProperty('--font-main', theme.fontFamily);

    const frame = document.getElementById('app-frame');
    frame.style.backgroundImage = `linear-gradient(180deg, ${theme.palette.vignette}, rgba(5,8,18,0.42), ${theme.palette.vignette}), url('${theme.bgImage}')`;

    // 更新市场切换按钮高亮
    document.querySelectorAll('.market-pill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.market === themeId);
    });

    document.getElementById('brand-title').textContent = theme.title;
    document.getElementById('brand-sub').textContent = theme.subtitle;

    // 刷新文案与界面
    if (state.tutorialMode === 'spin_align' && state.hint) {
      showBanner(state.hint.type === 'tap' ? t('tutTap') : t('tutSpin'));
    } else if (state.tutorialMode === 'prism') {
      showBanner(t('tutPrism'));
    } else if (state.tutorialMode === 'freeze') {
      showBanner(t('tutFreeze'));
    }

    renderHudUI();
  }

  function renderHudUI() {
    const theme = getTheme();

    // 顶部关卡、金币、连胜
    document.getElementById('hud-level').textContent = t('level', { n: state.levelNum });
    document.getElementById('hud-coins').textContent = save.coins;
    const streakEl = document.getElementById('hud-streak');
    if (save.streak >= 2) {
      streakEl.textContent = t('streakBadge', { n: save.streak });
      streakEl.style.display = 'inline-flex';
    } else {
      streakEl.style.display = 'none';
    }

    document.getElementById('btn-collection-label').textContent = t('collectionBtn');
    document.getElementById('btn-iaa-label').textContent = t('iaaBtn');
    document.getElementById('orders-label').textContent = t('ordersTitle');
    document.getElementById('dock-label').textContent = t('dockTitle');

    // 音效图标
    const muteBtn = document.getElementById('btn-mute');
    muteBtn.textContent = save.muted ? '🔇' : '🔊';

    // 顶部 2 个活跃订单匣 + 1 个下轮预告
    for (let i = 0; i < 2; i++) {
      const el = document.querySelector(`.order-tray[data-slot="${i}"]`);
      const ord = state.activeOrders[i];
      if (!ord) {
        el.innerHTML = `<div class="tray-empty">✨</div>`;
        el.style.borderColor = 'rgba(255,255,255,0.12)';
        el.style.boxShadow = 'none';
        continue;
      }
      const c = theme.colors[ord.color];
      el.style.borderColor = c.hex;
      el.style.boxShadow = `0 0 18px ${c.glow}`;

      let dotsHtml = '';
      for (let d = 0; d < 3; d++) {
        const filled = d < ord.filled;
        dotsHtml += `<span class="tray-orb ${filled ? 'filled' : ''}" style="--orb-hex:${c.hex};--orb-light:${c.light};--orb-dark:${c.dark};"></span>`;
      }
      el.innerHTML = `
        <div class="tray-header">
          <span class="tray-swatch" style="background:${c.hex};box-shadow:0 0 8px ${c.hex};"></span>
          <span class="tray-name">${c.name}</span>
          <span class="tray-count">${ord.filled}/3</span>
        </div>
        <div class="tray-orbs">${dotsHtml}</div>
      `;
    }

    // 下轮预告
    const nextEl = document.getElementById('order-next-preview');
    if (state.orderQueue.length > 0) {
      const nc = theme.colors[state.orderQueue[0]];
      nextEl.innerHTML = `
        <span class="next-tag">${t('nextOrder')}</span>
        <span class="next-orb" style="background:radial-gradient(circle at 30% 30%, ${nc.light}, ${nc.hex}, ${nc.dark});"></span>
        <span class="next-rem">+${state.orderQueue.length}</span>
      `;
    } else {
      nextEl.innerHTML = `<span class="next-tag">${t('nextOrder')}</span><span class="next-rem">—</span>`;
    }

    // 底部 4+1 暂存槽
    const dockContainer = document.getElementById('dock-slots');
    let dockHtml = '';
    for (let i = 0; i < 5; i++) {
      if (i === 4 && !state.fifthSlotUnlocked) {
        const urgent = state.dock.length >= 3;
        dockHtml += `
          <button class="dock-slot locked ${urgent ? 'pulse-urgent' : ''}" data-index="4" id="btn-unlock-slot" title="${t('unlockSlot')}">
            <span class="lock-icon">🔓</span>
            <span class="lock-ad-pill">▶ ${t('adTag')}</span>
          </button>
        `;
      } else {
        const item = state.dock[i];
        if (item && !item.arriving) {
          const c = item.isWild
            ? { hex: '#ffd84d', light: '#ffffff', dark: '#a36800' }
            : theme.colors[item.color];
          dockHtml += `
            <div class="dock-slot filled" data-index="${i}">
              <span class="dock-gem ${item.isWild ? 'wild' : ''}" style="background:radial-gradient(circle at 32% 30%, #fff, ${c.light} 28%, ${c.hex} 72%, ${c.dark});box-shadow:0 0 12px ${c.hex};"></span>
            </div>
          `;
        } else {
          dockHtml += `<div class="dock-slot" data-index="${i}"></div>`;
        }
      }
    }
    dockContainer.innerHTML = dockHtml;
    const unlockBtn = document.getElementById('btn-unlock-slot');
    if (unlockBtn) unlockBtn.onclick = actionUnlockFifthSlot;

    // 底部三大道具按钮文案
    document.getElementById('tool-magnet-name').textContent = t('toolMagnet');
    document.getElementById('tool-shuffle-name').textContent = t('toolShuffle');
    document.getElementById('tool-hint-name').textContent = t('toolHint');
    document.querySelectorAll('.tool-ad-badge').forEach(el => {
      el.textContent = `▶ ${t('adTag')}`;
    });
  }

  // ================== 弹窗系统（胜利 / 失败复活 / 收藏图鉴 / IAA 实时商业看板） ==================
  function hideAllModals() {
    document.querySelectorAll('.modal-backdrop').forEach(m => m.classList.remove('show'));
  }

  function showWinModal(baseReward) {
    const modal = document.getElementById('win-modal');
    document.getElementById('win-title').textContent = t('winTitle');
    document.getElementById('win-hook').textContent = t('winHook', { p: state.beatRate });
    document.getElementById('win-coins-label').textContent = t('winCoins');
    document.getElementById('win-coins-val').textContent = `+${baseReward}`;

    const dblBtn = document.getElementById('btn-win-double');
    dblBtn.textContent = `▶ ${t('winDoubleBtn', { c: baseReward })}`;
    dblBtn.disabled = false;
    dblBtn.style.display = 'flex';
    dblBtn.onclick = () => {
      if (state.doubleClaimed) return;
      window.PS.IAA.showRewardedVideo('double_reward', getTheme(), () => {
        state.doubleClaimed = true;
        save.coins += baseReward;
        persistSave();
        document.getElementById('win-coins-val').textContent = `+${baseReward * 2} (2X!)`;
        dblBtn.style.display = 'none';
        renderHudUI();
      });
    };

    const nextBtn = document.getElementById('btn-win-next');
    nextBtn.textContent = t('winNextBtn');
    nextBtn.onclick = () => {
      window.PS.Audio.click();
      modal.classList.remove('show');
      window.PS.IAA.maybeShowInterstitial(state.levelNum, getTheme(), () => {
        startLevel(state.levelNum + 1);
      });
    };

    modal.classList.add('show');
  }

  function showFailModal(remainPct) {
    const modal = document.getElementById('fail-modal');
    document.getElementById('fail-title').textContent = t('failTitle');
    document.getElementById('fail-progress').textContent = t('failProgress', { p: remainPct });

    const revBtn = document.getElementById('btn-fail-revive');
    revBtn.textContent = `▶ ${t('failReviveBtn')}`;
    revBtn.onclick = actionRevive;

    const retryBtn = document.getElementById('btn-fail-retry');
    retryBtn.textContent = t('failRetryBtn');
    retryBtn.onclick = () => {
      window.PS.Audio.click();
      save.streak = 0;
      persistSave();
      startLevel(state.levelNum);
    };

    modal.classList.add('show');
  }

  function showCollectionModal() {
    window.PS.Audio.click();
    const theme = getTheme();
    document.getElementById('col-title').textContent = t('collectionTitle');
    document.getElementById('col-sub').textContent = t('collectionSub');
    const grid = document.getElementById('col-grid');
    grid.innerHTML = theme.relics.map(rel => {
      const owned = save.maxLevel > rel.unlockLevel;
      return `
        <div class="relic-card ${owned ? 'owned' : 'locked'}">
          <div class="relic-icon">${owned ? rel.icon : '🔒'}</div>
          <div class="relic-name">${rel.name}</div>
          <div class="relic-desc">${owned ? rel.desc : t('lockedAt', { n: rel.unlockLevel })}</div>
          <span class="relic-badge">${owned ? t('unlocked') : `Lv.${rel.unlockLevel}`}</span>
        </div>
      `;
    }).join('');
    document.getElementById('collection-modal').classList.add('show');
  }

  function showIaaModal() {
    window.PS.Audio.click();
    const theme = getTheme();
    const st = window.PS.IAA.getEstimatedStats(theme);
    const totalAds = st.rvViews + st.ivViews;
    const body = document.getElementById('iaa-body');

    body.innerHTML = `
      <div class="iaa-market-banner">
        <span>当前观测市场：<strong>${theme.flag} ${theme.shortLabel}</strong></span>
        <span>RV eCPM: <strong>${st.cur}${st.rvEcpm}</strong> · IV eCPM: <strong>${st.cur}${st.ivEcpm}</strong></span>
      </div>
      <div class="iaa-kpi-grid">
        <div class="iaa-kpi">
          <div class="kpi-val">${st.rvViews}</div>
          <div class="kpi-label">激励视频 (RV)</div>
        </div>
        <div class="iaa-kpi">
          <div class="kpi-val">${st.ivViews}</div>
          <div class="kpi-label">智能插屏 (IV)</div>
        </div>
        <div class="iaa-kpi">
          <div class="kpi-val">${totalAds}</div>
          <div class="kpi-label">本会话 IPU</div>
        </div>
        <div class="iaa-kpi highlight">
          <div class="kpi-val">${st.cur}${st.sessionRev.toFixed(3)}</div>
          <div class="kpi-label">单用户本轮贡献</div>
        </div>
      </div>
      <div class="iaa-placement-list">
        <div class="iaa-sec-title">各激励广告位实时触发分布</div>
        <div class="iaa-row"><span>🔓 解锁第 5 暂存槽</span><strong>${st.placements.unlock_slot} 次</strong></div>
        <div class="iaa-row"><span>🧲 星光吸纳 (直满订单)</span><strong>${st.placements.magnet} 次</strong></div>
        <div class="iaa-row"><span>✨ 乾坤重排 (洗牌送贯通)</span><strong>${st.placements.shuffle} 次</strong></div>
        <div class="iaa-row"><span>❤️ 失败续命复活</span><strong>${st.placements.revive} 次</strong></div>
        <div class="iaa-row"><span>💰 胜利双倍赏金</span><strong>${st.placements.double_reward} 次</strong></div>
      </div>
      <div class="iaa-projection">
        按当前市场基准测算，10 万 DAU 规模日均 IAA 流水预估约
        <strong>${st.cur}${Math.round(st.projected100kDau).toLocaleString()} / 天</strong>
      </div>
    `;
    document.getElementById('iaa-modal').classList.add('show');
  }

  // ================== 主渲染循环与响应式画布 ==================
  function resizeCanvas() {
    const stage = document.getElementById('board-stage');
    const rect = stage.getBoundingClientRect();
    canvasW = Math.max(280, Math.floor(rect.width));
    canvasH = Math.max(280, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = canvasW * dpr;
    canvas.height = canvasH * dpr;
    canvas.style.width = `${canvasW}px`;
    canvas.style.height = `${canvasH}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function loop(ts) {
    if (!lastFrameTs) lastFrameTs = ts;
    const dt = Math.min(0.05, (ts - lastFrameTs) / 1000);
    lastFrameTs = ts;
    animTime += dt;

    // 弹簧阻尼归位未拖动的圆环角度
    for (let r = 0; r < state.rings; r++) {
      if (r !== state.dragRing && Math.abs(state.ringAngles[r]) > 0.0005) {
        state.ringAngles[r] *= Math.pow(0.0008, dt);
        if (Math.abs(state.ringAngles[r]) < 0.001) state.ringAngles[r] = 0;
      }
    }

    window.PS.VFX.update(dt);
    state.lastLayout = window.PS.Renderer.render(ctx, canvasW, canvasH, state, getTheme(), animTime);
    requestAnimationFrame(loop);
  }

  // ================== 初始化绑定 ==================
  function init() {
    window.PS.Audio.setMuted(save.muted);
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    // 画布触控与鼠标事件
    canvas.addEventListener('mousedown', onPointerDown);
    window.addEventListener('mousemove', onPointerMove);
    window.addEventListener('mouseup', onPointerUp);
    canvas.addEventListener('touchstart', onPointerDown, { passive: false });
    window.addEventListener('touchmove', onPointerMove, { passive: false });
    window.addEventListener('touchend', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    // 三市场热切换
    document.querySelectorAll('.market-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        window.PS.Audio.click();
        applyTheme(btn.dataset.market);
      });
    });

    // 快捷关卡微调 & 顶栏按钮
    document.getElementById('btn-prev-lv').onclick = () => {
      window.PS.Audio.click();
      startLevel(Math.max(1, state.levelNum - 1));
    };
    document.getElementById('btn-next-lv').onclick = () => {
      window.PS.Audio.click();
      startLevel(state.levelNum + 1);
    };
    document.getElementById('btn-restart').onclick = () => {
      window.PS.Audio.click();
      startLevel(state.levelNum);
    };
    document.getElementById('btn-mute').onclick = () => {
      save.muted = !save.muted;
      window.PS.Audio.setMuted(save.muted);
      persistSave();
      renderHudUI();
      if (!save.muted) window.PS.Audio.click();
    };

    document.getElementById('btn-collection').onclick = showCollectionModal;
    document.getElementById('btn-iaa').onclick = showIaaModal;

    document.getElementById('btn-tool-magnet').onclick = actionMagnet;
    document.getElementById('btn-tool-shuffle').onclick = actionShuffle;
    document.getElementById('btn-tool-hint').onclick = actionHint;

    document.querySelectorAll('.modal-close-btn').forEach(btn => {
      btn.onclick = () => {
        window.PS.Audio.click();
        hideAllModals();
      };
    });

    document.getElementById('btn-iaa-reset').onclick = () => {
      window.PS.IAA.resetMetrics();
      showIaaModal();
    };

    const urlParams = new URLSearchParams(window.location.search);
    const paramMarket = urlParams.get('market');
    const paramLevel = parseInt(urlParams.get('level'), 10);
    if (paramMarket && window.PS.THEMES[paramMarket]) {
      save.themeId = paramMarket;
    }
    const initialLevel = Number.isFinite(paramLevel) && paramLevel >= 1 ? paramLevel : save.level;

    applyTheme(save.themeId);
    startLevel(initialLevel);
    requestAnimationFrame(loop);
  }

  return { init, startLevel, applyTheme };
})();

window.addEventListener('DOMContentLoaded', () => {
  window.PS.Game.init();
});
