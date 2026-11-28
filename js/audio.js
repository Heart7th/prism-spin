/**
 * 折光匣 Prism Spin - 程序化高品质 Web Audio 音效合成引擎
 * 零外部音频包依赖，针对 CN(古筝玉石) / JP(水琴窟木鱼) / US(水晶竖琴黄铜机械) 差异化调音
 */
window.PS = window.PS || {};

window.PS.Audio = (() => {
  let ctx = null;
  let muted = false;
  let currentThemeId = 'cn';

  function ensureContext() {
    if (muted) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function getTheme() {
    return window.PS.THEMES[currentThemeId] || window.PS.THEMES.cn;
  }

  function setTheme(themeId) {
    currentThemeId = themeId;
  }

  function setMuted(v) {
    muted = !!v;
  }

  function isMuted() {
    return muted;
  }

  // 旋转越过刻度时的棘轮咔嗒声
  function tick(ringIndex = 0) {
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();

    const baseFreq = currentThemeId === 'cn' ? 620 : currentThemeId === 'jp' ? 780 : 480;
    const freq = baseFreq + ringIndex * 110;

    osc.type = currentThemeId === 'us' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.45, now + 0.032);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.038);

    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.042);
  }

  // 松手磁吸定格声
  function snap() {
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.06);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  // 悦耳音阶晶核采集声
  function pluck(colorIdx = 0, combo = 0) {
    const c = ensureContext();
    if (!c) return;
    const theme = getTheme();
    const scale = theme.scale;
    const idx = Math.min(scale.length - 1, (colorIdx + combo) % scale.length);
    const freq = scale[idx];
    const now = c.currentTime;

    // 基音 + 泛音营造玉石/水琴/水晶质感
    const osc1 = c.createOscillator();
    const osc2 = c.createOscillator();
    const gain = c.createGain();

    osc1.type = currentThemeId === 'jp' ? 'sine' : 'triangle';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);
    osc2.frequency.setValueAtTime(freq * (currentThemeId === 'cn' ? 2.0 : 2.998), now);

    const g2 = c.createGain();
    g2.gain.setValueAtTime(0.28, now);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    osc1.connect(gain);
    osc2.connect(g2);
    g2.connect(gain);
    gain.connect(c.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.36);
    osc2.stop(now + 0.36);
  }

  // 折光贯通射线爆裂音效
  function beam(chainLen = 2, hasRefract = false) {
    const c = ensureContext();
    if (!c) return;
    const theme = getTheme();
    const scale = theme.scale;
    const now = c.currentTime;

    // 光束充能扫频
    const sweep = c.createOscillator();
    const sGain = c.createGain();
    sweep.type = 'sawtooth';
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(2400 + chainLen * 320, now + 0.16);
    filter.Q.value = 3.5;

    sweep.frequency.setValueAtTime(220, now);
    sweep.frequency.exponentialRampToValueAtTime(880 + chainLen * 140, now + 0.16);
    sGain.gain.setValueAtTime(0.001, now);
    sGain.gain.linearRampToValueAtTime(0.11, now + 0.03);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    sweep.connect(filter);
    filter.connect(sGain);
    sGain.connect(c.destination);
    sweep.start(now);
    sweep.stop(now + 0.26);

    // 阶梯式和弦连响
    const notes = Math.min(5, chainLen + 1);
    for (let i = 0; i < notes; i++) {
      const t = now + i * 0.055;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = i % 2 === 0 ? 'triangle' : 'sine';
      const f = scale[Math.min(scale.length - 1, i + (hasRefract ? 2 : 1))];
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.15, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.45);
    }
  }

  // 棱镜折射清脆谐波
  function refract() {
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    [1318.5, 1975.5, 2637.0].forEach((freq, i) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.02);
      g.gain.setValueAtTime(0.001, now + i * 0.02);
      g.gain.linearRampToValueAtTime(0.07, now + i * 0.02 + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.02 + 0.22);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(now + i * 0.02);
      osc.stop(now + i * 0.02 + 0.24);
    });
  }

  // 破冰碎裂音效
  function shatter() {
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    const bufferSize = Math.floor(c.sampleRate * 0.14);
    const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.22));
    }
    const noise = c.createBufferSource();
    noise.buffer = buffer;

    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2600;

    const g = c.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    noise.connect(hp);
    hp.connect(g);
    g.connect(c.destination);
    noise.start(now);

    // 冰晶叮铃
    const bell = c.createOscillator();
    const bg = c.createGain();
    bell.type = 'sine';
    bell.frequency.setValueAtTime(2200, now);
    bell.frequency.exponentialRampToValueAtTime(3400, now + 0.08);
    bg.gain.setValueAtTime(0.08, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    bell.connect(bg);
    bg.connect(c.destination);
    bell.start(now);
    bell.stop(now + 0.16);
  }

  // 顶部订单匣完成封存
  function trayComplete() {
    const c = ensureContext();
    if (!c) return;
    const theme = getTheme();
    const scale = theme.scale;
    const now = c.currentTime;
    const chord = [scale[0], scale[2], scale[4], scale[5]];
    chord.forEach((f, i) => {
      const t = now + i * 0.045;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  function coin() {
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    [1318.5, 1760].forEach((f, i) => {
      const t = now + i * 0.06;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  function victory() {
    const c = ensureContext();
    if (!c) return;
    const theme = getTheme();
    const scale = theme.scale;
    const now = c.currentTime;
    [0, 1, 2, 3, 4, 5, 7].forEach((idx, i) => {
      const t = now + i * 0.075;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(scale[idx % scale.length], t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.65);
    });
  }

  function fail() {
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    [392, 349.23, 311.13, 261.63].forEach((f, i) => {
      const t = now + i * 0.11;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  function dockWarning() {
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.12);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  function click() {
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(840, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.025);
    g.gain.setValueAtTime(0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  return {
    setTheme, setMuted, isMuted,
    tick, snap, pluck, beam, refract, shatter,
    trayComplete, coin, victory, fail, dockWarning, click
  };
})();
