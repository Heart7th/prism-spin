/**
 * 抽抽叠塔 3D (STACK CRUSH 3D) - 原创「抽层重力塌落 × 立体连爆 × 托盘三消」主控引擎
 */
window.SC = window.SC || {};

window.SC.Game = (() => {
  const SAVE_KEY = 'stack_crush_3d_save_v1';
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
          coins: typeof p.coins === 'number' ? p.coins : 150,
          streak: p.streak || 0,
          muted: !!p.muted
        };
      }
    } catch (_) {}
    return { themeId: 'cn', level: 1, maxLevel: 1, coins: 150, streak: 0, muted: false };
  }

  function persistSave() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (_) {}
  }

  const state = {
    levelNum: 1,
    W: 3, D: 3, H: 4,
    grid: [],                // [y][z][x] -> cell | null
    tray: [],                // 底部托盘: { color }
    maxTray: 4,
    fifthUnlocked: false,
    freeSmashLeft: 1,
    smashMode: false,
    busy: false,             // 连锁塌落爆破动画进行中锁输入
    status: 'playing',       // 'playing' | 'won' | 'failed'
    beatRate: '90.0',
    doubleClaimed: false,
    isDragging: false,
    dragMoved: 0,
    lastX: 0,
    lastY: 0,
    downClientX: 0,
    downClientY: 0
  };

  let lastTs = 0;

  function getTheme() {
    return window.SC.THEMES[save.themeId] || window.SC.THEMES.cn;
  }

  function t(key, vars = {}) {
    let s = (getTheme().i18n && getTheme().i18n[key]) || key;
    Object.keys(vars).forEach(k => { s = s.replace(`{${k}}`, vars[k]); });
    return s;
  }

  function countTowerBlocks() {
    let n = 0;
    if (!state.grid || state.grid.length === 0) return 0;
    for (let y = 0; y < state.H; y++) {
      if (!state.grid[y]) continue;
      for (let z = 0; z < state.D; z++) {
        if (!state.grid[y][z]) continue;
        for (let x = 0; x < state.W; x++)
          if (state.grid[y][z][x]) n++;
      }
    }
    return n;
  }

  // 判定某块 3D 积木是否“朝外可抽”（四侧或顶面至少有一面无遮挡，且未冰封）
  function getPullDirection(x, y, z) {
    const cell = state.grid[y][z][x];
    if (!cell || cell.frozen) return null;
    // 检查四个水平方向是否有任意一侧直接敞开到外部（或为空）
    const checks = [
      { dx: 0, dz: 1, ok: z === state.D - 1 || !state.grid[y][z + 1][x] },
      { dx: 0, dz: -1, ok: z === 0 || !state.grid[y][z - 1][x] },
      { dx: 1, dz: 0, ok: x === state.W - 1 || !state.grid[y][z][x + 1] },
      { dx: -1, dz: 0, ok: x === 0 || !state.grid[y][z][x - 1] }
    ];
    for (const c of checks) {
      if (c.ok) return { dx: c.dx, dz: c.dz };
    }
    // 顶面无压块也可直接向上拔出
    if (y === state.H - 1 || !state.grid[y + 1][z][x]) {
      return { dx: 0, dz: 0 };
    }
    return null;
  }

  // ================== 关卡加载 ==================
  function startLevel(levelNum) {
    const data = window.SC.TowerGen.generateTower(levelNum);
    state.levelNum = data.levelNum;
    state.W = data.W;
    state.D = data.D;
    state.H = data.H;
    state.grid = data.grid;
    state.tray = [];
    state.maxTray = 4;
    state.fifthUnlocked = false;
    state.freeSmashLeft = 1;
    state.smashMode = false;
    state.busy = false;
    state.status = 'playing';
    state.beatRate = data.beatRate;
    state.doubleClaimed = false;

    window.SC.Scene3D.buildTower(data, getTheme());
    hideAllModals();
    showToast(levelNum === 1 ? t('tut1') : levelNum === 2 ? t('tut2') : t('rotateTip'));
    renderHudUI();
  }

  // ================== 核心创新循环：抽块 → 重力塌落 → 3D 立体连通连爆！ ==================
  function handleBlockClick(x, y, z) {
    if (state.status !== 'playing' || state.busy) return;
    const cell = state.grid[y][z][x];
    if (!cell) return;

    // 🔨 若处于强力碎锤模式：无视冰封、无视遮挡、直接砸碎不占托盘格！
    if (state.smashMode) {
      state.smashMode = false;
      state.busy = true;
      state.grid[y][z][x] = null;
      window.SC.Audio.smash();
      window.SC.Scene3D.explodeBlocks([cell.id], getTheme());
      window.SC.Scene3D.triggerCameraShake(0.32);
      shatterAdjacentIce([[x, y, z]]);
      renderHudUI();
      setTimeout(() => runGravityAndCascade(1), 160);
      return;
    }

    // 点击核心炸弹块：直接原地引爆 3x3x3！
    if (cell.kind === 'bomb' && !cell.frozen) {
      state.busy = true;
      triggerBombBlast([[x, y, z]], 1);
      return;
    }

    const dir = getPullDirection(x, y, z);
    if (!dir) {
      window.SC.Scene3D.triggerCameraShake(0.12);
      window.SC.Audio.click();
      return;
    }

    // 抽出该块进入底部托盘！
    state.busy = true;
    state.grid[y][z][x] = null;
    window.SC.Audio.pull();
    window.SC.Scene3D.animatePullOut(cell.id, dir.dx, dir.dz);
    shatterAdjacentIce([[x, y, z]]);

    // 放入底部托盘（同色自动相邻归类，极易看清三消！）
    insertIntoTray(cell.color);
    renderHudUI();

    // 延迟 120ms 启动上方积木重力塌落 + 立体连爆检测！
    setTimeout(() => runGravityAndCascade(1), 120);
  }

  function insertIntoTray(color) {
    // 插入到相同颜色最后面，视觉极度清爽
    let insertAt = state.tray.length;
    for (let i = state.tray.length - 1; i >= 0; i--) {
      if (state.tray[i].color === color) {
        insertAt = i + 1;
        break;
      }
    }
    state.tray.splice(insertAt, 0, { color });

    // 检查是否凑齐 3 块同色三消！
    const counts = {};
    state.tray.forEach(it => counts[it.color] = (counts[it.color] || 0) + 1);
    for (const [colStr, cnt] of Object.entries(counts)) {
      if (cnt >= 3) {
        const col = parseInt(colStr, 10);
        setTimeout(() => {
          let removed = 0;
          state.tray = state.tray.filter(it => {
            if (it.color === col && removed < 3) { removed++; return false; }
            return true;
          });
          save.coins += 25;
          persistSave();
          window.SC.Audio.trayMatch();
          spawnFloatingBadge(t('trayMatch'), getTheme().colors[col].hex);
          renderHudUI();
        }, 210);
      }
    }
  }

  // 震碎紧邻坐标的冰晶块
  function shatterAdjacentIce(coords) {
    const dirs = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    let brokeAny = false;
    coords.forEach(([cx, cy, cz]) => {
      dirs.forEach(([dx, dy, dz]) => {
        const nx = cx + dx, ny = cy + dy, nz = cz + dz;
        if (nx < 0 || nx >= state.W || ny < 0 || ny >= state.H || nz < 0 || nz >= state.D) return;
        const nb = state.grid[ny][nz][nx];
        if (nb && nb.frozen) {
          nb.frozen = false;
          window.SC.Scene3D.shatterIce(nb.id);
          brokeAny = true;
        }
      });
    });
    if (brokeAny) {
      window.SC.Audio.iceBreak();
      spawnFloatingBadge(t('iceBreak'), '#0ea5e9');
    }
  }

  // 执行一轮 3D 重力塌落，并递归扫描全塔 >=3 同色立体连通连爆！
  function runGravityAndCascade(chainDepth) {
    // 1. 每一根垂直柱子 (x, z) 内所有积木向下自由坠落填补空洞
    const moved = [];
    for (let z = 0; z < state.D; z++) {
      for (let x = 0; x < state.W; x++) {
        let writeY = 0;
        for (let y = 0; y < state.H; y++) {
          const cell = state.grid[y][z][x];
          if (cell) {
            if (y !== writeY) {
              state.grid[writeY][z][x] = cell;
              state.grid[y][z][x] = null;
              moved.push({ id: cell.id, x, y: writeY, z });
            }
            writeY++;
          }
        }
      }
    }

    if (moved.length > 0) {
      window.SC.Scene3D.syncFallTargets(moved);
    }

    const fallWait = moved.length > 0 ? 250 : 60;

    setTimeout(() => {
      // 2. 扫描全塔所有 3D 六向连通的同色块（>= 3 块即触发立体核爆！）
      const clusters = find3DClusters();
      if (clusters.length === 0) {
        finishTurn();
        return;
      }

      const allPopCoords = [];
      const allPopIds = [];
      clusters.forEach(cl => {
        cl.forEach(pt => {
          allPopCoords.push(pt);
          allPopIds.push(state.grid[pt[1]][pt[2]][pt[0]].id);
        });
      });

      // 先 140ms 炫目发光鼓胀蓄力，仪式感与期待感拉满！
      window.SC.Scene3D.markClusterGlowing(allPopIds);

      setTimeout(() => {
        // 检测是否有紧邻的炸弹核心块会被连带引爆！
        const triggeredBombs = findAdjacentBombs(allPopCoords);
        const firstColor = state.grid[allPopCoords[0][1]][allPopCoords[0][2]][allPopCoords[0][0]].color;

        allPopCoords.forEach(([px, py, pz]) => {
          state.grid[py][pz][px] = null;
        });

        window.SC.Audio.chainPop(chainDepth, allPopIds.length);
        window.SC.Scene3D.explodeBlocks(allPopIds, getTheme());
        window.SC.Scene3D.triggerCameraShake(Math.min(0.45, 0.16 + chainDepth * 0.08));
        shatterAdjacentIce(allPopCoords);

        save.coins += allPopIds.length * 4 * chainDepth;
        persistSave();

        const label = chainDepth >= 2
          ? t('megaCollapse', { n: chainDepth })
          : t('chainText', { n: allPopIds.length });
        spawnFloatingBadge(label, getTheme().colors[firstColor].hex);
        renderHudUI();

        if (triggeredBombs.length > 0) {
          setTimeout(() => triggerBombBlast(triggeredBombs, chainDepth + 1), 170);
        } else {
          setTimeout(() => runGravityAndCascade(chainDepth + 1), 220);
        }
      }, 150);
    }, fallWait);
  }

  function find3DClusters() {
    const visited = new Set();
    const dirs = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    const clusters = [];

    for (let y = 0; y < state.H; y++) {
      for (let z = 0; z < state.D; z++) {
        for (let x = 0; x < state.W; x++) {
          const cell = state.grid[y][z][x];
          const key = `${x},${y},${z}`;
          if (!cell || cell.kind !== 'normal' || visited.has(key)) continue;

          const col = cell.color;
          const comp = [[x, y, z]];
          const q = [[x, y, z]];
          visited.add(key);

          while (q.length > 0) {
            const [cx, cy, cz] = q.shift();
            for (const [dx, dy, dz] of dirs) {
              const nx = cx + dx, ny = cy + dy, nz = cz + dz;
              if (nx < 0 || nx >= state.W || ny < 0 || ny >= state.H || nz < 0 || nz >= state.D) continue;
              const nk = `${nx},${ny},${nz}`;
              if (visited.has(nk)) continue;
              const nc = state.grid[ny][nz][nx];
              if (nc && nc.kind === 'normal' && nc.color === col) {
                visited.add(nk);
                comp.push([nx, ny, nz]);
                q.push([nx, ny, nz]);
              }
            }
          }

          if (comp.length >= 3) clusters.push(comp);
        }
      }
    }
    return clusters;
  }

  function findAdjacentBombs(coords) {
    const dirs = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    const found = new Map();
    coords.forEach(([cx, cy, cz]) => {
      dirs.forEach(([dx, dy, dz]) => {
        const nx = cx + dx, ny = cy + dy, nz = cz + dz;
        if (nx < 0 || nx >= state.W || ny < 0 || ny >= state.H || nz < 0 || nz >= state.D) return;
        const c = state.grid[ny][nz][nx];
        if (c && c.kind === 'bomb') found.set(`${nx},${ny},${nz}`, [nx, ny, nz]);
      });
    });
    return Array.from(found.values());
  }

  function triggerBombBlast(bombCoords, chainDepth) {
    const blastIds = [];
    const blastCoords = [];
    const seen = new Set();

    bombCoords.forEach(([bx, by, bz]) => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = bx + dx, ny = by + dy, nz = bz + dz;
            if (nx < 0 || nx >= state.W || ny < 0 || ny >= state.H || nz < 0 || nz >= state.D) continue;
            const k = `${nx},${ny},${nz}`;
            if (seen.has(k)) continue;
            const c = state.grid[ny][nz][nx];
            if (c) {
              seen.add(k);
              blastIds.push(c.id);
              blastCoords.push([nx, ny, nz]);
              state.grid[ny][nz][nx] = null;
            }
          }
        }
      }
    });

    if (blastIds.length > 0) {
      window.SC.Audio.smash();
      window.SC.Scene3D.explodeBlocks(blastIds, getTheme());
      window.SC.Scene3D.triggerCameraShake(0.45);
      shatterAdjacentIce(blastCoords);
      spawnFloatingBadge(t('bombBoom'), '#ff5722');
      renderHudUI();
    }

    setTimeout(() => runGravityAndCascade(chainDepth), 260);
  }

  function finishTurn() {
    // 保护：如果塔上只剩下冰封块，自动全部融解保证 100% 公平可玩
    let anyUnfrozen = false;
    const frozenList = [];
    for (let y = 0; y < state.H; y++)
      for (let z = 0; z < state.D; z++)
        for (let x = 0; x < state.W; x++) {
          const c = state.grid[y][z][x];
          if (!c) continue;
          if (!c.frozen) anyUnfrozen = true;
          else frozenList.push(c);
        }
    if (!anyUnfrozen && frozenList.length > 0) {
      frozenList.forEach(c => { c.frozen = false; window.SC.Scene3D.shatterIce(c.id); });
      window.SC.Audio.iceBreak();
    }

    state.busy = false;
    renderHudUI();

    const rem = countTowerBlocks();
    if (rem === 0) {
      handleVictory();
      return;
    }

    // 延迟 240ms 等待托盘三消完成再判定是否满槽失败
    setTimeout(() => {
      if (state.status !== 'playing' || state.busy) return;
      if (state.tray.length >= state.maxTray) {
        handleFail(countTowerBlocks());
      } else if (state.tray.length === state.maxTray - 1 && !state.fifthUnlocked) {
        showToast(t('dangerWarn'), true);
      }
    }, 250);
  }

  function handleVictory() {
    state.status = 'won';
    state.tray = [];
    save.streak += 1;
    const reward = 80 + state.levelNum * 25;
    save.coins += reward;
    if (state.levelNum + 1 > save.maxLevel) save.maxLevel = state.levelNum + 1;
    save.level = state.levelNum + 1;
    persistSave();

    window.SC.Audio.victory();
    renderHudUI();
    setTimeout(() => showWinModal(reward), 520);
  }

  function handleFail(remainCount) {
    state.status = 'failed';
    window.SC.Audio.fail();
    showFailModal(remainCount);
  }

  // ================== 高转化 IAA 激励道具 ==================
  function actionSmash() {
    if (state.status !== 'playing' || state.busy) return;
    window.SC.Audio.click();
    if (state.smashMode) {
      state.smashMode = false;
      showToast(t('rotateTip'));
      renderHudUI();
      return;
    }
    if (state.freeSmashLeft > 0) {
      state.freeSmashLeft -= 1;
      state.smashMode = true;
      showToast(t('smashTip'), true);
      renderHudUI();
    } else {
      window.SC.IAA.showRewardedVideo('smash', getTheme(), () => {
        state.smashMode = true;
        showToast(t('smashTip'), true);
        renderHudUI();
      });
    }
  }

  function actionClearTray() {
    if (state.status !== 'playing' || state.busy || state.tray.length === 0) return;
    window.SC.Audio.click();
    window.SC.IAA.showRewardedVideo('clear', getTheme(), () => {
      state.tray.splice(0, Math.min(3, state.tray.length));
      window.SC.Audio.trayMatch();
      showToast(t('rotateTip'));
      renderHudUI();
    });
  }

  function actionColorBlast() {
    if (state.status !== 'playing' || state.busy) return;
    window.SC.Audio.click();
    window.SC.IAA.showRewardedVideo('bomb', getTheme(), () => {
      // 找出塔中数量最多的一种颜色，一键全炸引发史诗大塌方！
      const counts = {};
      for (let y = 0; y < state.H; y++)
        for (let z = 0; z < state.D; z++)
          for (let x = 0; x < state.W; x++) {
            const c = state.grid[y][z][x];
            if (c && c.kind === 'normal') counts[c.color] = (counts[c.color] || 0) + 1;
          }
      let bestColor = -1, bestCnt = 0;
      for (const [col, cnt] of Object.entries(counts)) {
        if (cnt > bestCnt) { bestCnt = cnt; bestColor = parseInt(col, 10); }
      }
      if (bestColor === -1) return;

      state.busy = true;
      const ids = [];
      const coords = [];
      for (let y = 0; y < state.H; y++)
        for (let z = 0; z < state.D; z++)
          for (let x = 0; x < state.W; x++) {
            const c = state.grid[y][z][x];
            if (c && c.kind === 'normal' && c.color === bestColor) {
              ids.push(c.id);
              coords.push([x, y, z]);
              state.grid[y][z][x] = null;
            }
          }
      window.SC.Audio.smash();
      window.SC.Scene3D.explodeBlocks(ids, getTheme());
      window.SC.Scene3D.triggerCameraShake(0.45);
      shatterAdjacentIce(coords);
      spawnFloatingBadge(t('megaCollapse', { n: ids.length }), getTheme().colors[bestColor].hex);
      renderHudUI();
      setTimeout(() => runGravityAndCascade(2), 240);
    });
  }

  function actionUnlockSlot() {
    if (state.fifthUnlocked || state.status !== 'playing') return;
    window.SC.Audio.click();
    window.SC.IAA.showRewardedVideo('unlock_slot', getTheme(), () => {
      state.fifthUnlocked = true;
      state.maxTray = 5;
      showToast(t('rotateTip'));
      renderHudUI();
    });
  }

  function actionRevive() {
    window.SC.Audio.click();
    window.SC.IAA.showRewardedVideo('revive', getTheme(), () => {
      hideAllModals();
      state.status = 'playing';
      state.tray.splice(0, Math.min(3, state.tray.length));
      state.freeSmashLeft += 1;
      renderHudUI();
    });
  }

  // ================== DOM UI、360° 拖拽与 Raycaster 点击 ==================
  function spawnFloatingBadge(text, colorHex) {
    const layer = document.getElementById('fx-overlay');
    const el = document.createElement('div');
    el.className = 'float-badge';
    el.textContent = text;
    el.style.color = colorHex || '#e54545';
    layer.appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }

  function showToast(msg, urgent = false) {
    const el = document.getElementById('hint-pill');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('urgent', urgent);
  }

  function applyTheme(themeId) {
    save.themeId = themeId;
    persistSave();
    const theme = getTheme();
    window.SC.Audio.setTheme(themeId);
    window.SC.Scene3D.applyTheme(theme);

    const root = document.documentElement;
    root.style.setProperty('--accent', theme.accent);
    root.style.setProperty('--accent-soft', theme.accentSoft);
    root.style.setProperty('--text-main', theme.textMain);
    root.style.setProperty('--text-muted', theme.textMuted);

    document.getElementById('app-frame').style.background = theme.bgCss;
    document.querySelectorAll('.market-pill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.market === themeId);
    });
    document.getElementById('brand-title').textContent = theme.title;
    renderHudUI();
  }

  function renderHudUI() {
    const theme = getTheme();
    document.getElementById('hud-level').textContent = t('level', { n: state.levelNum });
    document.getElementById('hud-remain').textContent = t('remain', { n: countTowerBlocks() });
    document.getElementById('hud-coins').textContent = save.coins;
    document.getElementById('btn-iaa-label').textContent = t('iaaBtn');
    document.getElementById('btn-mute').textContent = save.muted ? '🔇' : '🔊';

    const streakEl = document.getElementById('hud-streak');
    if (save.streak >= 2) {
      streakEl.textContent = t('streakBadge', { n: save.streak });
      streakEl.style.display = 'inline-flex';
    } else {
      streakEl.style.display = 'none';
    }

    // 渲染底部 4+1 精致 3D 方块磁吸托盘
    const trayEl = document.getElementById('tray-slots');
    let html = '';
    for (let i = 0; i < 5; i++) {
      if (i === 4 && !state.fifthUnlocked) {
        const urgent = state.tray.length >= 3;
        html += `
          <button class="tray-slot locked ${urgent ? 'pulse-urgent' : ''}" id="btn-unlock-slot">
            <span class="lock-plus">+1</span>
            <span class="lock-ad">▶ ${t('adTag')}</span>
          </button>
        `;
      } else {
        const it = state.tray[i];
        if (it) {
          const c = theme.colors[it.color];
          html += `
            <div class="tray-slot filled">
              <div class="mini-3d-cube" style="--cube-c:${c.hex};"></div>
            </div>
          `;
        } else {
          html += `<div class="tray-slot empty"></div>`;
        }
      }
    }
    trayEl.innerHTML = html;
    const uBtn = document.getElementById('btn-unlock-slot');
    if (uBtn) uBtn.onclick = actionUnlockSlot;

    // 道具栏
    document.getElementById('tool-smash-name').textContent = t('toolSmash');
    document.getElementById('tool-clear-name').textContent = t('toolClear');
    document.getElementById('tool-bomb-name').textContent = t('toolBomb');

    const smashBtn = document.getElementById('btn-tool-smash');
    smashBtn.classList.toggle('armed', state.smashMode);
    const sb = document.getElementById('badge-smash');
    if (state.freeSmashLeft > 0) {
      sb.textContent = `${t('freeTag')} x${state.freeSmashLeft}`;
      sb.className = 'tool-free-badge';
    } else {
      sb.textContent = `▶ ${t('adTag')}`;
      sb.className = 'tool-ad-badge';
    }
    document.getElementById('badge-clear').textContent = `▶ ${t('adTag')}`;
    document.getElementById('badge-bomb').textContent = `▶ ${t('adTag')}`;
  }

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
      window.SC.IAA.showRewardedVideo('double_reward', getTheme(), () => {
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
      window.SC.Audio.click();
      modal.classList.remove('show');
      window.SC.IAA.maybeShowInterstitial(state.levelNum, getTheme(), () => {
        startLevel(state.levelNum + 1);
      });
    };
    modal.classList.add('show');
  }

  function showFailModal(remain) {
    const modal = document.getElementById('fail-modal');
    document.getElementById('fail-title').textContent = t('failTitle');
    document.getElementById('fail-progress').textContent = t('failProgress', { n: remain });
    document.getElementById('btn-fail-revive').textContent = `▶ ${t('failReviveBtn')}`;
    document.getElementById('btn-fail-revive').onclick = actionRevive;
    document.getElementById('btn-fail-retry').textContent = t('failRetryBtn');
    document.getElementById('btn-fail-retry').onclick = () => {
      window.SC.Audio.click();
      save.streak = 0;
      persistSave();
      startLevel(state.levelNum);
    };
    modal.classList.add('show');
  }

  function showIaaModal() {
    window.SC.Audio.click();
    const theme = getTheme();
    const st = window.SC.IAA.getStats(theme);
    const ipu = st.rvViews + st.ivViews;
    document.getElementById('iaa-body').innerHTML = `
      <div class="iaa-market-banner">
        <span>当前观测市场：<strong>${theme.flag} ${theme.shortLabel}</strong></span>
        <span>RV eCPM: <strong>${st.cur}${st.rvEcpm}</strong> · IV eCPM: <strong>${st.cur}${st.ivEcpm}</strong></span>
      </div>
      <div class="iaa-kpi-grid">
        <div class="iaa-kpi"><div class="kpi-val">${st.rvViews}</div><div class="kpi-label">激励视频 (RV)</div></div>
        <div class="iaa-kpi"><div class="kpi-val">${st.ivViews}</div><div class="kpi-label">智能插屏 (IV)</div></div>
        <div class="iaa-kpi"><div class="kpi-val">${ipu}</div><div class="kpi-label">本会话 IPU</div></div>
        <div class="iaa-kpi highlight"><div class="kpi-val">${st.cur}${st.sessionRev.toFixed(3)}</div><div class="kpi-label">单用户贡献</div></div>
      </div>
      <div class="iaa-placement-list">
        <div class="iaa-row"><span>🔓 解锁第 5 托盘格</span><strong>${st.placements.unlock_slot} 次</strong></div>
        <div class="iaa-row"><span>🔨 强力碎锤破局</span><strong>${st.placements.smash} 次</strong></div>
        <div class="iaa-row"><span>✨ 清空托盘 3 格</span><strong>${st.placements.clear} 次</strong></div>
        <div class="iaa-row"><span>💥 同色全塔大爆破</span><strong>${st.placements.bomb} 次</strong></div>
        <div class="iaa-row"><span>❤️ 满槽复活 / 💰 双倍</span><strong>${st.placements.revive + st.placements.double_reward} 次</strong></div>
      </div>
      <div class="iaa-projection">
        按当前市场基准测算，10 万 DAU 日均 IAA 流水预估约
        <strong>${st.cur}${Math.round(st.projected100kDau).toLocaleString()} / 天</strong>
      </div>
    `;
    document.getElementById('iaa-modal').classList.add('show');
  }

  function bindStageInput(canvasEl) {
    const getXY = (e) => e.touches
      ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
      : { x: e.clientX, y: e.clientY };

    canvasEl.addEventListener('mousedown', (e) => {
      const p = getXY(e);
      state.isDragging = true;
      state.dragMoved = 0;
      state.lastX = p.x; state.lastY = p.y;
      state.downClientX = p.x; state.downClientY = p.y;
    });

    window.addEventListener('mousemove', (e) => {
      const p = getXY(e);
      if (state.isDragging) {
        const dx = p.x - state.lastX;
        const dy = p.y - state.lastY;
        state.dragMoved += Math.hypot(dx, dy);
        state.lastX = p.x; state.lastY = p.y;
        window.SC.Scene3D.addRotation(dx, dy);
      } else if (state.status === 'playing' && !state.busy) {
        const hit = window.SC.Scene3D.pickBlockAtClientPos(p.x, p.y);
        if (hit && (state.smashMode || getPullDirection(hit.x, hit.y, hit.z))) {
          window.SC.Scene3D.setHoverId(hit.id);
          canvasEl.style.cursor = 'pointer';
        } else {
          window.SC.Scene3D.setHoverId(-1);
          canvasEl.style.cursor = 'grab';
        }
      }
    });

    window.addEventListener('mouseup', () => {
      if (!state.isDragging) return;
      state.isDragging = false;
      if (state.dragMoved <= 7) {
        const hit = window.SC.Scene3D.pickBlockAtClientPos(state.downClientX, state.downClientY);
        if (hit) handleBlockClick(hit.x, hit.y, hit.z);
      }
    });

    canvasEl.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const p = getXY(e);
      state.isDragging = true;
      state.dragMoved = 0;
      state.lastX = p.x; state.lastY = p.y;
      state.downClientX = p.x; state.downClientY = p.y;
    }, { passive: false });

    canvasEl.addEventListener('touchmove', (e) => {
      if (!state.isDragging) return;
      e.preventDefault();
      const p = getXY(e);
      const dx = p.x - state.lastX;
      const dy = p.y - state.lastY;
      state.dragMoved += Math.hypot(dx, dy);
      state.lastX = p.x; state.lastY = p.y;
      window.SC.Scene3D.addRotation(dx, dy);
    }, { passive: false });

    canvasEl.addEventListener('touchend', () => {
      if (!state.isDragging) return;
      state.isDragging = false;
      if (state.dragMoved <= 10) {
        const hit = window.SC.Scene3D.pickBlockAtClientPos(state.downClientX, state.downClientY);
        if (hit) handleBlockClick(hit.x, hit.y, hit.z);
      }
    });
  }

  function loop(ts) {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.04, (ts - lastTs) / 1000);
    lastTs = ts;
    window.SC.Scene3D.updateAndRender(dt);
    requestAnimationFrame(loop);
  }

  function init() {
    window.SC.Audio.setMuted(save.muted);
    const stage = document.getElementById('stage-3d');
    const canvasEl = window.SC.Scene3D.init(stage);
    bindStageInput(canvasEl);

    document.querySelectorAll('.market-pill').forEach(btn => {
      btn.onclick = () => { window.SC.Audio.click(); applyTheme(btn.dataset.market); };
    });

    document.getElementById('btn-prev-lv').onclick = () => { window.SC.Audio.click(); startLevel(Math.max(1, state.levelNum - 1)); };
    document.getElementById('btn-next-lv').onclick = () => { window.SC.Audio.click(); startLevel(state.levelNum + 1); };
    document.getElementById('btn-restart').onclick = () => { window.SC.Audio.click(); startLevel(state.levelNum); };
    document.getElementById('btn-mute').onclick = () => {
      save.muted = !save.muted;
      window.SC.Audio.setMuted(save.muted);
      persistSave();
      renderHudUI();
      if (!save.muted) window.SC.Audio.click();
    };

    document.getElementById('btn-iaa').onclick = showIaaModal;
    document.getElementById('btn-tool-smash').onclick = actionSmash;
    document.getElementById('btn-tool-clear').onclick = actionClearTray;
    document.getElementById('btn-tool-bomb').onclick = actionColorBlast;

    document.querySelectorAll('.modal-close-btn').forEach(btn => {
      btn.onclick = () => { window.SC.Audio.click(); hideAllModals(); };
    });
    document.getElementById('btn-iaa-reset').onclick = () => {
      window.SC.IAA.reset();
      showIaaModal();
    };

    const params = new URLSearchParams(window.location.search);
    const pm = params.get('market');
    const pl = parseInt(params.get('level'), 10);
    if (pm && window.SC.THEMES[pm]) save.themeId = pm;
    const initLv = Number.isFinite(pl) && pl >= 1 ? pl : save.level;

    startLevel(initLv);
    applyTheme(save.themeId);
    requestAnimationFrame(loop);
  }

  return { init, startLevel, applyTheme };
})();

window.addEventListener('DOMContentLoaded', () => {
  window.SC.Game.init();
});
