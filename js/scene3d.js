/**
 * 抽抽叠塔 3D (STACK CRUSH 3D) - 商业摄影棚级 Three.js 实时 3D 渲染与物理动画引擎
 * 特性：PMREM 柔光箱 HDR 环境贴图、高精度圆角倒角 3D 积木、三市场 PBR 材质热切换、
 * 实时 PCF 软阴影、3D 重力砸落 Q 弹形变、真实弹跳 3D 爆炸碎片与 360° 惯性旋转
 */
window.SC = window.SC || {};

window.SC.Scene3D = (() => {
  let renderer, scene, camera, pmremGen, envRT;
  let towerGroup, pedestalMesh, pedestalRimMesh, shadowFloor;
  let dirLight, fillLight, hemiLight;
  let blockGeo, shardGeo, bombCoreGeo, iceShellGeo;
  let blockMaterials = [];
  let bombBaseMat, bombCoreMat, iceMat;

  const meshById = new Map();       // blockId -> { group, mainMesh, iceMesh, cell, gx, gy, gz, anim... }
  const flyingBlocks = [];          // 正在飞向托盘的 3D 积木
  const shards = [];                // 爆炸后在 3D 台面真实弹跳的迷你 3D 碎块
  const shockRings = [];            // 3D 扩散冲击光环
  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();

  let W = 3, D = 3, H = 4;
  const CELL_STEP = 1.04;           // 微小缝隙让每块圆角高光棱线清晰无比
  let rotY = Math.PI * 0.22;        // 优雅 40° 等距透视初始角
  let targetRotY = Math.PI * 0.22;
  let rotX = 0.34;                  // 柔和俯视视角
  let targetRotX = 0.34;
  let camShake = 0;
  let hoveredId = -1;
  let highlightId = -1;             // Lv.1 教学核心蓝插销高亮
  let animTime = 0;
  let containerEl = null;

  // 创建商业工业设计级圆角倒角 3D 方块几何体
  function createRoundedBlockGeometry(size = 0.94, radius = 0.14, bevel = 0.085) {
    const inner = size - bevel * 2;
    const half = inner / 2;
    const r = Math.min(radius, half * 0.7);
    const shape = new THREE.Shape();
    shape.moveTo(-half + r, -half);
    shape.lineTo(half - r, -half);
    shape.quadraticCurveTo(half, -half, half, -half + r);
    shape.lineTo(half, half - r);
    shape.quadraticCurveTo(half, half, half - r, half);
    shape.lineTo(-half + r, half);
    shape.quadraticCurveTo(-half, half, -half, half - r);
    shape.lineTo(-half, -half + r);
    shape.quadraticCurveTo(-half, -half, -half + r, -half);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: inner,
      bevelEnabled: true,
      bevelSegments: 4,
      steps: 1,
      bevelSize: bevel,
      bevelThickness: bevel
    });
    geo.center();
    geo.computeVertexNormals();
    return geo;
  }

  // 构建商业摄影棚柔光箱 HDR 环境贴图（深灰背景防漂白 + 锐利纯白柔光灯带在倒角拉出高级高光！）
  function buildStudioEnvironment() {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x3a4250);

    // 顶部主柔光灯箱
    const topPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
    );
    topPanel.position.set(2, 11, 2);
    topPanel.rotation.x = Math.PI / 2;
    envScene.add(topPanel);

    // 左侧暖调细长高光灯条
    const leftPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 12),
      new THREE.MeshBasicMaterial({ color: 0xffe9cc, side: THREE.DoubleSide })
    );
    leftPanel.position.set(-11, 5, 5);
    leftPanel.lookAt(0, 0, 0);
    envScene.add(leftPanel);

    // 右侧清冷轮廓细光条
    const rightPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(5, 10),
      new THREE.MeshBasicMaterial({ color: 0xd6eeff, side: THREE.DoubleSide })
    );
    rightPanel.position.set(11, 4, -4);
    rightPanel.lookAt(0, 0, 0);
    envScene.add(rightPanel);

    pmremGen = new THREE.PMREMGenerator(renderer);
    pmremGen.compileEquirectangularShader();
    envRT = pmremGen.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
  }

  function init(container) {
    containerEl = container;
    const width = container.clientWidth || 390;
    const height = container.clientHeight || 480;

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.94;
    renderer.outputEncoding = THREE.sRGBEncoding;
    container.appendChild(renderer.domElement);

    scene = new THREE.Scene();

    camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100);
    camera.position.set(0, 6.2, 15.8);
    camera.lookAt(0, 1.8, 0);

    buildStudioEnvironment();

    // 摄影棚三点高对比柔和布光（饱满色泽 + 立体明暗转折）
    hemiLight = new THREE.HemisphereLight(0xffffff, 0x8f837a, 0.42);
    scene.add(hemiLight);

    dirLight = new THREE.DirectionalLight(0xfffaf2, 1.28);
    dirLight.position.set(7, 14, 8);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 36;
    const d = 7;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    dirLight.shadow.bias = -0.0005;
    dirLight.shadow.radius = 3;
    scene.add(dirLight);

    fillLight = new THREE.DirectionalLight(0xc7e0ff, 0.35);
    fillLight.position.set(-8, 5, -6);
    scene.add(fillLight);

    // 预构建共享高精度几何体
    blockGeo = createRoundedBlockGeometry(0.95, 0.15, 0.085);
    shardGeo = createRoundedBlockGeometry(0.32, 0.06, 0.03);
    bombCoreGeo = new THREE.OctahedronGeometry(0.56, 1);
    iceShellGeo = createRoundedBlockGeometry(1.01, 0.14, 0.06);

    bombBaseMat = new THREE.MeshPhysicalMaterial({
      color: 0x1b1e29,
      roughness: 0.28,
      metalness: 0.65,
      clearcoat: 0.9,
      envMapIntensity: 0.65
    });
    bombCoreMat = new THREE.MeshStandardMaterial({
      color: 0xff8c00,
      emissive: 0xff4500,
      emissiveIntensity: 1.6,
      roughness: 0.18
    });
    iceMat = new THREE.MeshPhysicalMaterial({
      color: 0x99e6ff,
      roughness: 0.06,
      metalness: 0.0,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.48,
      envMapIntensity: 0.85
    });

    // 整个可旋转的 3D 积木塔 + 精美转盘底座组
    towerGroup = new THREE.Group();
    scene.add(towerGroup);

    // 精致 3D 圆柱转盘底座
    const pedGeo = new THREE.CylinderGeometry(3.05, 3.25, 0.42, 48);
    pedestalMesh = new THREE.Mesh(
      pedGeo,
      new THREE.MeshPhysicalMaterial({ color: 0x3b261d, roughness: 0.35, metalness: 0.08, clearcoat: 0.6 })
    );
    pedestalMesh.position.y = -0.22;
    pedestalMesh.receiveShadow = true;
    pedestalMesh.castShadow = true;
    towerGroup.add(pedestalMesh);

    const rimGeo = new THREE.TorusGeometry(3.08, 0.055, 16, 64);
    pedestalRimMesh = new THREE.Mesh(
      rimGeo,
      new THREE.MeshStandardMaterial({ color: 0xd9a44b, roughness: 0.22, metalness: 0.85 })
    );
    pedestalRimMesh.rotation.x = Math.PI / 2;
    pedestalRimMesh.position.y = -0.02;
    towerGroup.add(pedestalRimMesh);

    // 透明柔和落地投影平面
    shadowFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.ShadowMaterial({ opacity: 0.14 })
    );
    shadowFloor.rotation.x = -Math.PI / 2;
    shadowFloor.position.y = -0.44;
    shadowFloor.receiveShadow = true;
    scene.add(shadowFloor);

    window.addEventListener('resize', handleResize);
    return renderer.domElement;
  }

  function handleResize() {
    if (!containerEl || !renderer || !camera) return;
    const w = containerEl.clientWidth || 390;
    const h = containerEl.clientHeight || 480;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }

  function gridToLocal(gx, gy, gz) {
    return new THREE.Vector3(
      (gx - (W - 1) * 0.5) * CELL_STEP,
      gy * CELL_STEP + 0.49,
      (gz - (D - 1) * 0.5) * CELL_STEP
    );
  }

  // 一键应用三市场 PBR 材质与底座风格（不重建塔也能实时丝滑切换！）
  function applyTheme(theme) {
    const mp = theme.material;
    blockMaterials = theme.colors.map(c => new THREE.MeshPhysicalMaterial({
      color: c.three,
      roughness: mp.roughness,
      metalness: mp.metalness,
      clearcoat: mp.clearcoat,
      clearcoatRoughness: mp.clearcoatRoughness,
      envMapIntensity: 0.58
    }));

    if (pedestalMesh) pedestalMesh.material.color.setHex(theme.pedestalTop);
    if (pedestalRimMesh) pedestalRimMesh.material.color.setHex(theme.pedestalRim);

    // 实时刷新场上所有积木材质
    meshById.forEach(entry => {
      if (entry.cell.kind === 'normal' && blockMaterials[entry.cell.color]) {
        entry.mainMesh.material = blockMaterials[entry.cell.color];
      }
    });
  }

  function clearTowerMeshes() {
    meshById.forEach(entry => towerGroup.remove(entry.group));
    meshById.clear();
    flyingBlocks.forEach(f => scene.remove(f.mesh));
    flyingBlocks.length = 0;
    shards.forEach(s => scene.remove(s.mesh));
    shards.length = 0;
    shockRings.forEach(r => scene.remove(r.mesh));
    shockRings.length = 0;
  }

  function buildTower(towerData, theme) {
    clearTowerMeshes();
    applyTheme(theme);

    W = towerData.W;
    D = towerData.D;
    H = towerData.H;
    highlightId = -1;
    hoveredId = -1;

    // 根据塔规模自动自适应竖屏相机距离与底座半径，让整座 3D 塔 + 底座居中大气完整展现！
    const span = Math.max(W, D);
    const pedScale = span >= 4 ? 1.12 : 0.88;
    pedestalMesh.scale.set(pedScale, 1, pedScale);
    pedestalRimMesh.scale.set(pedScale, pedScale, 1);

    const camDist = span >= 4 ? 22.2 : 17.6;
    const camY = H >= 5 ? 8.4 : 7.0;
    camera.position.set(0, camY, camDist);
    camera.lookAt(0, (H * CELL_STEP) * 0.45, 0);

    targetRotY = Math.PI * 0.22;
    rotY = targetRotY;
    targetRotX = 0.04;
    rotX = 0.04;

    for (let y = 0; y < H; y++) {
      for (let z = 0; z < D; z++) {
        for (let x = 0; x < W; x++) {
          const cell = towerData.grid[y][z][x];
          if (!cell) continue;
          const entry = createBlockMesh(cell, x, y, z);
          // 轻快干脆的逐层落座动画（0.25 秒稳稳落定底座）
          entry.group.position.y += 0.32 + y * 0.12;
          entry.targetPos = gridToLocal(x, y, z);
          entry.fallVel = 3.5;
          entry.falling = true;
          towerGroup.add(entry.group);
          meshById.set(cell.id, entry);

          if (towerData.tutorialKey &&
              towerData.tutorialKey.x === x &&
              towerData.tutorialKey.y === y &&
              towerData.tutorialKey.z === z) {
            highlightId = cell.id;
          }
        }
      }
    }
  }

  function createBlockMesh(cell, gx, gy, gz) {
    const group = new THREE.Group();
    const pos = gridToLocal(gx, gy, gz);
    group.position.copy(pos);

    let mainMesh;
    if (cell.kind === 'bomb') {
      mainMesh = new THREE.Mesh(blockGeo, bombBaseMat);
      mainMesh.castShadow = true;
      mainMesh.receiveShadow = true;
      group.add(mainMesh);

      const core = new THREE.Mesh(bombCoreGeo, bombCoreMat);
      core.position.y = 0.02;
      group.add(core);

      const band = new THREE.Mesh(
        new THREE.TorusGeometry(0.42, 0.05, 10, 24),
        bombCoreMat
      );
      band.rotation.x = Math.PI / 2;
      group.add(band);
      mainMesh.userData.core = core;
    } else {
      const mat = blockMaterials[cell.color] || blockMaterials[0];
      mainMesh = new THREE.Mesh(blockGeo, mat);
      mainMesh.castShadow = true;
      mainMesh.receiveShadow = true;
      group.add(mainMesh);
    }

    mainMesh.userData.blockId = cell.id;

    let iceMesh = null;
    if (cell.frozen) {
      iceMesh = new THREE.Mesh(iceShellGeo, iceMat);
      iceMesh.userData.blockId = cell.id;
      group.add(iceMesh);
    }

    return {
      group,
      mainMesh,
      iceMesh,
      cell,
      gx, gy, gz,
      targetPos: pos.clone(),
      fallVel: 0,
      falling: false,
      squash: 0,
      glowing: false,
      popOutOffset: new THREE.Vector3()
    };
  }

  // 触发方块沿法向顺滑抽离飞向底部托盘
  function animatePullOut(blockId, outDirX, outDirZ) {
    const entry = meshById.get(blockId);
    if (!entry) return;
    meshById.delete(blockId);
    if (highlightId === blockId) highlightId = -1;

    // 转换到世界坐标，脱离旋转塔身，向屏幕下方抛物线飞去
    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    entry.group.getWorldPosition(worldPos);
    entry.group.getWorldQuaternion(worldQuat);
    towerGroup.remove(entry.group);

    entry.group.position.copy(worldPos);
    entry.group.quaternion.copy(worldQuat);
    scene.add(entry.group);

    const localOut = new THREE.Vector3(outDirX, 0.35, outDirZ).normalize();
    localOut.applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);

    flyingBlocks.push({
      mesh: entry.group,
      start: worldPos.clone(),
      mid: worldPos.clone().addScaledVector(localOut, 1.8).add(new THREE.Vector3(0, 0.8, 1.5)),
      end: new THREE.Vector3(0, -3.4, 4.2),
      t: 0,
      dur: 0.32
    });
  }

  // 标记即将连爆的积木进入 140ms 发光蓄力鼓胀状态
  function markClusterGlowing(ids) {
    ids.forEach(id => {
      const e = meshById.get(id);
      if (e) e.glowing = true;
    });
  }

  // 3D 核爆：把积木炸成真实弹跳滚落台面的 3D 迷你倒角小碎块 + 冲击光环！
  function explodeBlocks(ids, theme) {
    ids.forEach(id => {
      const entry = meshById.get(id);
      if (!entry) return;
      meshById.delete(id);
      if (highlightId === id) highlightId = -1;

      const wp = new THREE.Vector3();
      entry.group.getWorldPosition(wp);
      towerGroup.remove(entry.group);

      const hex = entry.cell.kind === 'bomb'
        ? 0xff6b00
        : (theme.colors[entry.cell.color] ? theme.colors[entry.cell.color].three : 0xffffff);
      const mat = entry.cell.kind === 'bomb'
        ? bombCoreMat
        : (blockMaterials[entry.cell.color] || blockMaterials[0]);

      // 每块积木炸出 7 块真实 3D 迷你倒角碎块！
      const count = entry.cell.kind === 'bomb' ? 14 : 7;
      for (let i = 0; i < count; i++) {
        const sMesh = new THREE.Mesh(shardGeo, mat);
        sMesh.position.copy(wp).add(new THREE.Vector3(
          (Math.random() - 0.5) * 0.5,
          (Math.random() - 0.5) * 0.5,
          (Math.random() - 0.5) * 0.5
        ));
        sMesh.castShadow = true;
        scene.add(sMesh);

        const ang = Math.random() * Math.PI * 2;
        const spd = 2.4 + Math.random() * 4.4;
        shards.push({
          mesh: sMesh,
          vx: Math.cos(ang) * spd,
          vy: 3.0 + Math.random() * 4.6,
          vz: Math.sin(ang) * spd,
          rx: (Math.random() - 0.5) * 14,
          ry: (Math.random() - 0.5) * 14,
          life: 0,
          maxLife: 0.95 + Math.random() * 0.45
        });
      }

      // 3D 水平冲击波光环
      const ringGeo = new THREE.RingGeometry(0.32, 0.48, 32);
      const ringMat = new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.copy(wp);
      ring.rotation.x = -Math.PI / 2;
      scene.add(ring);
      shockRings.push({ mesh: ring, life: 0, maxLife: 0.38 });
    });
  }

  // 破冰特效：移除冰壳并炸出透明冰碎块
  function shatterIce(blockId) {
    const entry = meshById.get(blockId);
    if (!entry || !entry.iceMesh) return;
    const wp = new THREE.Vector3();
    entry.group.getWorldPosition(wp);
    entry.group.remove(entry.iceMesh);
    entry.iceMesh = null;

    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(shardGeo, iceMat);
      m.position.copy(wp);
      scene.add(m);
      const a = Math.random() * Math.PI * 2;
      shards.push({
        mesh: m,
        vx: Math.cos(a) * (2.5 + Math.random() * 2.5),
        vy: 2.5 + Math.random() * 3.0,
        vz: Math.sin(a) * (2.5 + Math.random() * 2.5),
        rx: 10, ry: 12,
        life: 0, maxLife: 0.65
      });
    }
  }

  // 同步重力下落后的新三维坐标，驱动所有上层块“咣当”重力砸落！
  function syncFallTargets(movedList) {
    movedList.forEach(({ id, x, y, z }) => {
      const entry = meshById.get(id);
      if (!entry) return;
      entry.gx = x;
      entry.gy = y;
      entry.gz = z;
      entry.targetPos = gridToLocal(x, y, z);
      entry.falling = true;
      entry.fallVel = 0;
    });
  }

  // 获取世界坐标投影到屏幕像素坐标（用于精确定位浮动连击文字）
  function projectBlockToScreen(blockId) {
    const entry = meshById.get(blockId);
    if (!entry || !renderer) return { x: 200, y: 240 };
    const wp = new THREE.Vector3();
    entry.group.getWorldPosition(wp);
    wp.project(camera);
    const rect = renderer.domElement.getBoundingClientRect();
    return {
      x: (wp.x * 0.5 + 0.5) * rect.width,
      y: (-wp.y * 0.5 + 0.5) * rect.height
    };
  }

  function pickBlockAtClientPos(clientX, clientY) {
    if (!renderer) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNDC, camera);
    const targets = [];
    meshById.forEach(e => {
      targets.push(e.mainMesh);
      if (e.iceMesh) targets.push(e.iceMesh);
    });
    const hits = raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;
    const id = hits[0].object.userData.blockId;
    const entry = meshById.get(id);
    return entry ? { id, x: entry.gx, y: entry.gy, z: entry.gz } : null;
  }

  function setHoverId(id) { hoveredId = id; }
  function addRotation(dx, dy) {
    targetRotY += dx * 0.0085;
    targetRotX = Math.max(-0.18, Math.min(0.45, targetRotX + dy * 0.0045));
  }
  function triggerCameraShake(power = 0.25) {
    camShake = Math.max(camShake, power);
  }

  function updateAndRender(dt) {
    animTime += dt;

    // 丝滑惯性 360° 旋转
    rotY += (targetRotY - rotY) * Math.min(1, dt * 11);
    rotX += (targetRotX - rotX) * Math.min(1, dt * 10);
    towerGroup.rotation.y = rotY;
    towerGroup.rotation.x = rotX;

    // 积木重力下落 + 落地 Q 弹挤压 + 悬停微探出 + 教学脉冲
    let landedCount = 0;
    meshById.forEach((e, id) => {
      if (e.falling) {
        e.fallVel += 28 * dt;
        e.group.position.y -= e.fallVel * dt;
        if (e.group.position.y <= e.targetPos.y) {
          e.group.position.y = e.targetPos.y;
          e.falling = false;
          e.fallVel = 0;
          e.squash = 1.0;
          landedCount++;
        }
      }

      if (e.squash > 0) {
        e.squash = Math.max(0, e.squash - dt * 6.5);
      }
      const sq = Math.sin(e.squash * Math.PI) * 0.16;
      const glowScale = e.glowing ? 1.12 + 0.06 * Math.sin(animTime * 34) : 1;
      const tutScale = id === highlightId ? 1.04 + 0.05 * Math.sin(animTime * 7) : 1;
      e.group.scale.set((1 + sq) * glowScale * tutScale, (1 - sq * 1.15) * glowScale * tutScale, (1 + sq) * glowScale * tutScale);

      // 悬停或教学高亮时优雅向外轻探出
      const wantPop = (id === hoveredId || id === highlightId) && !e.falling;
      const targetPop = wantPop ? 0.14 : 0;
      const dirX = e.gx - (W - 1) * 0.5;
      const dirZ = e.gz - (D - 1) * 0.5;
      const len = Math.hypot(dirX, dirZ) || 1;
      const tx = e.targetPos.x + (dirX / len) * targetPop;
      const tz = e.targetPos.z + (dirZ / len) * targetPop;
      e.group.position.x += (tx - e.group.position.x) * Math.min(1, dt * 14);
      e.group.position.z += (tz - e.group.position.z) * Math.min(1, dt * 14);

      if (e.mainMesh.userData.core) {
        e.mainMesh.userData.core.rotation.y += dt * 2.8;
        e.mainMesh.userData.core.rotation.x += dt * 1.6;
      }
    });

    if (landedCount > 0 && animTime > 0.7) {
      window.SC.Audio.thud(landedCount);
    }

    // 飞往托盘的积木
    for (let i = flyingBlocks.length - 1; i >= 0; i--) {
      const f = flyingBlocks[i];
      f.t += dt / f.dur;
      const p = Math.min(1, f.t);
      const ease = 1 - Math.pow(1 - p, 2.2);
      const inv = 1 - ease;
      f.mesh.position.set(
        inv * inv * f.start.x + 2 * inv * ease * f.mid.x + ease * ease * f.end.x,
        inv * inv * f.start.y + 2 * inv * ease * f.mid.y + ease * ease * f.end.y,
        inv * inv * f.start.z + 2 * inv * ease * f.mid.z + ease * ease * f.end.z
      );
      const s = 1 - p * 0.55;
      f.mesh.scale.set(s, s, s);
      f.mesh.rotation.x += dt * 7;
      f.mesh.rotation.y += dt * 9;
      if (f.t >= 1) {
        scene.remove(f.mesh);
        flyingBlocks.splice(i, 1);
      }
    }

    // 3D 爆炸碎块物理弹跳滚落台面！
    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        scene.remove(s.mesh);
        shards.splice(i, 1);
        continue;
      }
      s.vy -= 18 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.rotation.x += s.rx * dt;
      s.mesh.rotation.y += s.ry * dt;

      // 在转盘台面高度弹跳！
      if (s.mesh.position.y < 0.12) {
        s.mesh.position.y = 0.12;
        s.vy = Math.abs(s.vy) * 0.48;
        s.vx *= 0.82;
        s.vz *= 0.82;
      }
      const fade = Math.max(0.01, 1 - Math.pow(s.life / s.maxLife, 2.5));
      s.mesh.scale.setScalar(fade);
    }

    // 3D 冲击波扩散
    for (let i = shockRings.length - 1; i >= 0; i--) {
      const r = shockRings[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        scene.remove(r.mesh);
        shockRings.splice(i, 1);
        continue;
      }
      const p = r.life / r.maxLife;
      r.mesh.scale.setScalar(1 + p * 5.2);
      r.mesh.material.opacity = (1 - p) * 0.85;
    }

    // 镜头微震
    if (camShake > 0) {
      camShake = Math.max(0, camShake - dt * 1.4);
      camera.position.x = (Math.random() - 0.5) * camShake;
    } else {
      camera.position.x = 0;
    }

    renderer.render(scene, camera);
  }

  return {
    init,
    applyTheme,
    buildTower,
    animatePullOut,
    markClusterGlowing,
    explodeBlocks,
    shatterIce,
    syncFallTargets,
    projectBlockToScreen,
    pickBlockAtClientPos,
    setHoverId,
    addRotation,
    triggerCameraShake,
    updateAndRender
  };
})();
