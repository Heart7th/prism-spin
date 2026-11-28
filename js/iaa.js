/**
 * 流沙吸吸乐 SAND VORTEX - 商用级 IAA 广告变现模拟器与分市场 eCPM/IPU 看板
 */
window.SV = window.SV || {};

window.SV.IAA = (() => {
  const STORAGE_KEY = 'sand_vortex_iaa_v1';
  const def = {
    rvViews: 0,
    ivViews: 0,
    placements: { unlock_slot: 0, quake: 0, rainbow: 0, fill: 0, revive: 0, double_reward: 0 },
    levelsCleared: 0,
    lastRvTs: 0,
    levelsSinceIv: 0
  };
  let metrics = load();
  let timer = null;

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        return { ...def, ...p, placements: { ...def.placements, ...(p.placements || {}) } };
      }
    } catch (_) {}
    return JSON.parse(JSON.stringify(def));
  }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(metrics)); } catch (_) {}
  }

  function showRewardedVideo(placement, theme, onReward) {
    const overlay = document.getElementById('ad-overlay');
    const badge = document.getElementById('ad-type-badge');
    const title = document.getElementById('ad-title');
    const sub = document.getElementById('ad-sub');
    const bar = document.getElementById('ad-progress-bar');
    const closeBtn = document.getElementById('ad-close-btn');
    const cTitle = document.getElementById('ad-creative-title');
    const cTag = document.getElementById('ad-creative-tag');

    badge.textContent = theme.i18n.adTag + ' · RV';
    title.textContent = theme.i18n.adTitle;
    sub.textContent = theme.i18n.adSponsor;

    const map = {
      cn: ['微信小游戏高单价激励广告位模拟', '真实上线接入 wx.createRewardedVideoAd'],
      jp: ['日本向けリワード動画スロット', 'AppLovin MAX / AdMob 連携対応'],
      us: ['Tier-1 US/EU Rewarded Video Slot', 'AppLovin MAX / IronSource Ready']
    };
    const [ct, cg] = map[theme.id] || map.cn;
    cTitle.textContent = ct;
    cTag.textContent = cg;

    let remain = 3;
    bar.style.transition = 'none';
    bar.style.width = '0%';
    closeBtn.disabled = true;
    closeBtn.classList.remove('ready');
    closeBtn.textContent = theme.i18n.adSkipIn.replace('{s}', remain);

    overlay.classList.add('show');
    requestAnimationFrame(() => {
      bar.style.transition = 'width 3s linear';
      bar.style.width = '100%';
    });

    if (timer) clearInterval(timer);
    timer = setInterval(() => {
      remain -= 1;
      if (remain > 0) {
        closeBtn.textContent = theme.i18n.adSkipIn.replace('{s}', remain);
      } else {
        clearInterval(timer);
        timer = null;
        closeBtn.disabled = false;
        closeBtn.classList.add('ready');
        closeBtn.textContent = theme.i18n.adClaimReady;
      }
    }, 1000);

    closeBtn.onclick = () => {
      if (closeBtn.disabled) return;
      overlay.classList.remove('show');
      metrics.rvViews++;
      if (metrics.placements[placement] !== undefined) metrics.placements[placement]++;
      metrics.lastRvTs = Date.now();
      save();
      window.SV.Audio.coin();
      if (onReward) onReward();
    };
  }

  function maybeShowInterstitial(levelCleared, theme, onDone) {
    metrics.levelsCleared++;
    metrics.levelsSinceIv++;
    save();

    const recentRv = Date.now() - metrics.lastRvTs < 45000;
    if (levelCleared <= 2 || metrics.levelsSinceIv < 2 || recentRv) {
      if (onDone) onDone();
      return;
    }

    metrics.levelsSinceIv = 0;
    const overlay = document.getElementById('ad-overlay');
    const badge = document.getElementById('ad-type-badge');
    const title = document.getElementById('ad-title');
    const sub = document.getElementById('ad-sub');
    const bar = document.getElementById('ad-progress-bar');
    const closeBtn = document.getElementById('ad-close-btn');
    const cTitle = document.getElementById('ad-creative-title');
    const cTag = document.getElementById('ad-creative-tag');

    badge.textContent = 'INTERSTITIAL · IV';
    title.textContent = theme.i18n.ivTitle;
    sub.textContent = theme.i18n.ivSub;
    cTitle.textContent = theme.id === 'cn' ? '关卡间隙智能插屏' : 'Smart-Paced Interstitial';
    cTag.textContent = 'Frequency Capped · Retention Safe';

    let remain = 2;
    bar.style.transition = 'none';
    bar.style.width = '0%';
    closeBtn.disabled = true;
    closeBtn.classList.remove('ready');
    closeBtn.textContent = `${remain}s`;

    overlay.classList.add('show');
    requestAnimationFrame(() => {
      bar.style.transition = 'width 2s linear';
      bar.style.width = '100%';
    });

    if (timer) clearInterval(timer);
    timer = setInterval(() => {
      remain -= 1;
      if (remain > 0) closeBtn.textContent = `${remain}s`;
      else {
        clearInterval(timer);
        timer = null;
        closeBtn.disabled = false;
        closeBtn.classList.add('ready');
        closeBtn.textContent = '✕ 关闭 / Close';
      }
    }, 1000);

    closeBtn.onclick = () => {
      if (closeBtn.disabled) return;
      overlay.classList.remove('show');
      metrics.ivViews++;
      save();
      if (onDone) onDone();
    };
  }

  function getStats(theme) {
    const rvRev = (metrics.rvViews * theme.ecpm.rv) / 1000;
    const ivRev = (metrics.ivViews * theme.ecpm.iv) / 1000;
    const perUser = rvRev + ivRev;
    const proj100k = perUser > 0 ? perUser * 100000 : (theme.ecpm.rv * 5.8 + theme.ecpm.iv * 3.0) * 100;
    return {
      ...metrics,
      cur: theme.ecpm.currency,
      rvEcpm: theme.ecpm.rv,
      ivEcpm: theme.ecpm.iv,
      sessionRev: perUser,
      projected100kDau: proj100k
    };
  }

  function reset() {
    metrics = JSON.parse(JSON.stringify(def));
    save();
  }

  return { showRewardedVideo, maybeShowInterstitial, getStats, reset };
})();
