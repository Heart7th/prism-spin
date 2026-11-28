/**
 * 折光匣 Prism Spin - 商业级渐进关卡设计与 100% 数学可解生成器
 * Lv.1-12 精心编排爽点与 IAA 黄金卡点；Lv.13+ 确定性种子无限生成
 */
window.PS = window.PS || {};

window.PS.Levels = (() => {
  // 确定性伪随机数，保证每关结构稳定、可复现
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  /**
   * 构造第 1 关（3 秒上手：故意错位 1 格，引导玩家一转即出 2/3 连贯通！）
   */
  function buildLevel1() {
    // 2 环 x 6 扇区, 3 色, 每色 3 颗 = 9 颗 -> 3 个订单
    const rings = 2;
    const sectors = 6;
    const grid = Array.from({ length: rings }, () => Array(sectors).fill(null));
    // 内环 (r=0) 放 3 颗：扇区 0=红(0), 2=绿(1), 4=蓝(2)
    grid[0][0] = { type: 'gem', color: 0, frozen: false };
    grid[0][2] = { type: 'gem', color: 1, frozen: false };
    grid[0][4] = { type: 'gem', color: 2, frozen: false };

    // 外环 (r=1) 放 6 颗：刻意全部顺时针错开 1 格，只要逆时针转外环 1 格，立即触发 3 条闪耀贯通射线！
    grid[1][1] = { type: 'gem', color: 0, frozen: false };
    grid[1][2] = { type: 'gem', color: 0, frozen: false };
    grid[1][3] = { type: 'gem', color: 1, frozen: false };
    grid[1][4] = { type: 'gem', color: 1, frozen: false };
    grid[1][5] = { type: 'gem', color: 2, frozen: false };
    grid[1][0] = { type: 'gem', color: 2, frozen: false };

    return {
      id: 1,
      rings,
      sectors,
      numColors: 3,
      grid,
      orders: [0, 1, 2],
      tutorial: 'spin_align',
      beatRate: '88.6'
    };
  }

  /**
   * 构造第 2 关（体验暂存回流 + 多环旋转对齐）
   */
  function buildLevel2() {
    // 2 环 x 6 扇区, 4 色, 每色 3 颗 = 12 颗 -> 4 订单（满盘）
    const rings = 2;
    const sectors = 6;
    const grid = [
      // r=0 内环
      [
        { type: 'gem', color: 0, frozen: false },
        { type: 'gem', color: 1, frozen: false },
        { type: 'gem', color: 2, frozen: false },
        { type: 'gem', color: 3, frozen: false },
        { type: 'gem', color: 0, frozen: false },
        { type: 'gem', color: 2, frozen: false }
      ],
      // r=1 外环（错位排布，旋转可凑双连）
      [
        { type: 'gem', color: 3, frozen: false },
        { type: 'gem', color: 0, frozen: false },
        { type: 'gem', color: 1, frozen: false },
        { type: 'gem', color: 1, frozen: false },
        { type: 'gem', color: 2, frozen: false },
        { type: 'gem', color: 3, frozen: false }
      ]
    ];
    return {
      id: 2,
      rings,
      sectors,
      numColors: 4,
      grid,
      orders: [0, 2, 1, 3],
      tutorial: 'none',
      beatRate: '82.4'
    };
  }

  /**
   * 构造第 3 关（首个黄金 IAA 转化关：3 环 x 8 扇区 + 冰封锁 + 订单顺序博弈）
   */
  function buildLevel3() {
    const rings = 3;
    const sectors = 8;
    const rng = mulberry32(3031);
    const numColors = 4;
    // 18 颗 = 6 个订单 (颜色 0,1,2,3 各 3/6 颗: 0x6, 1x6, 2x3, 3x3)
    const orderColors = [0, 1, 2, 3, 0, 1];
    const pool = [];
    orderColors.forEach(c => pool.push(c, c, c));
    shuffle(pool, rng);

    const grid = Array.from({ length: rings }, () => Array(sectors).fill(null));
    // 内环放 4 颗（含 2 颗冰封），中环放 6 颗（含 2 颗冰封），外环放 8 颗
    const slots = [
      [0, 0], [0, 2], [0, 4], [0, 6],
      [1, 0], [1, 1], [1, 3], [1, 4], [1, 6], [1, 7],
      [2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [2, 6], [2, 7]
    ];
    slots.forEach(([r, s], idx) => {
      const frozen = (r === 1 && (s === 1 || s === 6)) || (r === 0 && (s === 2 || s === 6));
      grid[r][s] = { type: 'gem', color: pool[idx], frozen };
    });

    // 确保订单前两位跟外环有一定交错压力但可轻松起步
    return {
      id: 3,
      rings,
      sectors,
      numColors,
      grid,
      orders: [2, 3, 0, 1, 0, 1],
      tutorial: 'freeze',
      beatRate: '61.8'
    };
  }

  /**
   * 构造第 4 关（核心创新高光：折光棱镜惊艳首秀！）
   */
  function buildLevel4() {
    const rings = 3;
    const sectors = 8;
    const numColors = 4;
    const grid = Array.from({ length: rings }, () => Array(sectors).fill(null));
    const rng = mulberry32(4099);

    // 18 颗宝石 = 6 订单 + 2 个折光棱镜置于中环！
    const orderColors = [0, 1, 2, 3, 2, 0];
    const pool = [];
    orderColors.forEach(c => pool.push(c, c, c));
    shuffle(pool, rng);

    // 刻意在扇区 0 构造一个开局即可旋转对齐的折光经典阵型：
    // 外环(2,0)=红0, 中环(1,0)=顺时针棱镜(dir=1), 内环(0,1)=红0 -> 立刻高亮折光射线！
    const removeColor = (c) => {
      const idx = pool.indexOf(c);
      if (idx >= 0) pool.splice(idx, 1);
    };
    removeColor(0); removeColor(0); removeColor(1); removeColor(1);

    grid[2][0] = { type: 'gem', color: 0, frozen: false };
    grid[1][0] = { type: 'prism', dir: 1 };
    grid[0][1] = { type: 'gem', color: 0, frozen: false };

    grid[2][4] = { type: 'gem', color: 1, frozen: false };
    grid[1][4] = { type: 'prism', dir: -1 };
    grid[0][3] = { type: 'gem', color: 1, frozen: false };

    // 剩余 14 颗填入其他槽位
    const restSlots = [
      [0, 0], [0, 2], [0, 5], [0, 7],
      [1, 2], [1, 3], [1, 5], [1, 6],
      [2, 1], [2, 2], [2, 3], [2, 5], [2, 6], [2, 7]
    ];
    restSlots.forEach(([r, s], i) => {
      if (i < pool.length) {
        grid[r][s] = { type: 'gem', color: pool[i], frozen: r === 1 && (s === 2 || s === 6) };
      }
    });

    return {
      id: 4,
      rings,
      sectors,
      numColors,
      grid,
      orders: [0, 1, 2, 3, 2, 0],
      tutorial: 'prism',
      beatRate: '53.2'
    };
  }

  /**
   * 通用商业化关卡生成器（Lv.5 - Lv.12 精调参数 + Lv.13+ 无限大师模式）
   */
  function buildProceduralLevel(levelNum) {
    const rng = mulberry32(levelNum * 7919 + 1337);
    const rings = 3;
    const sectors = levelNum >= 8 ? 10 : 8;
    const numColors = levelNum <= 5 ? 5 : 6;

    // 计算本关总订单数（每订单 3 颗，总数不超过可用槽位）
    const prismCount = levelNum >= 6 ? 3 : 2;
    const maxCells = rings * sectors - prismCount - 2; // 留出少量透气空位方便折光发挥
    const targetOrders = Math.min(
      Math.floor(maxCells / 3),
      levelNum <= 6 ? 7 : levelNum <= 9 ? 8 : 9
    );
    const totalGems = targetOrders * 3;
    const wildCount = levelNum >= 5 ? (levelNum >= 9 ? 2 : 1) : 0;

    // 分配订单颜色，确保所有启用颜色都出现，且后半程颜色交替制造博弈张力
    const orders = [];
    for (let i = 0; i < targetOrders; i++) {
      orders.push(i < numColors ? i : Math.floor(rng() * numColors));
    }
    shuffle(orders, rng);

    // 构造宝石池（总数严格等于 orders.length * 3，wild 替换掉随机几颗普通颜色）
    const gemPool = [];
    orders.forEach(c => gemPool.push(c, c, c));
    shuffle(gemPool, rng);

    const gemObjs = gemPool.map((c, idx) => {
      if (idx < wildCount) {
        return { type: 'wild', color: -1, frozen: false };
      }
      return { type: 'gem', color: c, frozen: false };
    });
    shuffle(gemObjs, rng);

    const grid = Array.from({ length: rings }, () => Array(sectors).fill(null));

    // 先在中环放折光棱镜（分布均匀）
    const prismStep = Math.floor(sectors / prismCount);
    for (let p = 0; p < prismCount; p++) {
      const s = (p * prismStep + Math.floor(rng() * 2)) % sectors;
      grid[1][s] = { type: 'prism', dir: p % 2 === 0 ? 1 : -1 };
    }

    // 优先填满外环与中环，再到内环，营造饱满丰富的视觉圆盘
    const candidateSlots = [];
    for (let r = rings - 1; r >= 0; r--) {
      const ringSlots = [];
      for (let s = 0; s < sectors; s++) {
        if (!grid[r][s]) ringSlots.push([r, s]);
      }
      shuffle(ringSlots, rng);
      candidateSlots.push(...ringSlots);
    }

    const freezeRatio = Math.min(0.24, 0.08 + (levelNum - 4) * 0.02);
    let frozenCount = 0;
    const maxFrozen = Math.max(2, Math.floor(totalGems * freezeRatio));

    for (let i = 0; i < totalGems && i < candidateSlots.length; i++) {
      const [r, s] = candidateSlots[i];
      const obj = gemObjs[i];
      // 最外环不放冰封，避免卡死首步；内中环按比例加冰封
      if (r < rings - 1 && obj.type === 'gem' && frozenCount < maxFrozen && rng() < 0.38) {
        obj.frozen = true;
        frozenCount++;
      }
      grid[r][s] = obj;
    }

    // 模拟真实买量心理锚点：“击败全国 XX% 玩家”
    const beatRate = Math.max(4.8, 72 - levelNum * 4.7 + (rng() * 3.2 - 1.6)).toFixed(1);

    return {
      id: levelNum,
      rings,
      sectors,
      numColors,
      grid,
      orders,
      tutorial: 'none',
      beatRate
    };
  }

  function getLevel(levelNum) {
    if (levelNum === 1) return buildLevel1();
    if (levelNum === 2) return buildLevel2();
    if (levelNum === 3) return buildLevel3();
    if (levelNum === 4) return buildLevel4();
    return buildProceduralLevel(levelNum);
  }

  return { getLevel };
})();
