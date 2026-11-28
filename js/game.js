/**
 * 啵啵弹珠铺 Bounce Peel - 物理弹射剥离核心主控引擎
 * 核心乐趣：直觉瞄准借墙反弹 -> 首撞锁频 -> 同款连弹 Hitstop 爆收 x2/x3 一发秒箱 -> 异款撞飞翻滚 -> 狂风摇箱 & 彩虹穿甲炮
 */
window.PS = window.PS || {};

window.PS.Game = (() => {
  const SAVE_KEY = 'bounce_peel_save_v2';
  const canvas = document.getElementById('game-canvas');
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
    toys: [],               // { id, type, x, y, vx, vy, r, angle, vrot, sx, sy }
    bumpers: [],            // Q弹星光弹力柱 { x, y, r, hitAnim }
    orderQueue: [],
    activeOrders: [null, null], // { uid, type, filled, incoming }
    dock: [],               // { type, arriving }
    maxDockSlots: 4,
    fifthSlotUnlocked: false,
    freeShakeLeft: 1,       // 每关送 1 次免费狂风摇箱让玩家先上瘾！
    totalToys: 0,
    clearedToys: 0,
    ball: null,             // 飞行中的弹珠
    isAiming: false,
    aimAngle: -Math.PI / 2,
    aimTrace: null,
    fever: 0,               // 0..100 满格变身🔥彩虹穿甲炮
    megaReady: false,
    cannonRecoil: 0,
    boxShakeTime: 0,
    boxShakeX: 0,
    boxShakeY: 0,
    pendingFlights: 0,
    status: 'playing',
    beatRate: '90.0',
    doubleClaimed: false,
    lastLayout: null,
    nextOrderUid: 1,
    nextToyId: 1,
    mascotMood: 'idle',     // 'idle' | 'combo' | 'oneshot' | 'danger'
    mascotTimer: 0
  };

  let animTime = 0;
  let lastTs = 0;
  let canvasW = 390;
  let canvasH = 440;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let failTimeout = null;

  function getTheme() {
    return window.PS.THEMES[save.themeId] || window.PS.THEMES.cn;
  }

  function t(key, vars = {}) {
    let s = (getTheme().i18n && getTheme().i18n[key]) || key;
    Object.keys(vars).forEach(k => { s = s.replace(`{${k}}`, vars[k]); });
    return s;
  }

  function setMascotMood(mood, duration = 2.0) {
    state.mascotMood = mood;
    state.mascotTimer = duration;
    updateMascotUI();
  }

  function updateMascotUI() {
    const bubble = document.getElementById('mascot-bubble');
    const avatar = document.getElementById('mascot-avatar');
    if (!bubble || !avatar) return;

    let msgKey = 'mascotIdle';
    avatar.classList.remove('mood-combo', 'mood-danger');
    if (state.mascotMood === 'oneshot') {
      msgKey = 'mascotOneShot';
      avatar.classList.add('mood-combo');
    } else if (state.mascotMood === 'combo') {
      msgKey = 'mascotCombo';
      avatar.classList.add('mood-combo');
    } else if (state.mascotMood === 'danger' || (state.dock.length >= state.maxDockSlots - 1 && state.status === 'playing')) {
      msgKey = 'mascotDanger';
      avatar.classList.add('mood-danger');
    }
    bubble.textContent = t(msgKey);
  }

  // ================== 关卡初始化与物理堆叠排布 ==================
  function startLevel(levelNum) {
    if (failTimeout) { clearTimeout(failTimeout); failTimeout = null; }
    window.PS.VFX.clear();

    const data = window.PS.Levels.getLevel(levelNum);
    const layout = window.PS.Renderer.getLayout(canvasW, canvasH);
    state.lastLayout = layout;

    state.levelNum = data.id;
    state.orderQueue = [...data.orders];
    state.activeOrders = [null, null];
    state.dock = [];
    state.maxDockSlots = 4;
    state.fifthSlotUnlocked = false;
    state.freeShakeLeft = 1;
    state.totalToys = data.toyTypes.length;
    state.clearedToys = 0;
    state.ball = null;
    state.isAiming = false;
    state.aimAngle = -Math.PI / 2;
    state.aimTrace = null;
    state.fever = levelNum === 1 ? 35 : 0; // 第1关自带部分能量，让新手很快尝到彩虹穿甲炮的爽感！
    state.megaReady = false;
    state.pendingFlights = 0;
    state.status = 'playing';
    state.beatRate = data.beatRate;
    state.doubleClaimed = false;
    state.mascotMood = 'idle';

    // 将所有 3D 玩具以饱满蜂窝交错方式摆入玻璃箱中上部（物理自然微晃聚拢）
    const toys = [];
    const r = data.toyRadius;
    const cols = Math.max(4, Math.floor((layout.boxW - 24) / (r * 2.04)));
    const startX = layout.boxX + (layout.boxW - (cols - 1) * r * 2.04) * 0.5;

    data.toyTypes.forEach((type, idx) => {
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      const offsetX = (row % 2 === 1) ? r * 0.72 : -r * 0.25;
      const jitterX = (Math.sin(idx * 17.3) * 4);
      const x = Math.max(layout.boxX + r + 6, Math.min(layout.boxRight - r - 6, startX + col * r * 2.02 + offsetX + jitterX));
      const y = layout.boxY + r + 10 + row * (r * 1.88);
      toys.push({
        id: state.nextToyId++,
        type,
        x, y,
        vx: (Math.random() - 0.5) * 35,
        vy: -20 - Math.random() * 20,
        r,
        angle: (Math.random() - 0.5) * 0.22,
        vrot: 0,
        sx: 1,
        sy: 1
      });
    });

    state.toys = toys;
    // 在箱子中下两侧布置 2 个 Q 弹星光弹力柱（撞击加速 + 能量 +1弹跳！）
    const bumperY = layout.boxY + layout.boxH * 0.74;
    state.bumpers = [
      { x: layout.boxX + layout.boxW * 0.22, y: bumperY, r: 17, hitAnim: 0 },
      { x: layout.boxX + layout.boxW * 0.78, y: bumperY, r: 17, hitAnim: 0 }
    ];
    // 预结算 20 步物理，让开局箱内玩具严密 Q 弹不重叠
    for (let i = 0; i < 20; i++) stepToyPhysics(0.016, layout);

    refillActiveOrders();
    hideAllModals();

    if (data.tutorial === 'aim') showBanner(t('tutAim'));
    else if (data.tutorial === 'bank') showBanner(t('tutBank'));
    else hideBanner();

    renderHudUI();
    updateMascotUI();
  }

  function refillActiveOrders() {
    for (let i = 0; i < 2; i++) {
      if (!state.activeOrders[i] && state.orderQueue.length > 0) {
        state.activeOrders[i] = {
          uid: state.nextOrderUid++,
          type: state.orderQueue.shift(),
          filled: 0,
          incoming: 0
        };
      }
    }
  }

  function findMatchingOrderSlot(type) {
    let best = -1;
    let bestProg = -1;
    for (let i = 0; i < 2; i++) {
      const ord = state.activeOrders[i];
      if (!ord || ord.type !== type) continue;
      if (ord.filled + ord.incoming >= 3) continue;
      const prog = ord.filled + ord.incoming;
      if (prog > bestProg) {
        bestProg = prog;
        best = i;
      }
    }
    return best;
  }

  function getDomCenterInCanvas(el) {
    if (!el) return { x: canvasW * 0.5, y: 12 };
    const cRect = canvas.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    return {
      x: eRect.left + eRect.width * 0.5 - cRect.left,
      y: eRect.top + eRect.height * 0.5 - cRect.top
    };
  }

  // ================== 2D 浮力堆叠与弹性碰撞物理引擎 ==================
  function stepToyPhysics(dt, layout) {
    const toys = state.toys;
    const minX = layout.boxX + 4;
    const maxX = layout.boxRight - 4;
    const minY = layout.boxY + 4;
    const maxY = layout.boxBottom - 6;

    // 柔和向上浮力（让所有 3D 玩具聚在玻璃箱上半区，底部自然空出广阔弹射走廊！）
    const buoyancy = -240;

    for (let i = 0; i < toys.length; i++) {
      const a = toys[i];
      a.vy += buoyancy * dt;
      // 柔和水平居中微拉力，避免全部卡在最边角
      const centerPull = (layout.cannonX - a.x) * 0.14;
      a.vx += centerPull * dt;

      // 空气阻尼
      const damp = Math.pow(0.08, dt);
      a.vx *= damp;
      a.vy *= damp;
      a.vrot *= Math.pow(0.06, dt);

      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.angle += a.vrot * dt;
      // 慢慢回正角度让小动物脸部始终清晰可读
      a.angle *= Math.pow(0.28, dt);

      // Q 弹形变弹簧回弹
      a.sx += (1 - a.sx) * Math.min(1, dt * 14);
      a.sy += (1 - a.sy) * Math.min(1, dt * 14);

      // 边界碰撞
      if (a.x - a.r < minX) { a.x = minX + a.r; a.vx = Math.abs(a.vx) * 0.5; }
      if (a.x + a.r > maxX) { a.x = maxX - a.r; a.vx = -Math.abs(a.vx) * 0.5; }
      if (a.y - a.r < minY) { a.y = minY + a.r; a.vy = Math.abs(a.vy) * 0.35; }
      if (a.y + a.r > maxY) { a.y = maxY - a.r; a.vy = -Math.abs(a.vy) * 0.5; }
    }

    // 3 轮圆形刚体碰撞分离，保证绝不穿模重叠且手感紧实 Q 弹
    for (let iter = 0; iter < 3; iter++) {
      for (let i = 0; i < toys.length; i++) {
        const a = toys[i];
        for (let j = i + 1; j < toys.length; j++) {
          const b = toys[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minDist = a.r + b.r + 1.2;
          const d2 = dx * dx + dy * dy;
          if (d2 < minDist * minDist) {
            const dist = Math.sqrt(d2) || 0.001;
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = (minDist - dist) * 0.52;
            a.x -= nx * overlap;
            a.y -= ny * overlap;
            b.x += nx * overlap;
            b.y += ny * overlap;

            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const velAlongNormal = rvx * nx + rvy * ny;
            if (velAlongNormal < 0) {
              const imp = -velAlongNormal * 0.55;
              a.vx -= imp * nx;
              a.vy -= imp * ny;
              b.vx += imp * nx;
              b.vy += imp * ny;
            }
          }
        }
      }
    }
  }

  // ================== 精准射线追踪（2 次墙壁镜面反射瞄准预览） ==================
  function computeAimTrace(angle, layout) {
    const startX = layout.cannonX + Math.cos(angle) * 32;
    const startY = layout.cannonY + Math.sin(angle) * 32;
    const ballR = state.megaReady ? 16 : 12;

    let x = startX;
    let y = startY;
    let dx = Math.cos(angle);
    let dy = Math.sin(angle);
    const pts = [{ x, y }];
    let hitToy = null;
    let bounces = 0;
    const maxBounces = 2;
    const stepLen = 5;

    const minX = layout.boxX + ballR + 3;
    const maxX = layout.boxRight - ballR - 3;
    const minY = layout.boxY + ballR + 3;

    for (let s = 0; s < 170; s++) {
      x += dx * stepLen;
      y += dy * stepLen;

      if (x <= minX) {
        x = minX;
        dx = Math.abs(dx);
        pts.push({ x, y });
        bounces++;
        if (bounces > maxBounces) break;
      } else if (x >= maxX) {
        x = maxX;
        dx = -Math.abs(dx);
        pts.push({ x, y });
        bounces++;
        if (bounces > maxBounces) break;
      }
      if (y <= minY) {
        y = minY;
        dy = Math.abs(dy);
        pts.push({ x, y });
        bounces++;
        if (bounces > maxBounces) break;
      }
      if (y > layout.boxBottom + 24 && dy > 0) break;

      // 检测是否命中某只 3D 玩具（非穿甲炮时在第一只命中停止并锁定高亮！）
      if (!state.megaReady) {
        for (let i = 0; i < state.toys.length; i++) {
          const toy = state.toys[i];
          const dist = Math.hypot(x - toy.x, y - toy.y);
          if (dist <= toy.r + ballR * 0.85) {
            hitToy = toy;
            pts.push({ x, y });
            return { points: pts, hitToy };
          }
        }
      }
    }
    pts.push({ x, y });
    return { points: pts, hitToy };
  }

  // ================== 发射弹珠 & 高爽感连弹收割 ==================
  function fireBall(angle) {
    if (state.ball || state.status !== 'playing') return;
    const layout = state.lastLayout || window.PS.Renderer.getLayout(canvasW, canvasH);
    const isMega = state.megaReady;
    const speed = isMega ? 1050 : 940;

    state.megaReady = false;
    if (isMega) state.fever = 0;
    state.cannonRecoil = 1;
    hideBanner();

    state.ball = {
      x: layout.cannonX + Math.cos(angle) * 32,
      y: layout.cannonY + Math.sin(angle) * 32,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: isMega ? 17 : 13,
      isMega,
      lockedType: -1,
      combo: 0,
      bouncesLeft: isMega ? 2 : 6, // 基础 6 次弹跳，每次同款命中额外 +2！
      lastPopX: 0,
      lastPopY: 0,
      trail: [],
      age: 0
    };

    window.PS.Audio.shoot(isMega);
    window.PS.VFX.spawnPopBurst(state.ball.x, state.ball.y, isMega ? '#ffcf26' : getTheme().palette.accent, isMega ? 22 : 10, 0.7);
    if (isMega) {
      window.PS.VFX.triggerShake(7, 0.22);
      window.PS.VFX.spawnFloatingText(layout.cannonX, layout.cannonY - 46, t('megaText'), '#ff4d94', 1.15);
    }
    renderHudUI();
  }

  function stepBallPhysics(dt, layout) {
    const ball = state.ball;
    if (!ball) return;
    ball.age += dt;

    const subSteps = 6;
    const sdt = dt / subSteps;
    const minX = layout.boxX + ball.r + 3;
    const maxX = layout.boxRight - ball.r - 3;
    const minY = layout.boxY + ball.r + 3;
    const theme = getTheme();

    for (let step = 0; step < subSteps; step++) {
      ball.x += ball.vx * sdt;
      ball.y += ball.vy * sdt;

      // 墙壁弹性反弹
      let wallHit = false;
      if (ball.x <= minX) { ball.x = minX; ball.vx = Math.abs(ball.vx); wallHit = true; }
      else if (ball.x >= maxX) { ball.x = maxX; ball.vx = -Math.abs(ball.vx); wallHit = true; }
      if (ball.y <= minY) { ball.y = minY; ball.vy = Math.abs(ball.vy); wallHit = true; }

      if (wallHit) {
        ball.bouncesLeft--;
        window.PS.Audio.wallBounce();
        window.PS.VFX.spawnRing(ball.x, ball.y, '#ffffff', 32, 0.22);
        if (ball.bouncesLeft < 0) {
          endBallFlight();
          return;
        }
      }

      // 回到箱底消失（允许发出去的前 0.12s 从箱口进入）
      if (ball.age > 0.12 && ball.y > layout.boxBottom + 10 && ball.vy > 0) {
        endBallFlight();
        return;
      }
      if (ball.age > 2.8) {
        endBallFlight();
        return;
      }

      // 检测与糖果星光弹力柱碰撞（加速反弹 + 奖励能量 +1弹跳！）
      for (let b = 0; b < state.bumpers.length; b++) {
        const bp = state.bumpers[b];
        const bdx = ball.x - bp.x;
        const bdy = ball.y - bp.y;
        const bMin = ball.r + bp.r;
        if (bdx * bdx + bdy * bdy <= bMin * bMin) {
          const bd = Math.hypot(bdx, bdy) || 0.001;
          const bnx = bdx / bd;
          const bny = bdy / bd;
          const bdot = ball.vx * bnx + ball.vy * bny;
          if (bdot < 0) {
            ball.vx -= 2 * bdot * bnx;
            ball.vy -= 2 * bdot * bny;
          }
          ball.x = bp.x + bnx * (bMin + 1.5);
          ball.y = bp.y + bny * (bMin + 1.5);
          bp.hitAnim = 1;
          ball.bouncesLeft = Math.min(12, ball.bouncesLeft + 1);
          addFever(8);
          window.PS.Audio.popCombo(4);
          window.PS.VFX.spawnPopBurst(bp.x, bp.y, '#ffe052', 12, 0.85);
          window.PS.VFX.spawnFloatingText(bp.x, bp.y - 22, '+1⚡', '#ff9a3c', 0.92);
        }
      }

      // 检测与所有 3D 玩具碰撞
      const wantedTypes = new Set(state.activeOrders.filter(Boolean).map(o => o.type));

      for (let i = state.toys.length - 1; i >= 0; i--) {
        const toy = state.toys[i];
        const dx = ball.x - toy.x;
        const dy = ball.y - toy.y;
        const hitDist = ball.r + toy.r;
        const d2 = dx * dx + dy * dy;

        if (d2 <= hitDist * hitDist) {
          const dist = Math.sqrt(d2) || 0.001;
          const nx = dx / dist;
          const ny = dy / dist;

          if (ball.isMega) {
            // === 🔥 彩虹穿甲炮：穿透一切阻挡，沿途狂收所有订单目标，把其余玩具轰飞 ===
            if (wantedTypes.has(toy.type) || state.toys.length <= 3) {
              harvestToyFromBox(i, ball);
              applyRadialBlast(toy.x, toy.y, 140, 420);
            } else {
              // 把杂物狠狠掀飞
              toy.vx -= nx * 560;
              toy.vy -= ny * 560;
              toy.vrot += (Math.random() - 0.5) * 16;
              toy.sx = 1.28;
              toy.sy = 0.74;
              window.PS.Audio.toyBump();
              window.PS.VFX.spawnRing(toy.x, toy.y, '#ffcf26', 34, 0.22);
            }
          } else {
            // === 普通弹珠：首撞锁频 + 同款疯狂连弹收割 + 异款弹飞不误收！ ===
            const isFirstLock = ball.lockedType === -1;
            const isSameType = isFirstLock || ball.lockedType === toy.type;

            // 先计算真实法线反弹速度
            const dot = ball.vx * nx + ball.vy * ny;
            if (dot < 0) {
              ball.vx -= 2 * dot * nx;
              ball.vy -= 2 * dot * ny;
            }
            ball.x = toy.x + nx * (hitDist + 1);
            ball.y = toy.y + ny * (hitDist + 1);

            if (isSameType) {
              ball.lockedType = toy.type;
              // 每次同款命中额外奖励 +2 次弹跳，爽到连环停不下来！
              if (!isFirstLock) ball.bouncesLeft = Math.min(12, ball.bouncesLeft + 2);
              harvestToyFromBox(i, ball);
              applyRadialBlast(toy.x, toy.y, 135, 360);

              // 轻微智能磁吸微调（让弹珠有更高概率滑向视野中下一只同款玩具，大幅提升爽感！）
              steerSlightlyTowardNextSame(ball, toy.type);
            } else {
              // 异款碰撞：绝不误收占槽！而是大力把障碍撞飞搅动堆叠！
              ball.bouncesLeft--;
              toy.vx -= nx * 460;
              toy.vy -= ny * 460;
              toy.vrot += (Math.random() - 0.5) * 14;
              toy.sx = 1.28;
              toy.sy = 0.75;
              window.PS.Audio.toyBump();
              window.PS.VFX.spawnPopBurst(toy.x + nx * toy.r, toy.y + ny * toy.r, '#ffffff', 6, 0.5);

              if (ball.bouncesLeft < 0) {
                endBallFlight();
                return;
              }
            }
            break; // 单次 sub-step 最多处理一次刚体反弹
          }
        }
      }
    }

    // 记录拖尾
    ball.trail.push({ x: ball.x, y: ball.y });
    if (ball.trail.length > 12) ball.trail.shift();
  }

  // 轻微隐形手感辅助（Aim Assist）：同款命中反弹后若附近 32° 锥角内有另一只同款，轻轻吸附过去，制造超级爽的多连击！
  function steerSlightlyTowardNextSame(ball, targetType) {
    const speed = Math.hypot(ball.vx, ball.vy) || 940;
    const curAng = Math.atan2(ball.vy, ball.vx);
    let bestToy = null;
    let bestDiff = 0.58; // ~33 度辅助锥角

    state.toys.forEach(toy => {
      if (toy.type !== targetType) return;
      const a = Math.atan2(toy.y - ball.y, toy.x - ball.x);
      let diff = a - curAng;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < bestDiff) {
        bestDiff = Math.abs(diff);
        bestToy = toy;
      }
    });

    if (bestToy) {
      const targetAng = Math.atan2(bestToy.y - ball.y, bestToy.x - ball.x);
      const blend = curAng + (targetAng - curAng) * 0.65;
      ball.vx = Math.cos(blend) * speed;
      ball.vy = Math.sin(blend) * speed;
    }
  }

  function applyRadialBlast(cx, cy, radius, power) {
    state.toys.forEach(toy => {
      const dx = toy.x - cx;
      const dy = toy.y - cy;
      const d = Math.hypot(dx, dy);
      if (d > 1 && d < radius) {
        const f = (1 - d / radius) * power;
        toy.vx += (dx / d) * f;
        toy.vy += (dy / d) * f;
        toy.vrot += (Math.random() - 0.5) * 8;
        toy.sx = 1.18;
        toy.sy = 0.84;
      }
    });
  }

  function harvestToyFromBox(toyIndex, ball) {
    const theme = getTheme();
    const toy = state.toys.splice(toyIndex, 1)[0];
    const item = theme.items[toy.type];
    state.clearedToys++;

    ball.combo += 1;
    const combo = ball.combo;

    // 闪电连击光链
    if (combo >= 2) {
      window.PS.VFX.spawnChainLink(ball.lastPopX, ball.lastPopY, toy.x, toy.y, item.color);
    }
    ball.lastPopX = toy.x;
    ball.lastPopY = toy.y;

    // 多巴胺音效 + 粒子 + 打击顿帧 + 狂热能量
    window.PS.Audio.popCombo(combo);
    window.PS.VFX.spawnPopBurst(toy.x, toy.y, item.color, combo >= 2 ? 24 : 15, combo >= 2 ? 1.2 : 0.95);

    if (combo >= 2) {
      window.PS.VFX.triggerHitstop(combo >= 3 ? 0.055 : 0.038);
      window.PS.VFX.triggerShake(combo >= 3 ? 8 : 5, 0.22);
      const label = combo >= 3 ? t('oneShotText') : t('comboText', { n: combo });
      window.PS.VFX.spawnFloatingText(toy.x, toy.y - 20, label, combo >= 3 ? '#ff3b52' : item.color, combo >= 3 ? 1.25 : 1.08);
      setMascotMood(combo >= 3 ? 'oneshot' : 'combo', 2.2);
      if (combo >= 3) {
        save.coins += 15;
        persistSave();
      }
    }

    // 彩虹穿甲炮能量充能（非穿甲炮时积攒）
    if (!ball.isMega) {
      const gain = combo >= 3 ? 36 : combo === 2 ? 26 : 12;
      addFever(gain);
    }

    // 飞行入顶部订单盒或底部暂存托盘
    dispatchToyToTarget(toy.x, toy.y, toy.type, toy.r);
  }

  function addFever(amount) {
    if (state.megaReady) return;
    state.fever = Math.min(100, state.fever + amount);
    if (state.fever >= 100) {
      state.megaReady = true;
      window.PS.Audio.trayComplete();
      showBanner(t('feverReady'));
    }
  }

  function endBallFlight() {
    if (state.ball) {
      window.PS.VFX.spawnPopBurst(state.ball.x, state.ball.y, '#ffffff', 10, 0.65);
      state.ball = null;
      checkGameEndConditions();
      renderHudUI();
    }
  }

  // ================== 订单盒发货与暂存托盘自动回流 ==================
  function dispatchToyToTarget(sx, sy, type, radius) {
    const theme = getTheme();
    const item = theme.items[type];
    const img = window.PS.Renderer.getSprite(item.sprite);
    const orderSlot = findMatchingOrderSlot(type);
    state.pendingFlights++;

    if (orderSlot !== -1) {
      const ord = state.activeOrders[orderSlot];
      ord.incoming += 1;
      const uid = ord.uid;
      const trayEl = document.querySelector(`.order-tray[data-slot="${orderSlot}"]`);
      const targetPos = getDomCenterInCanvas(trayEl);

      window.PS.VFX.spawnFlyingToy(sx, sy, targetPos.x, targetPos.y, img, item.color, radius, () => {
        state.pendingFlights = Math.max(0, state.pendingFlights - 1);
        const cur = state.activeOrders[orderSlot];
        if (cur && cur.uid === uid) {
          cur.incoming = Math.max(0, cur.incoming - 1);
          cur.filled += 1;
          pulseElement(trayEl);
          if (cur.filled >= 3) {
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
      const dockIdx = state.dock.length;
      const entry = { type, arriving: true };
      state.dock.push(entry);
      renderHudUI();

      const slotEl = document.querySelector(`.dock-slot[data-index="${Math.min(dockIdx, state.maxDockSlots - 1)}"]`);
      const targetPos = getDomCenterInCanvas(slotEl);

      window.PS.VFX.spawnFlyingToy(sx, sy, targetPos.x, targetPos.y, img, item.color, radius, () => {
        state.pendingFlights = Math.max(0, state.pendingFlights - 1);
        entry.arriving = false;
        pulseElement(slotEl);
        renderHudUI();

        if (!flushDockToOrders()) {
          if (state.dock.length >= state.maxDockSlots - 1) {
            window.PS.Audio.dockWarning();
            setMascotMood('danger', 3.0);
            if (!state.fifthSlotUnlocked) showBanner(t('dangerWarn'), true);
          }
          checkGameEndConditions();
        }
      });
    }
  }

  function completeOrderSlot(slotIdx, fxX, fxY) {
    const theme = getTheme();
    const ord = state.activeOrders[slotIdx];
    const item = theme.items[ord.type];

    save.coins += 30;
    persistSave();
    addFever(22);

    window.PS.Audio.trayComplete();
    window.PS.VFX.spawnPopBurst(fxX, Math.max(24, fxY + 12), item.color, 26, 1.3);
    window.PS.VFX.spawnFloatingText(fxX, Math.max(46, fxY + 26), t('trayDone', { c: 30 }), '#ff7b00', 1.05);
    window.PS.VFX.triggerShake(5, 0.18);

    state.activeOrders[slotIdx] = null;
    refillActiveOrders();
    renderHudUI();

    setTimeout(() => {
      flushDockToOrders();
      checkGameEndConditions();
    }, 100);
  }

  function flushDockToOrders() {
    let moved = false;
    for (let i = state.dock.length - 1; i >= 0; i--) {
      const entry = state.dock[i];
      if (entry.arriving) continue;
      const slot = findMatchingOrderSlot(entry.type);
      if (slot !== -1) {
        moved = true;
        const slotEl = document.querySelector(`.dock-slot[data-index="${i}"]`);
        const sp = getDomCenterInCanvas(slotEl);
        state.dock.splice(i, 1);
        window.PS.Audio.popCombo(3);
        dispatchToyToTarget(sp.x, sp.y, entry.type, 20);
      }
    }
    if (moved) {
      if (state.dock.length < state.maxDockSlots - 1) hideBanner();
      renderHudUI();
      updateMascotUI();
    }
    return moved;
  }

  function checkGameEndConditions() {
    if (state.status !== 'playing' || state.pendingFlights > 0 || state.ball) return;

    const hasOrders = state.activeOrders.some(Boolean) || state.orderQueue.length > 0;
    if (state.toys.length === 0 && !hasOrders && state.dock.length === 0) {
      handleVictory();
      return;
    }

    const canFlush = state.dock.some(it => !it.arriving && findMatchingOrderSlot(it.type) !== -1);
    if (state.dock.length >= state.maxDockSlots && !canFlush) {
      if (failTimeout) clearTimeout(failTimeout);
      failTimeout = setTimeout(() => {
        if (state.status !== 'playing' || state.pendingFlights > 0 || state.ball) return;
        const stillFull = state.dock.length >= state.maxDockSlots &&
          !state.dock.some(it => !it.arriving && findMatchingOrderSlot(it.type) !== -1);
        if (stillFull) handleFail();
      }, 360);
    }
  }

  function handleVictory() {
    state.status = 'won';
    save.streak += 1;
    const reward = 80 + state.levelNum * 20;
    save.coins += reward;
    if (state.levelNum + 1 > save.maxLevel) save.maxLevel = state.levelNum + 1;
    save.level = state.levelNum + 1;
    persistSave();

    window.PS.Audio.victory();
    window.PS.VFX.spawnConfetti(canvasW, canvasH);
    setMascotMood('oneshot', 5);
    renderHudUI();

    setTimeout(() => showWinModal(reward), 680);
  }

  function handleFail() {
    state.status = 'failed';
    window.PS.Audio.fail();
    setMascotMood('danger', 5);
    const remainPct = Math.max(6, Math.round(((state.toys.length + state.dock.length * 0.6) / Math.max(1, state.totalToys)) * 100));
    showFailModal(remainPct);
  }

  // ================== 高转化 IAA 爽感道具实现 ==================
  function executeShakeBox() {
    const layout = state.lastLayout || window.PS.Renderer.getLayout(canvasW, canvasH);
    state.boxShakeTime = 0.55;
    window.PS.Audio.shakeBox();
    window.PS.VFX.triggerShake(8, 0.35);

    const wantedSet = new Set(state.activeOrders.filter(Boolean).map(o => o.type));

    // 把整箱 3D 玩具剧烈抛甩翻转，并把急需的订单目标玩具推向前排易打区！
    state.toys.forEach(toy => {
      toy.vx = (Math.random() - 0.5) * 900;
      toy.vy = wantedSet.has(toy.type) ? (420 + Math.random() * 280) : (-380 + Math.random() * 350);
      toy.vrot = (Math.random() - 0.5) * 20;
      toy.sx = 1.26;
      toy.sy = 0.76;
    });

    window.PS.VFX.spawnPopBurst(layout.cannonX, layout.boxY + layout.boxH * 0.45, '#ffcf26', 24, 1.3);
    renderHudUI();
  }

  function actionShakeBox() {
    if (state.status !== 'playing' || state.ball) return;
    window.PS.Audio.click();
    if (state.freeShakeLeft > 0) {
      state.freeShakeLeft -= 1;
      executeShakeBox();
    } else {
      window.PS.IAA.showRewardedVideo('shuffle', getTheme(), executeShakeBox);
    }
  }

  function actionMegaBall() {
    if (state.status !== 'playing' || state.ball) return;
    window.PS.Audio.click();
    window.PS.IAA.showRewardedVideo('magnet', getTheme(), () => {
      state.fever = 100;
      state.megaReady = true;
      showBanner(t('feverReady'));
      window.PS.Audio.trayComplete();
      renderHudUI();
    });
  }

  function actionAutoFill() {
    if (state.status !== 'playing' || state.ball) return;
    const targetIdx = state.activeOrders[0] ? 0 : state.activeOrders[1] ? 1 : -1;
    if (targetIdx === -1) return;
    window.PS.Audio.click();

    window.PS.IAA.showRewardedVideo('magnet', getTheme(), () => {
      const ord = state.activeOrders[targetIdx];
      if (!ord) return;
      const need = 3 - (ord.filled + ord.incoming);
      let gathered = 0;

      // 先从暂存托盘吸走
      for (let i = state.dock.length - 1; i >= 0 && gathered < need; i--) {
        if (!state.dock[i].arriving && state.dock[i].type === ord.type) {
          const el = document.querySelector(`.dock-slot[data-index="${i}"]`);
          const sp = getDomCenterInCanvas(el);
          state.dock.splice(i, 1);
          dispatchToyToTarget(sp.x, sp.y, ord.type, 22);
          gathered++;
        }
      }
      // 再从玻璃箱内旋风吸走
      for (let i = state.toys.length - 1; i >= 0 && gathered < need; i--) {
        if (state.toys[i].type === ord.type) {
          const toy = state.toys.splice(i, 1)[0];
          state.clearedToys++;
          const d = gathered * 80;
          setTimeout(() => {
            window.PS.Audio.popCombo(3);
            window.PS.VFX.spawnPopBurst(toy.x, toy.y, getTheme().items[ord.type].color, 18, 1.1);
            dispatchToyToTarget(toy.x, toy.y, toy.type, toy.r);
          }, d);
          gathered++;
        }
      }
      renderHudUI();
    });
  }

  function actionUnlockSlot() {
    if (state.fifthSlotUnlocked || state.status !== 'playing') return;
    window.PS.Audio.click();
    window.PS.IAA.showRewardedVideo('unlock_slot', getTheme(), () => {
      state.fifthSlotUnlocked = true;
      state.maxDockSlots = 5;
      hideBanner();
      renderHudUI();
      updateMascotUI();
    });
  }

  function actionRevive() {
    window.PS.Audio.click();
    window.PS.IAA.showRewardedVideo('revive', getTheme(), () => {
      hideAllModals();
      state.status = 'playing';
      const layout = state.lastLayout || window.PS.Renderer.getLayout(canvasW, canvasH);
      // 从暂存托盘弹回最多 3 只玩具回玻璃箱顶部 + 赠送一发🔥彩虹穿甲炮！
      let returned = 0;
      while (state.dock.length > 0 && returned < 3) {
        const it = state.dock.pop();
        state.toys.push({
          id: state.nextToyId++,
          type: it.type,
          x: layout.boxX + 45 + Math.random() * (layout.boxW - 90),
          y: layout.boxY + 45 + Math.random() * 40,
          vx: (Math.random() - 0.5) * 180,
          vy: 140,
          r: 25,
          angle: 0,
          vrot: 0,
          sx: 1.2,
          sy: 0.8
        });
        state.clearedToys = Math.max(0, state.clearedToys - 1);
        returned++;
      }
      state.fever = 100;
      state.megaReady = true;
      hideBanner();
      showBanner(t('feverReady'));
      renderHudUI();
      updateMascotUI();
    });
  }

  // ================== 极简直觉指向瞄准手势 ==================
  function pointerPos(e) {
    const rect = canvas.getBoundingClientRect();
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const cy = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: cx - rect.left, y: cy - rect.top };
  }

  function updateAimFromPoint(pt) {
    const layout = state.lastLayout || window.PS.Renderer.getLayout(canvasW, canvasH);
    let ang = Math.atan2(pt.y - layout.cannonY, pt.x - layout.cannonX);
    // 限制瞄准角在上方扇形 (-166° ~ -14°) 避免往脚底打
    const minA = -Math.PI + 0.24;
    const maxA = -0.24;
    if (ang > 0) ang = pt.x < layout.cannonX ? minA : maxA;
    ang = Math.max(minA, Math.min(maxA, ang));
    state.aimAngle = ang;
    state.aimTrace = computeAimTrace(ang, layout);
  }

  function onPointerDown(e) {
    if (state.status !== 'playing' || state.ball) return;
    e.preventDefault();
    state.isAiming = true;
    updateAimFromPoint(pointerPos(e));
  }

  function onPointerMove(e) {
    if (!state.isAiming || state.status !== 'playing' || state.ball) return;
    e.preventDefault();
    updateAimFromPoint(pointerPos(e));
  }

  function onPointerUp() {
    if (!state.isAiming) return;
    state.isAiming = false;
    state.aimTrace = null;
    fireBall(state.aimAngle);
  }

  // ================== DOM UI 同步与三市场切换 ==================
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
    window.PS.Renderer.preloadThemeSprites(theme);

    const root = document.documentElement;
    root.style.setProperty('--accent', theme.palette.accent);
    root.style.setProperty('--accent-strong', theme.palette.accentStrong);
    root.style.setProperty('--accent-soft', theme.palette.accentSoft);
    root.style.setProperty('--text-dark', theme.palette.textDark);
    root.style.setProperty('--text-muted', theme.palette.textMuted);
    root.style.setProperty('--font-main', theme.fontFamily);

    const frame = document.getElementById('app-frame');
    frame.style.backgroundImage = `${theme.bgTint}, url('${theme.bgImage}')`;

    document.querySelectorAll('.market-pill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.market === themeId);
    });

    document.getElementById('brand-title').textContent = theme.title;
    document.getElementById('mascot-img').src = theme.mascotSprite;

    renderHudUI();
    updateMascotUI();
  }

  function renderHudUI() {
    const theme = getTheme();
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
    document.getElementById('btn-mute').textContent = save.muted ? '🔇' : '🔊';

    // 顶部 2 个 3D 精灵订单礼盒 + 剩余箱数
    for (let i = 0; i < 2; i++) {
      const el = document.querySelector(`.order-tray[data-slot="${i}"]`);
      const ord = state.activeOrders[i];
      if (!ord) {
        el.innerHTML = `<div class="tray-empty">✨</div>`;
        el.style.borderColor = 'rgba(255,255,255,0.8)';
        continue;
      }
      const item = theme.items[ord.type];
      el.style.borderColor = item.color;
      let dots = '';
      for (let d = 0; d < 3; d++) {
        const filled = d < ord.filled;
        dots += `<span class="tray-slot-dot ${filled ? 'filled' : ''}" style="--dot-c:${item.color};">${filled ? `<img src="${item.sprite}" alt="" />` : ''}</span>`;
      }
      el.innerHTML = `
        <div class="tray-top">
          <img class="tray-icon" src="${item.sprite}" alt="${item.name}" />
          <span class="tray-name">${item.name}</span>
          <span class="tray-count" style="color:${item.color};">${ord.filled}/3</span>
        </div>
        <div class="tray-dots">${dots}</div>
      `;
    }

    // 右侧剩余订单数
    const nextEl = document.getElementById('order-next-preview');
    if (state.orderQueue.length > 0) {
      const ni = theme.items[state.orderQueue[0]];
      nextEl.innerHTML = `
        <img class="next-sprite" src="${ni.sprite}" alt="" />
        <span class="next-rem">+${state.orderQueue.length}</span>
      `;
    } else {
      nextEl.innerHTML = `<span class="next-rem">FINAL</span>`;
    }

    // 底部 4+1 暂存托盘
    const dockWrap = document.getElementById('dock-slots');
    let dHtml = '';
    for (let i = 0; i < 5; i++) {
      if (i === 4 && !state.fifthSlotUnlocked) {
        const urgent = state.dock.length >= 3;
        dHtml += `
          <button class="dock-slot locked ${urgent ? 'pulse-urgent' : ''}" data-index="4" id="btn-unlock-slot">
            <span class="lock-plus">+1</span>
            <span class="lock-ad-pill">▶ ${t('adTag')}</span>
          </button>
        `;
      } else {
        const entry = state.dock[i];
        if (entry && !entry.arriving) {
          const item = theme.items[entry.type];
          dHtml += `
            <div class="dock-slot filled" data-index="${i}" style="border-color:${item.color};background:${item.bg};">
              <img class="dock-sprite" src="${item.sprite}" alt="" />
            </div>
          `;
        } else {
          dHtml += `<div class="dock-slot" data-index="${i}"></div>`;
        }
      }
    }
    dockWrap.innerHTML = dHtml;
    const unlockBtn = document.getElementById('btn-unlock-slot');
    if (unlockBtn) unlockBtn.onclick = actionUnlockSlot;

    // 底部三大道具栏（狂风摇箱首赠免费！）
    document.getElementById('tool-shake-name').textContent = t('toolShake');
    document.getElementById('tool-mega-name').textContent = t('toolMega');
    document.getElementById('tool-magnet-name').textContent = t('toolMagnet');

    const shakeBadge = document.getElementById('badge-shake');
    if (state.freeShakeLeft > 0) {
      shakeBadge.textContent = `${t('freeTag')} x${state.freeShakeLeft}`;
      shakeBadge.className = 'tool-free-badge';
    } else {
      shakeBadge.textContent = `▶ ${t('adTag')}`;
      shakeBadge.className = 'tool-ad-badge';
    }
    document.getElementById('badge-mega').textContent = `▶ ${t('adTag')}`;
    document.getElementById('badge-magnet').textContent = `▶ ${t('adTag')}`;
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
      window.PS.IAA.showRewardedVideo('double_reward', getTheme(), () => {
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
    document.getElementById('col-grid').innerHTML = theme.relics.map(rel => {
      const owned = save.maxLevel > rel.unlockLevel;
      return `
        <div class="relic-card ${owned ? 'owned' : 'locked'}">
          <img class="relic-img ${owned ? '' : 'sil'}" src="${rel.sprite}" alt="${rel.name}" />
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
    document.getElementById('iaa-body').innerHTML = `
      <div class="iaa-market-banner">
        <span>当前市场：<strong>${theme.flag} ${theme.shortLabel}</strong></span>
        <span>RV eCPM: <strong>${st.cur}${st.rvEcpm}</strong> · IV eCPM: <strong>${st.cur}${st.ivEcpm}</strong></span>
      </div>
      <div class="iaa-kpi-grid">
        <div class="iaa-kpi"><div class="kpi-val">${st.rvViews}</div><div class="kpi-label">激励视频 (RV)</div></div>
        <div class="iaa-kpi"><div class="kpi-val">${st.ivViews}</div><div class="kpi-label">智能插屏 (IV)</div></div>
        <div class="iaa-kpi"><div class="kpi-val">${totalAds}</div><div class="kpi-label">本会话 IPU</div></div>
        <div class="iaa-kpi highlight"><div class="kpi-val">${st.cur}${st.sessionRev.toFixed(3)}</div><div class="kpi-label">单用户贡献</div></div>
      </div>
      <div class="iaa-placement-list">
        <div class="iaa-row"><span>🔓 扩充第 5 暂存槽</span><strong>${st.placements.unlock_slot} 次</strong></div>
        <div class="iaa-row"><span>🌪️ 狂风摇箱翻找</span><strong>${st.placements.shuffle} 次</strong></div>
        <div class="iaa-row"><span>🌈 彩虹穿甲 / 满箱</span><strong>${st.placements.magnet} 次</strong></div>
        <div class="iaa-row"><span>❤️ 濒危复活送大炮</span><strong>${st.placements.revive} 次</strong></div>
        <div class="iaa-row"><span>💰 通关双倍赏金</span><strong>${st.placements.double_reward} 次</strong></div>
      </div>
      <div class="iaa-projection">
        按当前市场基准测算，10 万 DAU 规模日均 IAA 流水预估约
        <strong>${st.cur}${Math.round(st.projected100kDau).toLocaleString()} / 天</strong>
      </div>
    `;
    document.getElementById('iaa-modal').classList.add('show');
  }

  // ================== 主循环 ==================
  function resizeCanvas() {
    const stage = document.getElementById('board-stage');
    const rect = stage.getBoundingClientRect();
    canvasW = Math.max(280, Math.floor(rect.width));
    canvasH = Math.max(290, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = canvasW * dpr;
    canvas.height = canvasH * dpr;
    canvas.style.width = `${canvasW}px`;
    canvas.style.height = `${canvasH}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function loop(ts) {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.04, (ts - lastTs) / 1000);
    lastTs = ts;
    animTime += dt;

    // 打击顿帧期间冻结物理但保持粒子视觉冲击
    const frozenByHitstop = window.PS.VFX.consumeHitstop(dt);

    if (state.cannonRecoil > 0) {
      state.cannonRecoil = Math.max(0, state.cannonRecoil - dt * 5.5);
    }
    state.bumpers.forEach(bp => {
      if (bp.hitAnim > 0) bp.hitAnim = Math.max(0, bp.hitAnim - dt * 5.2);
    });

    if (state.boxShakeTime > 0) {
      state.boxShakeTime = Math.max(0, state.boxShakeTime - dt);
      const amp = (state.boxShakeTime / 0.55) * 9;
      state.boxShakeX = Math.sin(animTime * 68) * amp;
      state.boxShakeY = Math.cos(animTime * 54) * amp * 0.6;
    } else {
      state.boxShakeX = 0;
      state.boxShakeY = 0;
    }

    if (state.mascotTimer > 0) {
      state.mascotTimer -= dt;
      if (state.mascotTimer <= 0) {
        state.mascotMood = 'idle';
        updateMascotUI();
      }
    }

    const layout = window.PS.Renderer.getLayout(canvasW, canvasH);
    state.lastLayout = layout;

    if (!frozenByHitstop) {
      stepToyPhysics(dt, layout);
      stepBallPhysics(dt, layout);
      if (state.isAiming && !state.ball) {
        state.aimTrace = computeAimTrace(state.aimAngle, layout);
      }
    }

    window.PS.VFX.update(dt);
    window.PS.Renderer.render(ctx, canvasW, canvasH, state, getTheme(), animTime);
    requestAnimationFrame(loop);
  }

  function init() {
    window.PS.Audio.setMuted(save.muted);
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    canvas.addEventListener('mousedown', onPointerDown);
    window.addEventListener('mousemove', onPointerMove);
    window.addEventListener('mouseup', onPointerUp);
    canvas.addEventListener('touchstart', onPointerDown, { passive: false });
    window.addEventListener('touchmove', onPointerMove, { passive: false });
    window.addEventListener('touchend', onPointerUp);

    document.querySelectorAll('.market-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        window.PS.Audio.click();
        applyTheme(btn.dataset.market);
      });
    });

    document.getElementById('btn-prev-lv').onclick = () => { window.PS.Audio.click(); startLevel(Math.max(1, state.levelNum - 1)); };
    document.getElementById('btn-next-lv').onclick = () => { window.PS.Audio.click(); startLevel(state.levelNum + 1); };
    document.getElementById('btn-restart').onclick = () => { window.PS.Audio.click(); startLevel(state.levelNum); };
    document.getElementById('btn-mute').onclick = () => {
      save.muted = !save.muted;
      window.PS.Audio.setMuted(save.muted);
      persistSave();
      renderHudUI();
      if (!save.muted) window.PS.Audio.click();
    };

    document.getElementById('btn-collection').onclick = showCollectionModal;
    document.getElementById('btn-iaa').onclick = showIaaModal;
    document.getElementById('btn-tool-shake').onclick = actionShakeBox;
    document.getElementById('btn-tool-mega').onclick = actionMegaBall;
    document.getElementById('btn-tool-magnet').onclick = actionAutoFill;

    document.querySelectorAll('.modal-close-btn').forEach(btn => {
      btn.onclick = () => { window.PS.Audio.click(); hideAllModals(); };
    });
    document.getElementById('btn-iaa-reset').onclick = () => {
      window.PS.IAA.resetMetrics();
      showIaaModal();
    };

    const params = new URLSearchParams(window.location.search);
    const pm = params.get('market');
    const pl = parseInt(params.get('level'), 10);
    if (pm && window.PS.THEMES[pm]) save.themeId = pm;
    const initLv = Number.isFinite(pl) && pl >= 1 ? pl : save.level;

    applyTheme(save.themeId);
    startLevel(initLv);
    requestAnimationFrame(loop);
  }

  return { init, startLevel, applyTheme };
})();

window.addEventListener('DOMContentLoaded', () => {
  window.PS.Game.init();
});
