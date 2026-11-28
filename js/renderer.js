/**
 * 折光匣 Prism Spin - 高精度 Canvas 2D 多层光影渲染引擎
 * 支持三大市场独立视觉质感（国风温润琉璃玉 / 京都半透明寒天和菓子 / 欧美多面体切割宝石）
 */
window.PS = window.PS || {};

window.PS.Renderer = (() => {
  // 预绘制微小环境浮尘
  const ambientMotes = Array.from({ length: 28 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: 1 + Math.random() * 2.2,
    vy: 0.008 + Math.random() * 0.018,
    phase: Math.random() * Math.PI * 2
  }));

  function getLayout(width, height, ringsCount) {
    const cx = width * 0.5;
    const cy = height * 0.53;
    const maxRadius = Math.min(width * 0.425, height * 0.435);
    const hubRadius = ringsCount === 2 ? maxRadius * 0.25 : maxRadius * 0.21;
    const outerPadding = maxRadius * 0.075;
    const usableBand = maxRadius - outerPadding - hubRadius;
    const ringWidth = usableBand / ringsCount;

    const ringRadii = [];
    for (let r = 0; r < ringsCount; r++) {
      ringRadii.push(hubRadius + ringWidth * (r + 0.5));
    }
    const gemRadius = Math.min(ringWidth * 0.37, (2 * Math.PI * ringRadii[0]) / 16.5);

    return { cx, cy, maxRadius, hubRadius, ringWidth, ringRadii, gemRadius: Math.max(14, Math.min(25, gemRadius)) };
  }

  function getSlotPos(layout, r, s, sectors, ringAngleOffset = 0) {
    const step = (Math.PI * 2) / sectors;
    const angle = -Math.PI / 2 + s * step + ringAngleOffset;
    const radius = layout.ringRadii[r];
    return {
      x: layout.cx + Math.cos(angle) * radius,
      y: layout.cy + Math.sin(angle) * radius,
      angle,
      radius
    };
  }

  function drawAmbientMotes(ctx, width, height, theme, time) {
    ctx.save();
    ambientMotes.forEach(m => {
      const y = (m.y - time * m.vy) % 1;
      const py = (y < 0 ? y + 1 : y) * height;
      const px = m.x * width + Math.sin(time * 0.9 + m.phase) * 14;
      const alpha = 0.18 + 0.28 * (0.5 + 0.5 * Math.sin(time * 2.1 + m.phase));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = theme.palette.accentStrong;
      ctx.beginPath();
      ctx.arc(px, py, m.r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  function drawWheelBase(ctx, layout, state, theme, time) {
    const { cx, cy, maxRadius, hubRadius, ringWidth, ringRadii } = layout;
    const p = theme.palette;
    const rings = state.rings;
    const sectors = state.sectors;

    ctx.save();

    // 底部柔和环境光晕
    const aura = ctx.createRadialGradient(cx, cy, maxRadius * 0.3, cx, cy, maxRadius * 1.16);
    aura.addColorStop(0, p.accentGlow);
    aura.addColorStop(0.75, 'rgba(0,0,0,0.22)');
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, maxRadius * 1.16, 0, Math.PI * 2);
    ctx.fill();

    // 魔盘外框投影
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = p.wheelOuter;
    ctx.beginPath();
    ctx.arc(cx, cy, maxRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 精致外金属镶边（紫檀鎏金 / 漆器金缘 / 古铜星盘）
    const rimGrad = ctx.createLinearGradient(cx - maxRadius, cy - maxRadius, cx + maxRadius, cy + maxRadius);
    rimGrad.addColorStop(0, p.wheelMetalLight);
    rimGrad.addColorStop(0.28, p.wheelMetal);
    rimGrad.addColorStop(0.55, p.wheelMetalDark);
    rimGrad.addColorStop(0.82, p.wheelMetal);
    rimGrad.addColorStop(1, p.wheelMetalLight);

    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.arc(cx, cy, maxRadius - 3.2, 0, Math.PI * 2);
    ctx.stroke();

    // 扇区外框精准指针刻度（帮助玩家直觉对齐光轴！）
    const step = (Math.PI * 2) / sectors;
    for (let s = 0; s < sectors; s++) {
      const ang = -Math.PI / 2 + s * step;
      const x1 = cx + Math.cos(ang) * (maxRadius - 9);
      const y1 = cy + Math.sin(ang) * (maxRadius - 9);
      const x2 = cx + Math.cos(ang) * (maxRadius - 2);
      const y2 = cy + Math.sin(ang) * (maxRadius - 2);
      ctx.strokeStyle = p.wheelMetalLight;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // 细微径向对准导引星线
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * hubRadius, cy + Math.sin(ang) * hubRadius);
      ctx.lineTo(cx + Math.cos(ang) * (maxRadius - 10), cy + Math.sin(ang) * (maxRadius - 10));
      ctx.stroke();
    }

    // 逐环绘制独立旋转轨道（从外到内，呈现立体阶梯感）
    for (let r = rings - 1; r >= 0; r--) {
      const outerR = hubRadius + ringWidth * (r + 1);
      const innerR = hubRadius + ringWidth * r;
      const isDragging = state.dragRing === r;
      const isHintRing = state.hint && state.hint.ring === r;
      const ringAngle = state.ringAngles[r] || 0;

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, outerR - 1.5, 0, Math.PI * 2);
      ctx.arc(cx, cy, innerR + 1.5, 0, Math.PI * 2, true);
      ctx.fillStyle = p.ringTrack[r % p.ringTrack.length];
      ctx.fill();

      // 拖拽或提示高亮环轨边缘
      if (isDragging || isHintRing) {
        const pulse = isHintRing ? 0.55 + 0.45 * Math.sin(time * 6) : 0.95;
        ctx.strokeStyle = isHintRing ? p.accentStrong : p.accent;
        ctx.globalAlpha = pulse;
        ctx.lineWidth = isDragging ? 3 : 2.6;
        ctx.shadowColor = p.accent;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(cx, cy, outerR - 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, innerR + 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.shadowBlur = 0;
      } else {
        // 常规环间金丝分隔线
        ctx.strokeStyle = 'rgba(255, 230, 175, 0.22)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, outerR - 1.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 随环转动的细密齿轮刻度 & 槽位凹坑
      ctx.translate(cx, cy);
      ctx.rotate(ringAngle);

      for (let s = 0; s < sectors; s++) {
        const ang = -Math.PI / 2 + s * step;
        const gx = Math.cos(ang) * ringRadii[r];
        const gy = Math.sin(ang) * ringRadii[r];

        // 凹陷晶槽底座
        ctx.beginPath();
        ctx.arc(gx, gy, layout.gemRadius * 0.92, 0, Math.PI * 2);
        ctx.fillStyle = p.slotWell;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 236, 195, 0.14)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // 扇区之间的小雕花铆钉，旋转时极有机械质感
        const midAng = ang + step * 0.5;
        const rx = Math.cos(midAng) * ringRadii[r];
        const ry = Math.sin(midAng) * ringRadii[r];
        ctx.fillStyle = 'rgba(255, 224, 160, 0.25)';
        ctx.beginPath();
        ctx.arc(rx, ry, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    // 盘心法阵 / 琉璃心徽（随通关进度旋转充能）
    ctx.save();
    ctx.translate(cx, cy);

    const hubGrad = ctx.createRadialGradient(-hubRadius * 0.25, -hubRadius * 0.25, 2, 0, 0, hubRadius);
    hubGrad.addColorStop(0, p.wheelMetalLight);
    hubGrad.addColorStop(0.25, p.centerHub);
    hubGrad.addColorStop(1, '#090c18');
    ctx.fillStyle = hubGrad;
    ctx.beginPath();
    ctx.arc(0, 0, hubRadius - 1, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = p.wheelMetal;
    ctx.lineWidth = 3;
    ctx.stroke();

    // 进度圆弧
    const progress = state.totalGems > 0 ? state.clearedGems / state.totalGems : 0;
    ctx.strokeStyle = p.accentStrong;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.shadowColor = p.accent;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(0, 0, hubRadius - 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 盘心旋转星芒/莲花饰纹
    ctx.rotate(time * 0.35);
    ctx.strokeStyle = 'rgba(255, 235, 180, 0.36)';
    ctx.lineWidth = 1.4;
    const petals = theme.id === 'cn' ? 8 : theme.id === 'jp' ? 5 : 6;
    for (let i = 0; i < petals; i++) {
      const a = (Math.PI * 2 * i) / petals;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * (hubRadius * 0.56), Math.sin(a) * (hubRadius * 0.56));
      ctx.stroke();
    }

    // 中心百分比文本
    ctx.rotate(-time * 0.35);
    ctx.fillStyle = p.textPrimary;
    ctx.font = `800 ${Math.max(12, Math.round(hubRadius * 0.36))}px ${theme.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${Math.round(progress * 100)}%`, 0, 1);

    ctx.restore();
    ctx.restore();
  }

  // 绘制实时共振贯通光束预览（玩家一对齐立刻亮起，多巴胺预告！）
  function drawResonancePreviews(ctx, layout, state, theme, time) {
    if (!state.activeRays || state.activeRays.length === 0) return;

    state.activeRays.forEach(ray => {
      if (ray.gems.length < 2) return; // 2连及以上才拉起震撼能量连线
      const colorObj = ray.color >= 0 ? theme.colors[ray.color] : { hex: '#ffe169', light: '#ffffff' };
      const pulse = 0.65 + 0.35 * Math.sin(time * 7);

      const pts = ray.pathNodes.map(node =>
        getSlotPos(layout, node.r, node.s, state.sectors, state.ringAngles[node.r] || 0)
      );

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // 外围脉冲能量光带
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);

      ctx.strokeStyle = colorObj.hex;
      ctx.globalAlpha = 0.45 * pulse;
      ctx.lineWidth = 14;
      ctx.shadowColor = colorObj.hex;
      ctx.shadowBlur = 20;
      ctx.stroke();

      // 核心流动光弦
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.2;
      ctx.setLineDash([8, 8]);
      ctx.lineDashOffset = -time * 48;
      ctx.stroke();
      ctx.setLineDash([]);

      // 在光束最外端绘制醒目「x2 / x3」徽章
      const outerPt = pts[0];
      const badgeDist = layout.gemRadius + 13;
      const bx = outerPt.x + Math.cos(outerPt.angle) * badgeDist;
      const by = outerPt.y + Math.sin(outerPt.angle) * badgeDist;

      ctx.shadowColor = colorObj.hex;
      ctx.shadowBlur = 10;
      ctx.fillStyle = colorObj.hex;
      ctx.beginPath();
      ctx.roundRect(bx - 18, by - 11, 36, 22, 11);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 12px "Inter", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ray.hasRefract ? `⚡x${ray.gems.length}` : `x${ray.gems.length}`, bx, by + 0.5);

      ctx.restore();
    });
  }

  // 色盲友好精致微纹章
  function drawInnerSymbol(ctx, symbol, rad, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.55;
    const k = rad * 0.34;
    ctx.beginPath();
    if (symbol === 'sun') {
      ctx.arc(0, 0, k * 0.65, 0, Math.PI * 2);
      ctx.stroke();
    } else if (symbol === 'leaf') {
      ctx.moveTo(0, -k);
      ctx.quadraticCurveTo(k, 0, 0, k);
      ctx.quadraticCurveTo(-k, 0, 0, -k);
      ctx.stroke();
    } else if (symbol === 'wave') {
      ctx.moveTo(-k, 0);
      ctx.quadraticCurveTo(-k * 0.5, -k * 0.8, 0, 0);
      ctx.quadraticCurveTo(k * 0.5, k * 0.8, k, 0);
      ctx.stroke();
    } else if (symbol === 'lotus') {
      ctx.moveTo(0, -k);
      ctx.lineTo(k * 0.85, k * 0.55);
      ctx.lineTo(-k * 0.85, k * 0.55);
      ctx.closePath();
      ctx.stroke();
    } else if (symbol === 'blossom') {
      for (let i = 0; i < 4; i++) {
        const a = (Math.PI / 2) * i;
        ctx.moveTo(0, 0);
        ctx.arc(Math.cos(a) * k * 0.48, Math.sin(a) * k * 0.48, k * 0.32, 0, Math.PI * 2);
      }
      ctx.fill();
    } else {
      ctx.rect(-k * 0.65, -k * 0.65, k * 1.3, k * 1.3);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 绘制单个晶核（按 CN琉璃玉 / JP和菓子 / US切面宝石 差异化精绘）
  function drawGem(ctx, x, y, rad, cell, isExposed, isInChain, isOrderMatch, theme, time) {
    ctx.save();
    ctx.translate(x, y);

    const style = theme.gemStyle;
    const isWild = cell.type === 'wild';
    const colorObj = isWild
      ? { hex: '#ffd84d', light: '#fff9d6', dark: '#a36800', glow: 'rgba(255, 216, 77, 0.85)', symbol: 'sun' }
      : theme.colors[cell.color];

    // 轻微呼吸放大（若匹配当前顶部订单或处于共振链中）
    let scale = 1;
    if (isInChain) {
      scale = 1.07 + 0.04 * Math.sin(time * 8);
    } else if (isExposed && isOrderMatch) {
      scale = 1.03 + 0.025 * Math.sin(time * 5);
    } else if (!isExposed) {
      scale = 0.94;
    }
    ctx.scale(scale, scale);

    // 底部柔和阴影
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.arc(0, 3.5, rad * 0.96, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 可点击/可共振外发光环
    if (isExposed && !cell.frozen) {
      ctx.save();
      ctx.shadowColor = colorObj.hex;
      ctx.shadowBlur = isInChain ? 20 : isOrderMatch ? 14 : 6;
      ctx.strokeStyle = isInChain ? '#ffffff' : isOrderMatch ? colorObj.light : 'rgba(255,255,255,0.38)';
      ctx.lineWidth = isInChain ? 2.6 : isOrderMatch ? 2 : 1.1;
      ctx.beginPath();
      ctx.arc(0, 0, rad + 2.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (!isExposed) {
      ctx.filter = 'brightness(0.66) saturate(0.82)';
    }

    if (style === 'crystal') {
      // === 欧美奇幻：多面体璀璨切割宝石 ===
      const sides = 8;
      const drawPoly = (rScale) => {
        ctx.beginPath();
        for (let i = 0; i < sides; i++) {
          const a = (Math.PI * 2 * i) / sides - Math.PI / 8;
          const px = Math.cos(a) * rad * rScale;
          const py = Math.sin(a) * rad * rScale;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      };

      const grad = ctx.createLinearGradient(-rad, -rad, rad, rad);
      grad.addColorStop(0, colorObj.light);
      grad.addColorStop(0.45, colorObj.hex);
      grad.addColorStop(1, colorObj.dark);
      drawPoly(1.0);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // 内切面（台面 Table）
      drawPoly(0.58);
      const innerGrad = ctx.createRadialGradient(-rad * 0.15, -rad * 0.2, 1, 0, 0, rad * 0.6);
      innerGrad.addColorStop(0, '#ffffff');
      innerGrad.addColorStop(0.35, colorObj.light);
      innerGrad.addColorStop(1, colorObj.hex);
      ctx.fillStyle = innerGrad;
      ctx.fill();

      // 切割棱线
      ctx.strokeStyle = 'rgba(255,255,255,0.42)';
      ctx.lineWidth = 1;
      for (let i = 0; i < sides; i++) {
        const a = (Math.PI * 2 * i) / sides - Math.PI / 8;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * rad * 0.58, Math.sin(a) * rad * 0.58);
        ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        ctx.stroke();
      }
      drawInnerSymbol(ctx, colorObj.symbol, rad, '#ffffff');
    } else if (style === 'wagashi') {
      // === 日本京都：半透明寒天和菓子玉 + 金箔微光 ===
      const bodyGrad = ctx.createRadialGradient(-rad * 0.3, -rad * 0.32, rad * 0.1, 0, 0, rad);
      bodyGrad.addColorStop(0, '#ffffff');
      bodyGrad.addColorStop(0.28, colorObj.light);
      bodyGrad.addColorStop(0.75, colorObj.hex);
      bodyGrad.addColorStop(1, colorObj.dark);

      // 柔和的梅花/圆润菓子轮廓
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.fillStyle = bodyGrad;
      ctx.fill();

      // 和菓子细腻旋纹
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 5; i++) {
        const a = (Math.PI * 2 * i) / 5;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(
          Math.cos(a + 0.3) * rad * 0.55,
          Math.sin(a + 0.3) * rad * 0.55,
          Math.cos(a) * rad * 0.9,
          Math.sin(a) * rad * 0.9
        );
        ctx.stroke();
      }

      // 顶部一小片精致金箔点缀
      ctx.fillStyle = '#ffdf78';
      ctx.beginPath();
      ctx.ellipse(-rad * 0.12, -rad * 0.18, rad * 0.16, rad * 0.1, -0.4, 0, Math.PI * 2);
      ctx.fill();

      // 晶莹果冻反光月牙
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.beginPath();
      ctx.ellipse(-rad * 0.36, -rad * 0.38, rad * 0.24, rad * 0.12, -0.7, 0, Math.PI * 2);
      ctx.fill();
      drawInnerSymbol(ctx, colorObj.symbol, rad, '#fff8ea');
    } else {
      // === 中国国潮：温润次表面散射琉璃玉珠 + 鎏金细圈 ===
      // 鎏金外托
      ctx.beginPath();
      ctx.arc(0, 0, rad * 1.02, 0, Math.PI * 2);
      ctx.fillStyle = '#d9a44b';
      ctx.fill();

      // 温润琉璃珠体
      const jadeGrad = ctx.createRadialGradient(-rad * 0.28, -rad * 0.28, rad * 0.08, 0, 0, rad * 0.92);
      jadeGrad.addColorStop(0, '#ffffff');
      jadeGrad.addColorStop(0.22, colorObj.light);
      jadeGrad.addColorStop(0.68, colorObj.hex);
      jadeGrad.addColorStop(1, colorObj.dark);

      ctx.beginPath();
      ctx.arc(0, 0, rad * 0.91, 0, Math.PI * 2);
      ctx.fillStyle = jadeGrad;
      ctx.fill();

      // 底部透光次表面反光
      const subGrad = ctx.createRadialGradient(rad * 0.25, rad * 0.35, 1, rad * 0.2, rad * 0.3, rad * 0.6);
      subGrad.addColorStop(0, colorObj.light);
      subGrad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = subGrad;
      ctx.beginPath();
      ctx.arc(0, 0, rad * 0.88, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // 精致玉质镜面高光
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.ellipse(-rad * 0.32, -rad * 0.34, rad * 0.26, rad * 0.13, -0.65, 0, Math.PI * 2);
      ctx.fill();

      drawInnerSymbol(ctx, colorObj.symbol, rad, '#fff8dc');
    }

    // 万能鎏金星核专属旋转光芒
    if (isWild) {
      ctx.filter = 'none';
      ctx.save();
      ctx.rotate(time * 2.2);
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#ffe47a';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const rLen = i % 2 === 0 ? rad * 0.72 : rad * 0.26;
        const a = (Math.PI * i) / 4;
        const px = Math.cos(a) * rLen;
        const py = Math.sin(a) * rLen;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 冰封晶壳叠加
    if (cell.frozen) {
      ctx.filter = 'none';
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 * i) / 6 - Math.PI / 6;
        const px = Math.cos(a) * (rad * 1.08);
        const py = Math.sin(a) * (rad * 1.08);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();

      const iceGrad = ctx.createLinearGradient(-rad, -rad, rad, rad);
      iceGrad.addColorStop(0, 'rgba(225, 250, 255, 0.72)');
      iceGrad.addColorStop(0.5, 'rgba(120, 215, 255, 0.38)');
      iceGrad.addColorStop(1, 'rgba(40, 145, 210, 0.62)');
      ctx.fillStyle = iceGrad;
      ctx.fill();
      ctx.strokeStyle = '#d4f6ff';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // 冰裂纹
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-rad * 0.5, -rad * 0.2);
      ctx.lineTo(0, rad * 0.15);
      ctx.lineTo(rad * 0.45, -rad * 0.35);
      ctx.moveTo(0, rad * 0.15);
      ctx.lineTo(-rad * 0.15, rad * 0.55);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  // 绘制核心原创机关：折光棱镜（Prism Refractor）
  function drawPrism(ctx, x, y, angle, rad, dir, isActive, time) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + Math.PI / 2); // 使本地坐标的 "下方(+Y)" 指向盘心，"右(+X)" 指向顺时针方向

    const pulse = isActive ? 1.08 + 0.06 * Math.sin(time * 9) : 1;
    ctx.scale(pulse, pulse);

    // 虹彩菱形底座
    ctx.shadowColor = isActive ? '#38e8ff' : '#a8e6ff';
    ctx.shadowBlur = isActive ? 22 : 10;

    ctx.beginPath();
    ctx.moveTo(0, -rad * 1.05);
    ctx.lineTo(rad * 0.92, 0);
    ctx.lineTo(0, rad * 1.05);
    ctx.lineTo(-rad * 0.92, 0);
    ctx.closePath();

    const grad = ctx.createLinearGradient(-rad, -rad, rad, rad);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.32, '#8ef0ff');
    grad.addColorStop(0.68, '#d49eff');
    grad.addColorStop(1, '#58c9ff');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 内部折光方向箭头（从外向内射入，向 dir 方向偏转 1 格！）
    ctx.strokeStyle = '#0c1c36';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -rad * 0.48);
    ctx.lineTo(0, 0);
    ctx.lineTo(dir * rad * 0.45, rad * 0.36);
    ctx.stroke();

    // 箭头尖端
    const tipX = dir * rad * 0.45;
    const tipY = rad * 0.36;
    ctx.fillStyle = '#0c1c36';
    ctx.beginPath();
    ctx.arc(tipX, tipY, 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // 绘制第 1 关和提示手势引导
  function drawTutorialOverlay(ctx, layout, state, theme, time) {
    if (!state.hint && state.tutorialStep !== 'spin') return;
    const targetRing = state.hint ? state.hint.ring : state.rings - 1;
    const dir = state.hint ? state.hint.dir : -1;
    const r = layout.ringRadii[targetRing];

    ctx.save();
    const startAng = -Math.PI / 2 + 0.15;
    const sweep = dir * 0.72;
    const prog = (time * 1.15) % 1;
    const curAng = startAng + sweep * prog;

    // 引导弧线
    ctx.strokeStyle = theme.palette.accentStrong;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.78;
    ctx.shadowColor = theme.palette.accent;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(layout.cx, layout.cy, r, startAng, startAng + sweep, dir < 0);
    ctx.stroke();

    // 滑动脉冲光指点
    const fx = layout.cx + Math.cos(curAng) * r;
    const fy = layout.cy + Math.sin(curAng) * r;
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(fx, fy, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = theme.palette.accentStrong;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(fx, fy, 13 + Math.sin(time * 8) * 3, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  function render(ctx, width, height, state, theme, time) {
    ctx.clearRect(0, 0, width, height);

    const shake = window.PS.VFX.getShakeOffset();
    ctx.save();
    ctx.translate(shake.x, shake.y);

    drawAmbientMotes(ctx, width, height, theme, time);

    const layout = getLayout(width, height, state.rings);
    drawWheelBase(ctx, layout, state, theme, time);

    // 建立可采集与共振链快速查找表
    const exposedSet = new Set();
    const chainSet = new Set();
    const activePrismSet = new Set();
    const activeOrderColors = new Set(state.activeOrders.filter(Boolean).map(o => o.color));

    (state.activeRays || []).forEach(ray => {
      ray.gems.forEach(g => {
        exposedSet.add(`${g.r},${g.s}`);
        if (ray.gems.length >= 2) chainSet.add(`${g.r},${g.s}`);
      });
      ray.prisms.forEach(pr => activePrismSet.add(`${pr.r},${pr.s}`));
    });

    // 先画共振光束预览在晶核下层，光效更融合
    drawResonancePreviews(ctx, layout, state, theme, time);

    // 绘制所有晶核与折光棱镜
    for (let r = 0; r < state.rings; r++) {
      const ringAng = state.ringAngles[r] || 0;
      for (let s = 0; s < state.sectors; s++) {
        const cell = state.grid[r][s];
        if (!cell) continue;
        const pos = getSlotPos(layout, r, s, state.sectors, ringAng);
        const key = `${r},${s}`;

        if (cell.type === 'prism') {
          drawPrism(ctx, pos.x, pos.y, pos.angle, layout.gemRadius * 0.94, cell.dir, activePrismSet.has(key), time);
        } else {
          const isExposed = exposedSet.has(key);
          const isInChain = chainSet.has(key);
          const isOrderMatch = cell.type === 'wild' || activeOrderColors.has(cell.color);
          drawGem(ctx, pos.x, pos.y, layout.gemRadius, cell, isExposed, isInChain, isOrderMatch, theme, time);
        }
      }
    }

    // 绘制指引动画
    if (state.hint && state.hint.type === 'spin') {
      drawTutorialOverlay(ctx, layout, state, theme, time);
    } else if (state.hint && state.hint.type === 'tap') {
      const pos = getSlotPos(layout, state.hint.r, state.hint.s, state.sectors, state.ringAngles[state.hint.r] || 0);
      ctx.save();
      const pulse = 1 + 0.18 * Math.sin(time * 9);
      ctx.strokeStyle = theme.palette.accentStrong;
      ctx.lineWidth = 3.5;
      ctx.shadowColor = theme.palette.accentStrong;
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, layout.gemRadius * 1.25 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 渲染所有上层电影级粒子与光束特效
    window.PS.VFX.render(ctx);

    ctx.restore();
    return layout;
  }

  return { getLayout, getSlotPos, render };
})();
