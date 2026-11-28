/**
 * 流沙吸吸乐 SAND VORTEX - ASMR 飞沙流与粒子特效系统 (VFX)
 * 包含：真实细沙吸入弧线流、满瓶彩沙烟花、冲击光环、浮动大字、庆典彩带、屏幕微震
 */
window.SV = window.SV || {};

window.SV.VFX = (() => {
  const streams = [];       // 从沙画飞向瓶口的彩色细沙流
  const particles = [];     // 满瓶烟花/爆散微粒
  const rings = [];         // 封瓶涟漪
  const texts = [];         // 浮动提示字
  const confetti = [];      // 通关庆典彩带
  let shakeTime = 0;
  let shakeAmp = 0;

  function triggerShake(amp = 5, duration = 0.22) {
    shakeAmp = Math.max(shakeAmp, amp);
    shakeTime = Math.max(shakeTime, duration);
  }

  function getShake() {
    if (shakeTime <= 0) return { x: 0, y: 0 };
    const m = shakeAmp * (shakeTime / 0.22);
    return { x: (Math.random() * 2 - 1) * m, y: (Math.random() * 2 - 1) * m };
  }

  // 生成一颗从沙盘飞向玻璃瓶口的彩色沙粒流（控制在轻量高性能上限）
  function spawnSandStream(sx, sy, targetBottle, colorHex) {
    if (streams.length > 220) return;
    streams.push({
      sx, sy,
      targetBottle,
      color: colorHex,
      t: 0,
      dur: 0.16 + Math.random() * 0.08,
      bend: (Math.random() - 0.5) * 26,
      size: 2.4 + Math.random() * 1.8
    });
  }

  function spawnBurst(x, y, colorHex, count = 24) {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const spd = 70 + Math.random() * 190;
      particles.push({
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 45,
        size: 2.5 + Math.random() * 4,
        color: i % 4 === 0 ? '#ffffff' : colorHex,
        life: 0,
        maxLife: 0.42 + Math.random() * 0.28,
        gravity: 340
      });
    }
    rings.push({ x, y, color: colorHex, r: 8, maxR: 54, life: 0, maxLife: 0.34 });
  }

  function spawnText(x, y, text, colorHex = '#e85d3f', scale = 1) {
    texts.push({ x, y, text, color: colorHex, scale, life: 0, maxLife: 1.05 });
  }

  function spawnConfetti(w, h) {
    const pal = ['#ef4444', '#f59e0b', '#10b981', '#0ea5e9', '#a855f7', '#ec4899'];
    for (let i = 0; i < 85; i++) {
      confetti.push({
        x: Math.random() * w,
        y: -15 - Math.random() * h * 0.4,
        vx: (Math.random() - 0.5) * 100,
        vy: 130 + Math.random() * 170,
        w: 6 + Math.random() * 5,
        h: 9 + Math.random() * 6,
        color: pal[i % pal.length],
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 9,
        life: 0,
        maxLife: 2.5 + Math.random() * 1.4
      });
    }
  }

  function clear() {
    streams.length = 0;
    particles.length = 0;
    rings.length = 0;
    texts.length = 0;
    confetti.length = 0;
    shakeTime = 0;
    shakeAmp = 0;
  }

  function update(dt) {
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeAmp = 0;
    }

    for (let i = streams.length - 1; i >= 0; i--) {
      const s = streams[i];
      s.t += dt / s.dur;
      if (s.t >= 1) streams.splice(i, 1);
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) { particles.splice(i, 1); continue; }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
    }

    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) { rings.splice(i, 1); continue; }
      const p = r.life / r.maxLife;
      r.r = 8 + (r.maxR - 8) * (1 - Math.pow(1 - p, 3));
    }

    for (let i = texts.length - 1; i >= 0; i--) {
      const t = texts[i];
      t.life += dt;
      if (t.life >= t.maxLife) { texts.splice(i, 1); continue; }
      t.y -= 44 * dt;
    }

    for (let i = confetti.length - 1; i >= 0; i--) {
      const c = confetti[i];
      c.life += dt;
      if (c.life >= c.maxLife) { confetti.splice(i, 1); continue; }
      c.x += c.vx * dt + Math.sin(c.life * 6) * 26 * dt;
      c.y += c.vy * dt;
      c.rot += c.vrot * dt;
    }
  }

  function render(ctx) {
    ctx.save();

    // 1. 高速飞沙流（视觉最解压的核心细节！）
    streams.forEach(s => {
      const tx = s.targetBottle.wx;
      const ty = s.targetBottle.wy;
      const p = Math.min(1, s.t);
      const ease = p * p;
      const mx = (s.sx + tx) * 0.5 + s.bend;
      const my = (s.sy + ty) * 0.5 + s.bend * 0.6;
      const inv = 1 - ease;
      const x = inv * inv * s.sx + 2 * inv * ease * mx + ease * ease * tx;
      const y = inv * inv * s.sy + 2 * inv * ease * my + ease * ease * ty;

      ctx.fillStyle = s.color;
      ctx.globalAlpha = 0.95;
      ctx.beginPath();
      ctx.arc(x, y, s.size, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // 2. 光环
    rings.forEach(r => {
      const a = Math.max(0, 1 - r.life / r.maxLife);
      ctx.save();
      ctx.globalAlpha = a * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 3.5 * a + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });

    // 3. 满瓶烟花沙粒
    particles.forEach(p => {
      const a = Math.max(0, 1 - p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // 4. 浮动大字
    texts.forEach(ft => {
      const p = ft.life / ft.maxLife;
      const pop = p < 0.16 ? 0.55 + (p / 0.16) * 0.65 : p < 0.3 ? 1.2 - ((p - 0.16) / 0.14) * 0.16 : 1.04;
      const a = p > 0.68 ? Math.max(0, 1 - (p - 0.68) / 0.32) : 1;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(ft.x, ft.y);
      ctx.scale(pop * ft.scale, pop * ft.scale);
      ctx.font = '900 18px "PingFang SC", "Inter", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, 0, 0);
      ctx.restore();
    });

    // 5. 庆典彩带
    confetti.forEach(c => {
      const a = Math.min(1, (c.maxLife - c.life) * 1.4);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h * Math.abs(Math.cos(c.life * 7)));
      ctx.restore();
    });

    ctx.restore();
  }

  return { triggerShake, getShake, spawnSandStream, spawnBurst, spawnText, spawnConfetti, clear, update, render };
})();
