/**
 * 流沙吸吸乐 SAND VORTEX - 真实 ASMR 流沙与玻璃水琴音频合成引擎
 * 包含：细沙高频流动“沙沙”白噪、随液面升高的清脆滴答音、香槟塞“啵！”满瓶声、双瓶漩涡共振、震盘沙瀑声
 */
window.SV = window.SV || {};

window.SV.Audio = (() => {
  let ctx = null;
  let muted = false;
  let themeId = 'cn';
  let sandNoiseBuffer = null;
  let lastGrainTime = 0;

  function ensure() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      // 预生成 1 秒细腻沙粒噪声音源缓冲
      const len = ctx.sampleRate;
      sandNoiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = sandNoiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.45;
      }
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function getScale() {
    return (window.SV.THEMES[themeId] || window.SV.THEMES.cn).scale;
  }

  function setTheme(id) { themeId = id; }
  function setMuted(v) { muted = !!v; }
  function isMuted() { return muted; }

  // 持续高频流沙 ASMR 粒感声 + 随装填比例上升的玻璃共鸣滴答
  function sandSip(fillRatio = 0.2, isTwin = false) {
    const c = ensure();
    if (!c || !sandNoiseBuffer) return;
    const now = c.currentTime;
    if (now - lastGrainTime < 0.048) return; // 限频 20Hz，极致酥爽不刺耳
    lastGrainTime = now;

    // 1. 细腻流沙“沙沙”微脉冲
    const src = c.createBufferSource();
    src.buffer = sandNoiseBuffer;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3400 + fillRatio * 2400 + (isTwin ? 600 : 0);
    bp.Q.value = 2.4;

    const ng = c.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(isTwin ? 0.085 : 0.055, now + 0.01);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    src.connect(bp);
    bp.connect(ng);
    ng.connect(c.destination);
    src.start(now, Math.random() * 0.6, 0.07);

    // 2. 透明玻璃瓶液面上升清脆音高
    const scale = getScale();
    const idx = Math.min(scale.length - 1, Math.floor(fillRatio * scale.length));
    const osc = c.createOscillator();
    const og = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(scale[idx] * (isTwin ? 1.5 : 1.0), now);
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(0.052, now + 0.006);
    og.gain.exponentialRampToValueAtTime(0.0008, now + 0.07);
    osc.connect(og);
    og.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  // 瓶子上轨“咻”轻盈滑入声
  function launch() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.08);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  // 满瓶封盖香槟“啵！”+ 悦耳三和弦
  function bottleFull() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    // 软木塞啵声
    const pop = c.createOscillator();
    const pg = c.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(240, now);
    pop.frequency.exponentialRampToValueAtTime(980, now + 0.055);
    pg.gain.setValueAtTime(0.18, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    pop.connect(pg);
    pg.connect(c.destination);
    pop.start(now);
    pop.stop(now + 0.08);

    const scale = getScale();
    [0, 2, 4, 5].forEach((idx, i) => {
      const t = now + 0.03 + i * 0.042;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(scale[idx % scale.length], t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.13, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  // 双瓶共振大漩涡启动音效
  function twinVortex() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    [523.25, 783.99, 1046.5, 1567.98].forEach((f, i) => {
      const t = now + i * 0.04;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 1.12, t + 0.22);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.34);
    });
  }

  // 震盘沙瀑声
  function quake() {
    const c = ensure();
    if (!c || !sandNoiseBuffer) return;
    const now = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = sandNoiseBuffer;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1200, now);
    bp.frequency.exponentialRampToValueAtTime(3800, now + 0.22);
    bp.frequency.exponentialRampToValueAtTime(1400, now + 0.5);
    bp.Q.value = 1.2;
    const g = c.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    src.connect(bp);
    bp.connect(g);
    g.connect(c.destination);
    src.start(now, 0, 0.55);
  }

  function dockPark() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(380, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.07);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  function coin() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    [1318.5, 1760].forEach((f, i) => {
      const t = now + i * 0.06;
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
    [0, 1, 2, 3, 4, 5, 7].forEach((idx, i) => {
      const t = now + i * 0.07;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(scale[idx % scale.length], t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.15, t + 0.012);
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
      g.gain.setValueAtTime(0.11, t);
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
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.025);
    g.gain.setValueAtTime(0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  return {
    setTheme, setMuted, isMuted,
    sandSip, launch, bottleFull, twinVortex, quake, dockPark, coin, victory, fail, click
  };
})();
