/**
 * 啵啵弹珠铺 Bounce Peel - 高明度 3D 盲盒玩具物理渲染引擎
 * 渲染：奶油亚克力立体箱、18 张高清 3D 透明精灵、Q弹挤压形变、2次反射瞄准轨、果冻大炮与彩虹能量弧
 */
window.PS = window.PS || {};

window.PS.Renderer = (() => {
  const spriteCache = new Map();

  function getSprite(src) {
    if (!src) return null;
    if (spriteCache.has(src)) return spriteCache.get(src);
    const img = new Image();
    img.src = src;
    spriteCache.set(src, img);
    return img;
  }

  function preloadThemeSprites(theme) {
    theme.items.forEach(it => getSprite(it.sprite));
    if (theme.mascotSprite) getSprite(theme.mascotSprite);
  }

  // 计算画布内亚克力箱与果冻大炮精确几何
  function getLayout(width, height) {
    const padX = 12;
    const topY = 8;
    const cannonZoneH = 74;
    const boxX = padX;
    const boxY = topY;
    const boxW = width - padX * 2;
    const boxH = Math.max(240, height - topY - cannonZoneH);
    const cannonX = width * 0.5;
    const cannonY = boxY + boxH + 34;
    return {
      boxX, boxY, boxW, boxH,
      boxRight: boxX + boxW,
      boxBottom: boxY + boxH,
      cannonX, cannonY
    };
  }

  // 绘制明亮通透的 3D 亚克力娃娃机玻璃箱
  function drawGlassBox(ctx, layout, theme, time, boxShakeX, boxShakeY) {
    const { boxX, boxY, boxW, boxH } = layout;
    const p = theme.palette;

    ctx.save();
    ctx.translate(boxShakeX, boxShakeY);

    // 外部柔和投影
    ctx.save();
    ctx.shadowColor = 'rgba(84, 52, 40, 0.16)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 24);
    const bgGrad = ctx.createLinearGradient(boxX, boxY, boxX, boxY + boxH);
    bgGrad.addColorStop(0, p.boxBgTop);
    bgGrad.addColorStop(1, p.boxBgBot);
    ctx.fillStyle = bgGrad;
    ctx.fill();
    ctx.restore();

    // 箱内淡淡的圆点糖果底纹
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(boxX + 2, boxY + 2, boxW - 4, boxH - 4, 22);
    ctx.clip();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
    for (let gx = boxX + 20; gx < boxX + boxW; gx += 32) {
      for (let gy = boxY + 20; gy < boxY + boxH; gy += 32) {
        ctx.beginPath();
        ctx.arc(gx, gy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 斜向晶莹玻璃高光带
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.moveTo(boxX + 26, boxY);
    ctx.lineTo(boxX + 82, boxY);
    ctx.lineTo(boxX + 18, boxY + boxH);
    ctx.lineTo(boxX - 20, boxY + boxH);
    ctx.closePath();
    ctx.fill();

    // 发射红线提示（箱底微微发光）
    const botGlow = ctx.createLinearGradient(boxX, boxY + boxH - 36, boxX, boxY + boxH);
    botGlow.addColorStop(0, 'rgba(255,255,255,0)');
    botGlow.addColorStop(1, 'rgba(255, 196, 130, 0.16)');
    ctx.fillStyle = botGlow;
    ctx.fillRect(boxX, boxY + boxH - 36, boxW, 36);

    ctx.restore();

    // 立体白色奶油粗描边 + 外层细高光
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 24);
    ctx.stroke();

    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 172, 130, 0.35)';
    ctx.beginPath();
    ctx.roundRect(boxX - 2, boxY - 2, boxW + 4, boxH + 4, 26);
    ctx.stroke();

    ctx.restore();
  }

  // 绘制一只饱满 Q 弹的 3D 盲盒玩具球
  function drawToy(ctx, toy, item, isWanted, isAimLocked, time) {
    const img = getSprite(item.sprite);
    ctx.save();
    ctx.translate(toy.x, toy.y);

    // 1. 柔和接触投影
    ctx.fillStyle = 'rgba(85, 52, 38, 0.16)';
    ctx.beginPath();
    ctx.ellipse(0, toy.r * 0.86, toy.r * 0.78, toy.r * 0.25, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. 匹配顶部订单时的金光呼吸提示（一眼锁定目标！）
    if (isWanted) {
      const pulse = 0.7 + 0.3 * Math.sin(time * 6 + toy.id);
      ctx.save();
      ctx.strokeStyle = item.color;
      ctx.globalAlpha = 0.55 * pulse;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, toy.r + 3.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 3. 应用 Q 弹物理挤压形变与旋转
    ctx.rotate(toy.angle);
    const lockBoost = isAimLocked ? 1.09 + 0.04 * Math.sin(time * 14) : 1;
    ctx.scale(toy.sx * lockBoost, toy.sy * lockBoost);

    // 4. 柔和通透糖果扭蛋托底球（让每款颜色区分一眼爆表！）
    const bubbleGrad = ctx.createRadialGradient(-toy.r * 0.3, -toy.r * 0.35, toy.r * 0.1, 0, 0, toy.r);
    bubbleGrad.addColorStop(0, '#ffffff');
    bubbleGrad.addColorStop(0.55, item.bg);
    bubbleGrad.addColorStop(0.88, item.ring);
    bubbleGrad.addColorStop(1, item.color);

    ctx.fillStyle = bubbleGrad;
    ctx.beginPath();
    ctx.arc(0, 0, toy.r, 0, Math.PI * 2);
    ctx.fill();

    // 干净彩色描边
    ctx.lineWidth = isAimLocked ? 3.4 : isWanted ? 2.6 : 1.8;
    ctx.strokeStyle = isAimLocked ? '#ffcf26' : isWanted ? item.color : 'rgba(255,255,255,0.92)';
    ctx.stroke();

    // 5. 高清 3D 透明精灵图（略大于泡泡内圈，呈现饱满呼之欲出的立体感！）
    if (img && img.complete && img.naturalWidth > 0) {
      const sz = toy.r * 1.92;
      ctx.drawImage(img, -sz / 2, -sz / 2, sz, sz);
    }

    // 6. 顶角水晶泡泡小高光
    ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
    ctx.beginPath();
    ctx.ellipse(-toy.r * 0.42, -toy.r * 0.46, toy.r * 0.24, toy.r * 0.12, -0.65, 0, Math.PI * 2);
    ctx.fill();

    // 7. 瞄准锁定十字星标
    if (isAimLocked) {
      ctx.rotate(-toy.angle);
      ctx.strokeStyle = '#ff5268';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, toy.r + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  // 绘制带 2 次镜面墙壁反射的彩虹瞄准虚线
  function drawAimPreview(ctx, aimTrace, isMega, theme, time) {
    if (!aimTrace || aimTrace.points.length < 2) return;
    const pts = aimTrace.points;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (isMega) {
      const grad = ctx.createLinearGradient(pts[0].x, pts[0].y, pts[pts.length - 1].x, pts[pts.length - 1].y);
      grad.addColorStop(0, '#ff4d79');
      grad.addColorStop(0.25, '#ffb703');
      grad.addColorStop(0.5, '#27c47a');
      grad.addColorStop(0.75, '#239cff');
      grad.addColorStop(1, '#a962ff');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 8;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // 流动彩色点状弹道轨迹
    ctx.strokeStyle = isMega ? '#ffffff' : theme.palette.accent;
    ctx.lineWidth = isMega ? 4.2 : 4;
    ctx.setLineDash([3, 12]);
    ctx.lineDashOffset = -time * 75;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
    ctx.setLineDash([]);

    // 终点命中指示光圈
    const end = pts[pts.length - 1];
    ctx.fillStyle = isMega ? '#ffcf26' : theme.palette.accent;
    ctx.beginPath();
    ctx.arc(end.x, end.y, 7 + Math.sin(time * 12) * 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.restore();
  }

  // 绘制高速飞行的弹珠（首撞锁频后携带同款迷你 3D 头像与剩余弹跳计数！）
  function drawBall(ctx, ball, theme, time) {
    if (!ball) return;
    const isMega = ball.isMega;
    const lockedItem = ball.lockedType >= 0 ? theme.items[ball.lockedType] : null;
    const mainColor = isMega ? '#ffcf26' : lockedItem ? lockedItem.color : theme.palette.accent;

    ctx.save();

    // 绚丽渐隐光带拖尾
    ball.trail.forEach((tr, idx) => {
      const ratio = (idx + 1) / ball.trail.length;
      ctx.save();
      ctx.globalAlpha = ratio * 0.52;
      ctx.fillStyle = isMega ? `hsl(${(time * 360 + idx * 32) % 360}, 95%, 62%)` : mainColor;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, ball.r * ratio * 0.92, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    ctx.translate(ball.x, ball.y);

    // 霓虹外光环
    ctx.shadowColor = isMega ? '#ff6b98' : mainColor;
    ctx.shadowBlur = isMega ? 24 : 16;

    const grad = ctx.createRadialGradient(-4, -4, 2, 0, 0, ball.r);
    if (isMega) {
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.35, '#ffe866');
      grad.addColorStop(0.7, '#ff4d94');
      grad.addColorStop(1, '#6b5cff');
    } else {
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.45, lockedItem ? lockedItem.ring : '#ffe599');
      grad.addColorStop(1, mainColor);
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, ball.r, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 锁频后显示小图标，或者彩虹炮显示闪亮大星星
    if (isMega) {
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('★', 0, 1);
    } else if (lockedItem) {
      const img = getSprite(lockedItem.sprite);
      if (img && img.complete && img.naturalWidth > 0) {
        const s = ball.r * 1.45;
        ctx.drawImage(img, -s / 2, -s / 2, s, s);
      }
    }

    ctx.restore();
  }

  // 绘制底部 Q 弹果冻大炮 + 彩虹 Fever 充能弧
  function drawCannon(ctx, layout, state, theme, time) {
    const { cannonX, cannonY } = layout;
    const p = theme.palette;
    const isMega = state.megaReady;
    const recoil = state.cannonRecoil || 0;

    ctx.save();
    ctx.translate(cannonX, cannonY);

    // 底座弯月形彩虹 Fever 能量弧
    const arcR = 44;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.beginPath();
    ctx.arc(0, 4, arcR, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();

    const feverRatio = isMega ? 1 : Math.min(1, state.fever / 100);
    if (feverRatio > 0.01) {
      const fGrad = ctx.createLinearGradient(-arcR, 0, arcR, 0);
      fGrad.addColorStop(0, '#ff4d79');
      fGrad.addColorStop(0.5, '#ffcf26');
      fGrad.addColorStop(1, '#23e89c');
      ctx.strokeStyle = fGrad;
      ctx.shadowColor = isMega ? '#ffcf26' : 'transparent';
      ctx.shadowBlur = isMega ? 14 : 0;
      ctx.beginPath();
      ctx.arc(0, 4, arcR, Math.PI * 1.08, Math.PI * (1.08 + 0.84 * feverRatio));
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // 旋转炮管
    ctx.save();
    ctx.rotate(state.aimAngle + Math.PI / 2);
    ctx.translate(0, recoil * 10);
    ctx.scale(1 + recoil * 0.14, 1 - recoil * 0.14);

    // 炮身投影
    ctx.shadowColor = 'rgba(60, 30, 20, 0.25)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;

    // 胖嘟嘟果冻炮管
    const barrelGrad = ctx.createLinearGradient(-16, 0, 16, 0);
    if (isMega) {
      barrelGrad.addColorStop(0, '#ff4d94');
      barrelGrad.addColorStop(0.5, '#ffe052');
      barrelGrad.addColorStop(1, '#38c7ff');
    } else {
      barrelGrad.addColorStop(0, p.cannonMain);
      barrelGrad.addColorStop(0.5, p.accentStrong);
      barrelGrad.addColorStop(1, p.cannonMain);
    }
    ctx.fillStyle = barrelGrad;
    ctx.beginPath();
    ctx.roundRect(-15, -34, 30, 36, 12);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // 炮口金色镶圈
    ctx.fillStyle = p.cannonRim;
    ctx.beginPath();
    ctx.roundRect(-18, -38, 36, 10, 5);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();

    // 圆形果冻炮座
    const baseGrad = ctx.createRadialGradient(-7, -8, 2, 0, 0, 26);
    baseGrad.addColorStop(0, '#ffffff');
    baseGrad.addColorStop(0.35, isMega ? '#ffe266' : p.cannonRim);
    baseGrad.addColorStop(1, isMega ? '#ff4d94' : p.cannonMain);
    ctx.fillStyle = baseGrad;
    ctx.beginPath();
    ctx.arc(0, 2, 23, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // 炮座中心装填球图标
    if (!state.ball) {
      const pulse = 1 + 0.1 * Math.sin(time * (isMega ? 10 : 5));
      ctx.scale(pulse, pulse);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isMega ? '🔥' : '●', 0, 2);
    }

    ctx.restore();
  }

  // 绘制 Q 弹糖果星光弹力柱（Pinball Bumper：弹珠击中加速 + 奖励弹跳与能量！）
  function drawBumpers(ctx, bumpers, theme, time) {
    if (!bumpers || bumpers.length === 0) return;
    bumpers.forEach(bp => {
      const hitPulse = 1 + (bp.hitAnim || 0) * 0.32;
      const idlePulse = 1 + 0.03 * Math.sin(time * 4 + bp.x);
      ctx.save();
      ctx.translate(bp.x, bp.y);
      ctx.scale(hitPulse * idlePulse, hitPulse * idlePulse);

      // 柔和底座阴影
      ctx.fillStyle = 'rgba(110, 62, 42, 0.16)';
      ctx.beginPath();
      ctx.arc(0, 4, bp.r + 1, 0, Math.PI * 2);
      ctx.fill();

      // 糖果外光环
      const grad = ctx.createRadialGradient(-bp.r * 0.3, -bp.r * 0.3, 2, 0, 0, bp.r);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.42, '#ffe875');
      grad.addColorStop(1, theme.palette.accentStrong);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, bp.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.lineWidth = 3.2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      // 中央发光五角星
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('★', 0, 1);

      ctx.restore();
    });
  }

  function render(ctx, width, height, state, theme, time) {
    preloadThemeSprites(theme);
    ctx.clearRect(0, 0, width, height);

    const shake = window.PS.VFX.getShakeOffset();
    const layout = getLayout(width, height);

    ctx.save();
    ctx.translate(shake.x, shake.y);

    // 1. 亚克力玻璃箱
    drawGlassBox(ctx, layout, theme, time, state.boxShakeX || 0, state.boxShakeY || 0);

    // 2. 糖果星光弹力柱
    drawBumpers(ctx, state.bumpers, theme, time);

    // 2. 活跃订单目标款式集合（高亮呼吸引导）
    const wantedSet = new Set(state.activeOrders.filter(Boolean).map(o => o.type));

    // 3. 箱内所有 3D 盲盒玩具
    ctx.save();
    ctx.translate(state.boxShakeX || 0, state.boxShakeY || 0);
    const lockedId = state.aimTrace && state.aimTrace.hitToy ? state.aimTrace.hitToy.id : -1;
    state.toys.forEach(toy => {
      const item = theme.items[toy.type];
      if (!item) return;
      drawToy(ctx, toy, item, wantedSet.has(toy.type), toy.id === lockedId, time);
    });
    ctx.restore();

    // 4. 瞄准反弹轨迹预览
    if (state.isAiming && !state.ball) {
      drawAimPreview(ctx, state.aimTrace, state.megaReady, theme, time);
    }

    // 5. 飞行中的弹珠
    drawBall(ctx, state.ball, theme, time);

    // 6. 底部果冻大炮
    drawCannon(ctx, layout, state, theme, time);

    // 7. 上层爆汁粒子、闪电连击、飞行 3D 玩具、夸张连击字、彩带
    window.PS.VFX.render(ctx);

    ctx.restore();
    return layout;
  }

  return { getLayout, getSprite, preloadThemeSprites, render };
})();
