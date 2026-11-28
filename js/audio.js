/**
 * 啵啵弹珠铺 Bounce Peel - 极致解压多巴胺 Web Audio 音效引擎
 * 发射“啵”声、果冻弹跳、连击节节攀升爆汁音、一发秒箱欢呼和弦、狂风摇箱声
 */
window.PS = window.PS || {};

window.PS.Audio = (() => {
  let ctx = null;
  let muted = false;
  let currentThemeId = 'cn';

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
    const th = window.PS.THEMES[currentThemeId] || window.PS.THEMES.cn;
    return th.scale;
  }

  function setTheme(id) { currentThemeId = id; }
  function setMuted(v) { muted = !!v; }
  function isMuted() { return muted; }

  // Q 弹“啵！”发射声
  function shoot(isMega = false) {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = isMega ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(isMega ? 190 : 280, now);
    osc.frequency.exponentialRampToValueAtTime(isMega ? 920 : 680, now + 0.085);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(isMega ? 0.16 : 0.2, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isMega ? 0.22 : 0.12));
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  // 弹珠撞玻璃壁清脆弹跳声
  function wallBounce() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.045);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  // 撞飞异款玩具的 Q 弹“Duang”声
  function toyBump() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(230 + Math.random() * 60, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.05);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  // 核心多巴胺：命中同款玩具连击爆汁音（combo 越高音越清亮高亢！）
  function popCombo(combo = 1) {
    const c = ensure();
    if (!c) return;
    const scale = getScale();
    const freq = scale[Math.min(scale.length - 1, Math.max(0, combo - 1))];
    const now = c.currentTime;

    // 气泡爆破瞬态 + 清脆糖果钟琴主音
    const pop = c.createOscillator();
    const pg = c.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(freq * 0.7, now);
    pop.frequency.exponentialRampToValueAtTime(freq * 1.45, now + 0.045);
    pg.gain.setValueAtTime(0.18, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    pop.connect(pg);
    pg.connect(c.destination);
    pop.start(now);
    pop.stop(now + 0.065);

    const bell = c.createOscillator();
    const bg = c.createGain();
    bell.type = 'triangle';
    bell.frequency.setValueAtTime(freq, now);
    bg.gain.setValueAtTime(0.001, now);
    bg.gain.linearRampToValueAtTime(0.19, now + 0.008);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    bell.connect(bg);
    bg.connect(c.destination);
    bell.start(now);
    bell.stop(now + 0.35);

    // 3连及以上叠一个高八度闪亮泛音
    if (combo >= 3) {
      const hi = c.createOscillator();
      const hg = c.createGain();
      hi.type = 'sine';
      hi.frequency.setValueAtTime(freq * 2, now + 0.03);
      hg.gain.setValueAtTime(0.12, now + 0.03);
      hg.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      hi.connect(hg);
      hg.connect(c.destination);
      hi.start(now + 0.03);
      hi.stop(now + 0.38);
    }
  }

  // 顶部订单箱满 3 个发货欢呼和弦
  function trayComplete() {
    const c = ensure();
    if (!c) return;
    const scale = getScale();
    const now = c.currentTime;
    [0, 2, 4, 5].forEach((idx, i) => {
      const t = now + i * 0.048;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(scale[idx % scale.length], t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.4);
    });
  }

  // 狂风摇箱呼呼声
  function shakeBox() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const size = Math.floor(c.sampleRate * 0.38);
    const buf = c.createBuffer(1, size, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < size; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.sin((i / size) * Math.PI);
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(400, now);
    bp.frequency.exponentialRampToValueAtTime(1600, now + 0.18);
    bp.frequency.exponentialRampToValueAtTime(520, now + 0.38);
    bp.Q.value = 1.6;
    const g = c.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    src.connect(bp);
    bp.connect(g);
    g.connect(c.destination);
    src.start(now);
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
      g.gain.setValueAtTime(0.13, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  function victory() {
    const c = ensure();
    if (!c) return;
    const scale = getScale();
    const now = c.currentTime;
    [0, 2, 4, 5, 7, 8].forEach((idx, i) => {
      const t = now + i * 0.07;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(scale[idx % scale.length], t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.17, t + 0.012);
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
      g.gain.setValueAtTime(0.13, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  function dockWarning() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.12);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  function click() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.028);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  return {
    setTheme, setMuted, isMuted,
    shoot, wallBounce, toyBump, popCombo,
    trayComplete, shakeBox, coin, victory, fail, dockWarning, click
  };
})();
