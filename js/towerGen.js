/**
 * 抽抽叠塔 3D (STACK CRUSH 3D) - 精巧「插销塌落连爆」3D 立体塔生成器
 * 保证：1) 开局 0 预存连通消除；2) 刻意埋入高爽感「一抽塌两层/三层」立体连锁陷阱！
 */
window.SC = window.SC || {};

window.SC.TowerGen = (() => {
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

  // 检测三维坐标 (x,y,z) 放 color 后是否会立刻构成 >= 3 个同色连通
  function wouldForm3Cluster(grid, W, H, D, x, y, z, color) {
    const visited = new Set([`${x},${y},${z}`]);
    const queue = [[x, y, z]];
    const dirs = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    let count = 1;

    while (queue.length > 0) {
      const [cx, cy, cz] = queue.shift();
      for (const [dx, dy, dz] of dirs) {
        const nx = cx + dx, ny = cy + dy, nz = cz + dz;
        if (nx < 0 || nx >= W || ny < 0 || ny >= H || nz < 0 || nz >= D) continue;
        const key = `${nx},${ny},${nz}`;
        if (visited.has(key)) continue;
        const cell = grid[ny][nz][nx];
        if (cell && cell.kind === 'normal' && cell.color === color) {
          visited.add(key);
          queue.push([nx, ny, nz]);
          count++;
          if (count >= 3) return true;
        }
      }
    }
    return false;
  }

  function generateTower(levelNum) {
    const rng = mulberry32(levelNum * 8191 + 4242);

    // 塔的尺寸与色彩随关卡优雅递进
    let W, D, H, numColors, bombCount, iceCount;
    if (levelNum === 1) {
      W = 3; D = 3; H = 4; numColors = 4; bombCount = 1; iceCount = 0;
    } else if (levelNum === 2) {
      W = 3; D = 3; H = 5; numColors = 4; bombCount = 1; iceCount = 2;
    } else if (levelNum <= 4) {
      W = 4; D = 3; H = 5; numColors = 5; bombCount = 2; iceCount = 4;
    } else {
      W = 4; D = 4; H = Math.min(6, 4 + Math.floor((levelNum - 3) / 2));
      numColors = levelNum >= 6 ? 6 : 5;
      bombCount = 2;
      iceCount = Math.min(8, 3 + levelNum);
    }

    // grid[y][z][x] (y=0 为底层)
    const grid = Array.from({ length: H }, () =>
      Array.from({ length: D }, () => Array(W).fill(null))
    );

    let nextId = 1;
    const makeCell = (color, kind = 'normal', frozen = false) => ({
      id: nextId++,
      color,
      kind,     // 'normal' | 'bomb'
      frozen
    });

    // ⭐ 第 1 关精心手绘“一抽塌半塔”惊艳教学结构！
    // 正面 z = D-1, x = 1 (正中列)：
    //   y=0: 红(0) + 右边 x=2,y=0 也是红(0)
    //   y=1: 蓝(2)  <-- 高亮教学插销块！
    //   y=2: 红(0) + 左边 x=0,y=2 也是红(0)  --> 抽出蓝插销，红块砸下瞬间 4 块红琉璃连爆！
    //   y=3: 绿(1) + 旁边 y=1,x=0 绿(1) + y=1,x=2 绿(1) --> 红块炸完后绿块再砸下直接 CHAIN x2 甚至引爆炸弹！！
    let tutorialKey = null;
    if (levelNum === 1) {
      const fz = D - 1;
      grid[0][fz][1] = makeCell(0);
      grid[0][fz][2] = makeCell(0);
      grid[1][fz][1] = makeCell(2); // 教学核心蓝插销
      grid[2][fz][1] = makeCell(0);
      grid[2][fz][0] = makeCell(0);

      // 二次连锁绿块：红块炸掉后，(0,3,fz) 和 (1,3,fz) 砸下来和 (0,1,fz) 连成 3 块绿块触发 CHAIN x2!
      grid[1][fz][0] = makeCell(1);
      grid[3][fz][0] = makeCell(1);
      grid[3][fz][1] = makeCell(1);

      // 再埋一颗发光核心炸弹在 (2,2,fz)，直接紧邻连锁触发超级大爆破！
      grid[2][fz][2] = makeCell(-1, 'bomb', false);

      tutorialKey = { x: 1, y: 1, z: fz };
    }

    // ⭐ 为所有关卡额外刻意埋设 3~6 组「垂向三明治插销陷阱」：
    // 同一柱子 (x,z) 上 y=base 放色 C，y=base+1 放异色 K（插销），y=base+2 放色 C，并在底侧放 1 块同色 C！
    // 玩家只要发现并抽出 K，立刻轰然塌落触发大片连爆！
    const traps = levelNum === 1 ? 3 : 5;
    for (let t = 0; t < traps; t++) {
      const tx = Math.floor(rng() * W);
      const tz = Math.floor(rng() * D);
      const ty = Math.floor(rng() * Math.max(1, H - 2));
      if (grid[ty][tz][tx] || grid[ty + 1][tz][tx] || grid[ty + 2][tz][tx]) continue;
      const cMain = Math.floor(rng() * numColors);
      const cKey = (cMain + 1 + Math.floor(rng() * (numColors - 1))) % numColors;
      if (!wouldForm3Cluster(grid, W, H, D, tx, ty, tz, cMain) &&
          !wouldForm3Cluster(grid, W, H, D, tx, ty + 1, tz, cKey) &&
          !wouldForm3Cluster(grid, W, H, D, tx, ty + 2, tz, cMain)) {
        grid[ty][tz][tx] = makeCell(cMain);
        grid[ty + 1][tz][tx] = makeCell(cKey);
        grid[ty + 2][tz][tx] = makeCell(cMain);
        // 顺手在相邻格补 1 块同色 cMain，让抽掉 cKey 立刻 >=3 块连爆！
        const nx = tx + 1 < W ? tx + 1 : tx - 1;
        if (nx >= 0 && !grid[ty][tz][nx] && !wouldForm3Cluster(grid, W, H, D, nx, ty, tz, cMain)) {
          grid[ty][tz][nx] = makeCell(cMain);
        }
      }
    }

    // 填充其余所有格子，严格避免开局直接出现 3 连消，并倾向营造 2 块成对的高爽感密度
    for (let y = 0; y < H; y++) {
      for (let z = 0; z < D; z++) {
        for (let x = 0; x < W; x++) {
          if (grid[y][z][x]) continue;
          const order = Array.from({ length: numColors }, (_, i) => i);
          for (let i = order.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [order[i], order[j]] = [order[j], order[i]];
          }
          let chosen = order[0];
          for (const col of order) {
            if (!wouldForm3Cluster(grid, W, H, D, x, y, z, col)) {
              chosen = col;
              break;
            }
          }
          grid[y][z][x] = makeCell(chosen);
        }
      }
    }

    // 放置额外核心炸弹（Lv.2+）
    let placedBombs = levelNum === 1 ? 1 : 0;
    for (let tries = 0; tries < 40 && placedBombs < bombCount; tries++) {
      const bx = Math.floor(rng() * W);
      const bz = Math.floor(rng() * D);
      const by = 1 + Math.floor(rng() * Math.max(1, H - 2));
      const c = grid[by][bz][bx];
      if (c && c.kind === 'normal') {
        c.kind = 'bomb';
        c.color = -1;
        placedBombs++;
      }
    }

    // 放置冰晶冻块（Lv.2+，不在顶层，激励玩家先消除旁边震碎冰壳）
    let placedIce = 0;
    for (let tries = 0; tries < 50 && placedIce < iceCount; tries++) {
      const ix = Math.floor(rng() * W);
      const iz = Math.floor(rng() * D);
      const iy = Math.floor(rng() * Math.max(1, H - 1));
      const c = grid[iy][iz][ix];
      if (c && c.kind === 'normal' && !c.frozen) {
        c.frozen = true;
        placedIce++;
      }
    }

    return {
      levelNum, W, D, H, numColors, grid, tutorialKey,
      beatRate: Math.max(6.8, 93 - levelNum * 4.8).toFixed(1)
    };
  }

  return { generateTower };
})();
