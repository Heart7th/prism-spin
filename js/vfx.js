/**
 * 折光匣 Prism Spin - 电影级视觉特效引擎 (VFX)
 * 负责：折光激光束、棱镜星芒、贝塞尔飞行晶核、物理碎晶/破冰粒子、虹彩冲击波、浮动连击字、屏幕微震、胜利彩带
 */
window.PS = window.PS || {};

window.PS.VFX = (() => {
  const particles = [];
  const beams = [];
  const shockwaves = [];
  const floatingTexts = [];
  const flyingGems = [];
  const confetti = [];
  let shakeTime = 0;
  let shakeIntensity = 0;

  function triggerShake(intensity = 6, duration = 0.22) {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  }

  function getShakeOffset() {
    if (shakeTime <= 0) return { x: 0, y: 0 };
    const mag = shakeIntensity * (shakeTime / 0.22);
    return {
      x: (Math.random() * 2 - 1) * mag,
      y: (Math.random() * 2 - 1) * mag
    };
  }

  function spawnBurst(x, y, colorHex, count = 18, speedScale = 1) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const speed = (70 + Math.random() * 190) * speedScale;
      particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 2.2 + Math.random() * 4.2,
        color: i % 4 === 0 ? '#ffffff' : colorHex,
        alpha: 1,
        life: 0,
        maxLife: 0.42 + Math.random() * 0.32,
        shape: i % 3 === 0 ? 'diamond' : 'circle',
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 10,
        gravity: 120
      });
    }
  }

  function spawnIceShatter(x, y) {
    for (let i = 0; i < 16; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 80 + Math.random() * 180;
      particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 40,
        size: 3.5 + Math.random() * 5,
        color: i % 2 === 0 ? '#d9f7ff' : '#7dd8ff',
        alpha: 0.95,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.28,
        shape: 'shard',
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 14,
        gravity: 340
      });
    }
    spawnShockwave(x, y, '#9be8ff', 42, 0.34);
  }

  function spawnBeam(points, colorHex, glowHex) {
    beams.push({
      points,
      color: colorHex,
      glow: glowHex,
      life: 0,
      maxLife: 0.46
    });
    // 在每个折点喷洒星芒
    points.forEach((pt, idx) => {
      spawnBurst(pt.x, pt.y, colorHex, idx === 0 ? 14 : 18, 1.15);
      spawnShockwave(pt.x, pt.y, colorHex, 36 + idx * 8, 0.35);
    });
  }

  function spawnShockwave(x, y, colorHex, maxRadius = 60, maxLife = 0.4) {
    shockwaves.push({
      x, y,
      color: colorHex,
      radius: 8,
      maxRadius,
      life: 0,
      maxLife
    });
  }

  function spawnFloatingText(x, y, text, colorHex = '#ffe794', scale = 1) {
    floatingTexts.push({
      x, y,
      text,
      color: colorHex,
      scale,
      life: 0,
      maxLife: 1.05
    });
  }

  function spawnFlyingGem(startX, startY, endX, endY, colorObj, isWild, onArrive) {
    const midX = (startX + endX) * 0.5 + (Math.random() - 0.5) * 90;
    const midY = Math.min(startY, endY) - 45 - Math.random() * 40;
    flyingGems.push({
      sx: startX, sy: startY,
      cx: midX, cy: midY,
      ex: endX, ey: endY,
      colorObj,
      isWild,
      t: 0,
      duration: 0.34,
      trail: [],
      onArrive
    });
  }

  function spawnConfetti(width, height) {
    const colors = ['#ffdf6b', '#ff5c8a', '#38e8ff', '#52f29c', '#c385ff', '#ffffff'];
    for (let i = 0; i < 75; i++) {
      confetti.push({
        x: Math.random() * width,
        y: -20 - Math.random() * height * 0.4,
        vx: (Math.random() - 0.5) * 90,
        vy: 110 + Math.random() * 160,
        w: 5 + Math.random() * 6,
        h: 8 + Math.random() * 7,
        color: colors[i % colors.length],
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        life: 0,
        maxLife: 2.6 + Math.random() * 1.4
      });
    }
  }

  function clear() {
    particles.length = 0;
    beams.length = 0;
    shockwaves.length = 0;
    floatingTexts.length = 0;
    flyingGems.length = 0;
    confetti.length = 0;
    shakeTime = 0;
    shakeIntensity = 0;
  }

  function update(dt) {
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.rot += p.vrot * dt;
      p.alpha = 1 - p.life / p.maxLife;
    }

    for (let i = beams.length - 1; i >= 0; i--) {
      const b = beams[i];
      b.life += dt;
      if (b.life >= b.maxLife) beams.splice(i, 1);
    }

    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.life += dt;
      if (sw.life >= sw.maxLife) {
        shockwaves.splice(i, 1);
        continue;
      }
      const p = sw.life / sw.maxLife;
      const ease = 1 - Math.pow(1 - p, 3);
      sw.radius = 8 + (sw.maxRadius - 8) * ease;
    }

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.life += dt;
      if (ft.life >= ft.maxLife) {
        floatingTexts.splice(i, 1);
        continue;
      }
      ft.y -= 42 * dt;
    }

    for (let i = flyingGems.length - 1; i >= 0; i--) {
      const fg = flyingGems[i];
      fg.t += dt / fg.duration;
      const p = Math.min(1, fg.t);
      const ease = 1 - Math.pow(1 - p, 2.4);
      const inv = 1 - ease;
      const x = inv * inv * fg.sx + 2 * inv * ease * fg.cx + ease * ease * fg.ex;
      const y = inv * inv * fg.sy + 2 * inv * ease * fg.cy + ease * ease * fg.ey;
      fg.x = x;
      fg.y = y;
      fg.trail.push({ x, y, alpha: 0.7 });
      if (fg.trail.length > 9) fg.trail.shift();
      fg.trail.forEach(tr => tr.alpha *= 0.84);

      if (fg.t >= 1) {
        const cb = fg.onArrive;
        const cHex = fg.isWild ? '#ffe47a' : fg.colorObj.hex;
        spawnBurst(fg.ex, fg.ey, cHex, 10, 0.7);
        flyingGems.splice(i, 1);
        if (cb) cb();
      }
    }

    for (let i = confetti.length - 1; i >= 0; i--) {
      const c = confetti[i];
      c.life += dt;
      if (c.life >= c.maxLife) {
        confetti.splice(i, 1);
        continue;
      }
      c.x += c.vx * dt + Math.sin(c.life * 5) * 28 * dt;
      c.y += c.vy * dt;
      c.rot += c.vrot * dt;
    }
  }

  function render(ctx) {
    ctx.save();

    // 1. 虹彩冲击波
    shockwaves.forEach(sw => {
      const alpha = Math.max(0, 1 - sw.life / sw.maxLife);
      ctx.save();
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = 3.5 * alpha + 1;
      ctx.shadowColor = sw.color;
      ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.restore();
    });

    // 2. 折光激光束
    beams.forEach(b => {
      const p = b.life / b.maxLife;
      const alpha = p < 0.2 ? p / 0.2 : Math.pow(1 - (p - 0.2) / 0.8, 1.5);
      const width = (1 - p * 0.55) * 14;
      if (b.points.length < 2) return;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const tracePath = () => {
        ctx.beginPath();
        ctx.moveTo(b.points[0].x, b.points[0].y);
        for (let i = 1; i < b.points.length; i++) {
          ctx.lineTo(b.points[i].x, b.points[i].y);
        }
      };

      // 外层辉光
      ctx.globalAlpha = alpha * 0.5;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = width * 2.1;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 26;
      tracePath();
      ctx.stroke();

      // 中层主体
      ctx.globalAlpha = alpha * 0.9;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = width;
      tracePath();
      ctx.stroke();

      // 纯白高能核心
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2, width * 0.38);
      ctx.shadowBlur = 8;
      tracePath();
      ctx.stroke();

      ctx.restore();
    });

    // 3. 粒子
    particles.forEach(p => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 8;

      if (p.shape === 'diamond') {
        ctx.beginPath();
        ctx.moveTo(0, -p.size * 1.4);
        ctx.lineTo(p.size * 0.8, 0);
        ctx.lineTo(0, p.size * 1.4);
        ctx.lineTo(-p.size * 0.8, 0);
        ctx.closePath();
        ctx.fill();
      } else if (p.shape === 'shard') {
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.lineTo(p.size * 0.9, p.size * 0.6);
        ctx.lineTo(-p.size * 0.7, p.size * 0.8);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    // 4. 飞行流光晶核
    flyingGems.forEach(fg => {
      const hex = fg.isWild ? '#ffe169' : fg.colorObj.hex;
      const light = fg.isWild ? '#ffffff' : fg.colorObj.light;

      // 拖尾
      fg.trail.forEach((tr, idx) => {
        ctx.save();
        ctx.globalAlpha = tr.alpha * 0.6;
        ctx.fillStyle = hex;
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, 3 + idx * 1.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // 主光球
      ctx.save();
      ctx.shadowColor = hex;
      ctx.shadowBlur = 18;
      const grad = ctx.createRadialGradient(fg.x - 4, fg.y - 4, 2, fg.x, fg.y, 16);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.35, light);
      grad.addColorStop(1, hex);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(fg.x, fg.y, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // 5. 浮动连击文字
    floatingTexts.forEach(ft => {
      const p = ft.life / ft.maxLife;
      const pop = p < 0.16 ? 0.6 + (p / 0.16) * 0.58 : p < 0.3 ? 1.18 - ((p - 0.16) / 0.14) * 0.18 : 1;
      const alpha = p > 0.65 ? Math.max(0, 1 - (p - 0.65) / 0.35) : 1;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(ft.x, ft.y);
      ctx.scale(pop * ft.scale, pop * ft.scale);
      ctx.font = '900 20px "PingFang SC", "Inter", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(10, 12, 24, 0.85)';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.color;
      ctx.shadowColor = ft.color;
      ctx.shadowBlur = 12;
      ctx.fillText(ft.text, 0, 0);
      ctx.restore();
    });

    // 6. 彩带
    confetti.forEach(c => {
      const alpha = Math.min(1, (c.maxLife - c.life) * 1.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h * Math.abs(Math.cos(c.life * 6)));
      ctx.restore();
    });

    ctx.restore();
  }

  return {
    triggerShake, getShakeOffset,
    spawnBurst, spawnIceShatter, spawnBeam,
    spawnShockwave, spawnFloatingText, spawnFlyingGem,
    spawnConfetti, clear, update, render
  };
})();
