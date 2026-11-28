/**
 * 啵啵弹珠铺 Bounce Peel - 糖果爆汁电影级特效系统 (VFX)
 * 包含：爆汁星星彩珠、闪电连击链、墙面弹性光环、3D 玩具飞行弧线、漫画风夸张连击字、Hitstop 打击顿帧、庆典彩带
 */
window.PS = window.PS || {};

window.PS.VFX = (() => {
  const particles = [];
  const rings = [];
  const chains = [];
  const floatingTexts = [];
  const flyingToys = [];
  const confetti = [];
  let shakeTime = 0;
  let shakeIntensity = 0;
  let hitstopTimer = 0;

  function triggerShake(intensity = 6, duration = 0.2) {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  }

  function triggerHitstop(duration = 0.045) {
    hitstopTimer = Math.max(hitstopTimer, duration);
  }

  function consumeHitstop(dt) {
    if (hitstopTimer > 0) {
      hitstopTimer = Math.max(0, hitstopTimer - dt);
      return true;
    }
    return false;
  }

  function getShakeOffset() {
    if (shakeTime <= 0) return { x: 0, y: 0 };
    const mag = shakeIntensity * (shakeTime / 0.2);
    return {
      x: (Math.random() * 2 - 1) * mag,
      y: (Math.random() * 2 - 1) * mag
    };
  }

  function spawnPopBurst(x, y, colorHex, count = 18, speedScale = 1) {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = (90 + Math.random() * 210) * speedScale;
      particles.push({
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 30,
        size: 3 + Math.random() * 5,
        color: i % 3 === 0 ? '#ffffff' : i % 5 === 0 ? '#ffe052' : colorHex,
        shape: i % 3 === 0 ? 'star' : 'circle',
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 12,
        life: 0,
        maxLife: 0.42 + Math.random() * 0.28,
        gravity: 320
      });
    }
    spawnRing(x, y, colorHex, 52 * speedScale, 0.32);
  }

  function spawnRing(x, y, colorHex, maxR = 46, maxLife = 0.3) {
    rings.push({ x, y, color: colorHex, r: 8, maxR, life: 0, maxLife });
  }

  function spawnChainLink(x1, y1, x2, y2, colorHex) {
    chains.push({ x1, y1, x2, y2, color: colorHex, life: 0, maxLife: 0.48 });
  }

  function spawnFloatingText(x, y, text, colorHex = '#ff5268', scale = 1) {
    floatingTexts.push({
      x, y, text, color: colorHex, scale,
      life: 0, maxLife: 0.95
    });
  }

  function spawnFlyingToy(sx, sy, ex, ey, img, colorHex, radius, onArrive) {
    const cx = (sx + ex) * 0.5 + (Math.random() - 0.5) * 90;
    const cy = Math.min(sy, ey) - 55 - Math.random() * 30;
    flyingToys.push({
      sx, sy, cx, cy, ex, ey,
      x: sx, y: sy,
      img, colorHex, radius,
      t: 0,
      duration: 0.34,
      rot: 0,
      trail: [],
      onArrive
    });
  }

  function spawnConfetti(width, height) {
    const palette = ['#ff5268', '#ffb703', '#27c47a', '#218bff', '#a962ff', '#ff70a6'];
    for (let i = 0; i < 85; i++) {
      confetti.push({
        x: Math.random() * width,
        y: -20 - Math.random() * height * 0.45,
        vx: (Math.random() - 0.5) * 110,
        vy: 140 + Math.random() * 190,
        w: 6 + Math.random() * 6,
        h: 9 + Math.random() * 7,
        color: palette[i % palette.length],
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 10,
        life: 0,
        maxLife: 2.5 + Math.random() * 1.4
      });
    }
  }

  function clear() {
    particles.length = 0;
    rings.length = 0;
    chains.length = 0;
    floatingTexts.length = 0;
    flyingToys.length = 0;
    confetti.length = 0;
    shakeTime = 0;
    shakeIntensity = 0;
    hitstopTimer = 0;
  }

  function update(dt) {
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) { particles.splice(i, 1); continue; }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.rot += p.vrot * dt;
    }

    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) { rings.splice(i, 1); continue; }
      const p = r.life / r.maxLife;
      r.r = 8 + (r.maxR - 8) * (1 - Math.pow(1 - p, 3));
    }

    for (let i = chains.length - 1; i >= 0; i--) {
      const ch = chains[i];
      ch.life += dt;
      if (ch.life >= ch.maxLife) chains.splice(i, 1);
    }

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.life += dt;
      if (ft.life >= ft.maxLife) { floatingTexts.splice(i, 1); continue; }
      ft.y -= 52 * dt;
    }

    for (let i = flyingToys.length - 1; i >= 0; i--) {
      const ft = flyingToys[i];
      ft.t += dt / ft.duration;
      const p = Math.min(1, ft.t);
      const ease = 1 - Math.pow(1 - p, 2.3);
      const inv = 1 - ease;
      ft.x = inv * inv * ft.sx + 2 * inv * ease * ft.cx + ease * ease * ft.ex;
      ft.y = inv * inv * ft.sy + 2 * inv * ease * ft.cy + ease * ease * ft.ey;
      ft.rot += dt * 11;
      ft.trail.push({ x: ft.x, y: ft.y, alpha: 0.72 });
      if (ft.trail.length > 8) ft.trail.shift();
      ft.trail.forEach(tr => tr.alpha *= 0.82);

      if (ft.t >= 1) {
        const cb = ft.onArrive;
        spawnPopBurst(ft.ex, ft.ey, ft.colorHex, 10, 0.72);
        flyingToys.splice(i, 1);
        if (cb) cb();
      }
    }

    for (let i = confetti.length - 1; i >= 0; i--) {
      const c = confetti[i];
      c.life += dt;
      if (c.life >= c.maxLife) { confetti.splice(i, 1); continue; }
      c.x += c.vx * dt + Math.sin(c.life * 6) * 30 * dt;
      c.y += c.vy * dt;
      c.rot += c.vrot * dt;
    }
  }

  function drawStar(ctx, r) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * i) / 4;
      const len = i % 2 === 0 ? r : r * 0.42;
      if (i === 0) ctx.moveTo(Math.cos(a) * len, Math.sin(a) * len);
      else ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    }
    ctx.closePath();
    ctx.fill();
  }

  function render(ctx) {
    ctx.save();

    // 1. 闪电连击光链
    chains.forEach(ch => {
      const alpha = Math.max(0, 1 - ch.life / ch.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';
      ctx.strokeStyle = ch.color;
      ctx.lineWidth = 10 * alpha + 2;
      ctx.beginPath();
      ctx.moveTo(ch.x1, ch.y1);
      ctx.lineTo(ch.x2, ch.y2);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4 * alpha + 1;
      ctx.stroke();
      ctx.restore();
    });

    // 2. 冲击光环
    rings.forEach(r => {
      const alpha = Math.max(0, 1 - r.life / r.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha * 0.88;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 4 * alpha + 1.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });

    // 3. 爆汁星星粒子
    particles.forEach(p => {
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 'star') drawStar(ctx, p.size * 1.35);
      else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    // 4. 飞行中的 3D 立体玩具
    flyingToys.forEach(ft => {
      ft.trail.forEach((tr, idx) => {
        ctx.save();
        ctx.globalAlpha = tr.alpha * 0.55;
        ctx.fillStyle = ft.colorHex;
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, 4 + idx * 1.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      const scale = 1.15 - ft.t * 0.35;
      ctx.save();
      ctx.translate(ft.x, ft.y);
      ctx.rotate(ft.rot * 0.3);
      ctx.scale(scale, scale);

      // 亮白光球托底
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = ft.colorHex;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(0, 0, ft.radius * 0.92, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      if (ft.img && ft.img.complete && ft.img.naturalWidth > 0) {
        const d = ft.radius * 1.95;
        ctx.drawImage(ft.img, -d / 2, -d / 2, d, d);
      }
      ctx.restore();
    });

    // 5. 漫画高饱和粗描边浮动连击文字
    floatingTexts.forEach(ft => {
      const p = ft.life / ft.maxLife;
      const pop = p < 0.16 ? 0.4 + (p / 0.16) * 0.92 : p < 0.32 ? 1.32 - ((p - 0.16) / 0.16) * 0.25 : 1.07;
      const alpha = p > 0.68 ? Math.max(0, 1 - (p - 0.68) / 0.32) : 1;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(ft.x, ft.y);
      ctx.scale(pop * ft.scale, pop * ft.scale);
      ctx.font = '900 22px "Fredoka", "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(ft.text, 0, 0);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(40, 20, 15, 0.35)';
      ctx.strokeText(ft.text, 0, 2);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, 0, 0);
      ctx.restore();
    });

    // 6. 庆典彩带
    confetti.forEach(c => {
      const alpha = Math.min(1, (c.maxLife - c.life) * 1.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h * Math.abs(Math.cos(c.life * 7)));
      ctx.restore();
    });

    ctx.restore();
  }

  return {
    triggerShake, triggerHitstop, consumeHitstop, getShakeOffset,
    spawnPopBurst, spawnRing, spawnChainLink, spawnFloatingText,
    spawnFlyingToy, spawnConfetti, clear, update, render
  };
})();
