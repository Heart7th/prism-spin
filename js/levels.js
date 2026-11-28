/**
 * 啵啵弹珠铺 Bounce Peel - 高爽感物理清仓关卡编排器
 * Lv.1 极速爽感教学（一炮轻松 x2/x3）；Lv.2 借墙反弹；Lv.3 起黄金 IAA 转化曲线；无限可解生成
 */
window.PS = window.PS || {};

window.PS.Levels = (() => {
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

  function getLevel(levelNum) {
    const rng = mulberry32(levelNum * 65537 + 911);

    // 关卡参数设计：大个头 3D 盲盒极度清晰，随关卡增加款式与堆叠深度
    let numTypes, orderCount, toyRadius, tutorial;
    if (levelNum === 1) {
      numTypes = 4;
      orderCount = 5;   // 15 只玩具，开局极容易打出 x3 一发秒箱！
      toyRadius = 29;
      tutorial = 'aim';
    } else if (levelNum === 2) {
      numTypes = 4;
      orderCount = 6;   // 18 只玩具，引导借墙反弹打法
      toyRadius = 28;
      tutorial = 'bank';
    } else if (levelNum === 3) {
      numTypes = 5;
      orderCount = 8;   // 24 只玩具，首个黄金卡点关
      toyRadius = 26;
      tutorial = 'none';
    } else if (levelNum <= 5) {
      numTypes = 5;
      orderCount = 9;   // 27 只玩具
      toyRadius = 25;
      tutorial = 'none';
    } else {
      numTypes = 6;
      orderCount = Math.min(12, 9 + Math.floor((levelNum - 5) / 2)); // 30-36 只玩具
      toyRadius = orderCount >= 11 ? 23 : 24.5;
      tutorial = 'none';
    }

    // 构造订单队列（保证每种激活款式至少有 1 组 3 个）
    const orders = [];
    for (let i = 0; i < orderCount; i++) {
      orders.push(i < numTypes ? i : Math.floor(rng() * numTypes));
    }
    if (levelNum === 1) {
      // 第 1 关把最可爱的 0 号和 1 号排在最前面
      orders[0] = 0;
      orders[1] = 1;
    } else {
      shuffle(orders, rng);
      // 确保相邻的前两个活跃订单不同款，提升选择与连击策略感
      if (orders.length >= 2 && orders[0] === orders[1]) {
        const diffIdx = orders.findIndex((o, idx) => idx > 1 && o !== orders[0]);
        if (diffIdx > 1) [orders[1], orders[diffIdx]] = [orders[diffIdx], orders[1]];
      }
    }

    // 严格按订单数 * 3 生成玩具池（100% 数学可清仓！）
    const toyTypes = [];
    orders.forEach(type => toyTypes.push(type, type, type));

    // 第 1 关刻意把同款玩具两两成簇挨着放，让玩家第一炮就轻松触发超爽 Combo x2/x3！
    if (levelNum === 1) {
      // 按局部成对排列，稍微交叉
      toyTypes.sort((a, b) => a - b);
      // 把部分 0 号和 1 号放到前排底部（更容易一发连撞）
      const front = [0, 0, 1, 1, 0, 1];
      const back = toyTypes.filter(t => {
        const idx = front.indexOf(t);
        if (idx !== -1) {
          front.splice(idx, 1);
          return false;
        }
        return true;
      });
      shuffle(back, rng);
      // 堆叠顺序：先放进箱子的是靠近顶部的，后放的是靠近底部的（前排）
      toyTypes.length = 0;
      toyTypes.push(...back, 0, 1, 0, 1, 0, 1);
    } else if (levelNum === 2) {
      shuffle(toyTypes, rng);
    } else {
      // 第 3 关起制造轻微的“深埋感”：让前半程订单的目标混布在中上层，制造借墙打牛与摇箱策略乐趣
      shuffle(toyTypes, rng);
      const earlySet = new Set([orders[0], orders[1]]);
      // 将部分前排目标稍微往深处调一点，但保留至少 2 个在易击位置
      let keptFront = 0;
      for (let i = toyTypes.length - 1; i >= Math.floor(toyTypes.length * 0.55); i--) {
        if (earlySet.has(toyTypes[i])) {
          if (keptFront < 3) {
            keptFront++;
          } else {
            const swapIdx = Math.floor(rng() * Math.floor(toyTypes.length * 0.45));
            [toyTypes[i], toyTypes[swapIdx]] = [toyTypes[swapIdx], toyTypes[i]];
          }
        }
      }
    }

    const beatRate = Math.max(8.4, 91 - levelNum * 4.9 + (rng() * 2.6 - 1.3)).toFixed(1);

    return {
      id: levelNum,
      numTypes,
      orders,
      toyTypes,
      toyRadius,
      tutorial,
      beatRate
    };
  }

  return { getLevel };
})();
