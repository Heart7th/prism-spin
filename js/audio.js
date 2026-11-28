/**
 * 抽抽叠塔 3D (STACK CRUSH 3D) - 3D 实体积木抽拉、重力砸落与连爆 ASMR 音频引擎
 */
window.SC = window.SC || {};

window.SC.Audio = (() => {
  let ctx = null;
  let muted = false;
  let themeId = 'cn';

  function ensure() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function getScale() {
    return (window.SC.THEMES[themeId] || window.SC.THEMES.cn).scale;
  }

  function setTheme(id) { themeId = id; }
  function setMuted(v) { muted = !!v; }
  function isMuted() { return muted; }

  // 抽出 3D 积木时的清脆“咔哒-咻”木玉滑出声
  function pull() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(740, now + 0.065);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  // 上方积木重力砸落时的沉实闷脆“咚！”实体碰撞声
  function thud(count = 1) {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    const base = Math.max(95, 165 - count * 8);
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.09);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(Math.min(0.26, 0.14 + count * 0.02), now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  // 3D 连通积木塌落核爆（随连爆阶数 chain 飙升华丽和弦 + 清脆炸裂）
  function chainPop(chain = 1, clusterSize = 3) {
    const c = ensure();
    if (!c) return;
    const scale = getScale();
    const now = c.currentTime;
    const baseIdx = Math.min(scale.length - 3, Math.max(0, chain - 1));

    // 璀璨上升三和弦
    [0, 2, 4].forEach((offset, i) => {
      const t = now + i * 0.036;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      const f = scale[Math.min(scale.length - 1, baseIdx + offset)];
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.17, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.38);
    });

    // 实体爆裂低音冲击
    const sub = c.createOscillator();
    const sg = c.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140 + clusterSize * 12, now);
    sub.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    sg.gain.setValueAtTime(0.2, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    sub.connect(sg);
    sg.connect(c.destination);
    sub.start(now);
    sub.stop(now + 0.16);
  }

  // 炸弹块 / 强力碎锤轰鸣
  function smash() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const len = Math.floor(c.sampleRate * 0.22);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
    const src = c.createBufferSource();
    src.buffer = buf;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800, now);
    lp.frequency.exponentialRampToValueAtTime(220, now + 0.2);
    const g = c.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    src.connect(lp);
    lp.connect(g);
    g.connect(c.destination);
    src.start(now);
    thud(5);
  }

  function iceBreak() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    [2100, 2900, 3600].forEach((f, i) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.018);
      g.gain.setValueAtTime(0.08, now + i * 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.018 + 0.12);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(now + i * 0.018);
      osc.stop(now + i * 0.018 + 0.13);
    });
  }

  function trayMatch() {
    chainPop(3, 4);
  }

  function coin() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    [1318.5, 1760].forEach((f, i) => {
      const t = now + i * 0.055;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  function victory() {
    const c = ensure();
    if (!c) return;
    const scale = getScale();
    const now = c.currentTime;
    [0, 2, 4, 5, 7, 8].forEach((idx, i) => {
      const t = now + i * 0.072;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(scale[idx % scale.length], t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.58);
    });
  }

  function fail() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    [392, 349.23, 311.13, 261.63].forEach((f, i) => {
      const t = now + i * 0.1;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  function click() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.025);
    g.gain.setValueAtTime(0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  return { setTheme, setMuted, isMuted, pull, thud, chainPop, smash, iceBreak, trayMatch, coin, victory, fail, click };
})();
