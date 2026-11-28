/**
 * 折光匣 Prism Spin - 商用级 IAA 广告变现模拟器 & 商业数据看板
 * 生产上线时只需替换 triggerRewardedVideo / triggerInterstitial 内部为微信 wx.createRewardedVideoAd / AppLovin MAX SDK 即可
 */
window.PS = window.PS || {};

window.PS.IAA = (() => {
  const STORAGE_KEY = 'prism_spin_iaa_metrics_v1';

  const defaultMetrics = {
    rvViews: 0,
    ivViews: 0,
    placements: {
      unlock_slot: 0,
      magnet: 0,
      shuffle: 0,
      revive: 0,
      double_reward: 0
    },
    levelsCleared: 0,
    lastRvTimestamp: 0,
    levelsSinceIv: 0
  };

  let metrics = loadMetrics();
  let adTimer = null;

  function loadMetrics() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          ...defaultMetrics,
          ...parsed,
          placements: { ...defaultMetrics.placements, ...(parsed.placements || {}) }
        };
      }
    } catch (_) {}
    return JSON.parse(JSON.stringify(defaultMetrics));
  }

  function saveMetrics() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(metrics));
    } catch (_) {}
  }

  /**
   * 播放激励视频广告 (RV) - 含商业级倒计时闭环模拟
   * @param {string} placement 广告位标识
   * @param {object} theme 当前市场主题
   * @param {function} onReward 完整观看后的发奖回调
   */
  function showRewardedVideo(placement, theme, onReward) {
    const overlay = document.getElementById('ad-overlay');
    const badge = document.getElementById('ad-type-badge');
    const title = document.getElementById('ad-title');
    const sub = document.getElementById('ad-sub');
    const bar = document.getElementById('ad-progress-bar');
    const closeBtn = document.getElementById('ad-close-btn');
    const creativeTitle = document.getElementById('ad-creative-title');
    const creativeTag = document.getElementById('ad-creative-tag');

    badge.textContent = theme.i18n.adTag + ' · RV';
    title.textContent = theme.i18n.adTitle;
    sub.textContent = theme.i18n.adSponsor;

    const creativeMap = {
      cn: ['《山海奇珍录》限时送 SSR 神兽', '微信小游戏精选推荐'],
      jp: ['『京都ねこ茶屋』癒やしの経営パズル', 'App Store おすすめゲーム'],
      us: ['ASTRAL KINGDOMS — Claim 100 Free Pulls', 'Sponsored · Hybrid-Casual Top #1']
    };
    const [cTitle, cTag] = creativeMap[theme.id] || creativeMap.cn;
    creativeTitle.textContent = cTitle;
    creativeTag.textContent = cTag;

    // 演示体验友好：用 3 秒浓缩模拟 15-30 秒真实激励视频进度条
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

    if (adTimer) clearInterval(adTimer);
    adTimer = setInterval(() => {
      remain -= 1;
      if (remain > 0) {
        closeBtn.textContent = theme.i18n.adSkipIn.replace('{s}', remain);
      } else {
        clearInterval(adTimer);
        adTimer = null;
        closeBtn.disabled = false;
        closeBtn.classList.add('ready');
        closeBtn.textContent = theme.i18n.adClaimReady;
      }
    }, 1000);

    closeBtn.onclick = () => {
      if (closeBtn.disabled) return;
      overlay.classList.remove('show');
      metrics.rvViews += 1;
      if (metrics.placements[placement] !== undefined) {
        metrics.placements[placement] += 1;
      }
      metrics.lastRvTimestamp = Date.now();
      saveMetrics();
      window.PS.Audio.coin();
      if (onReward) onReward();
    };
  }

  /**
   * 智能频控插屏广告 (IV)
   * 规则：Lv.1-2 绝对零插屏保护次留；距离上次 RV 不足 45 秒跳过保护体验；每通 2 关展示一次
   */
  function maybeShowInterstitial(levelCleared, theme, onDone) {
    metrics.levelsCleared += 1;
    metrics.levelsSinceIv += 1;
    saveMetrics();

    const recentlyWatchedRv = Date.now() - metrics.lastRvTimestamp < 45000;
    if (levelCleared <= 2 || metrics.levelsSinceIv < 2 || recentlyWatchedRv) {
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
    const creativeTitle = document.getElementById('ad-creative-title');
    const creativeTag = document.getElementById('ad-creative-tag');

    badge.textContent = 'INTERSTITIAL · IV';
    title.textContent = theme.i18n.ivTitle;
    sub.textContent = theme.i18n.ivSub;
    creativeTitle.textContent = theme.id === 'cn' ? '智能频控插屏位（不打断高价值 RV）' : theme.id === 'jp' ? 'スマート頻度制御インタースティシャル' : 'Smart-Paced Interstitial Slot';
    creativeTag.textContent = 'eCPM Optimized · Frequency Capped';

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

    if (adTimer) clearInterval(adTimer);
    adTimer = setInterval(() => {
      remain -= 1;
      if (remain > 0) {
        closeBtn.textContent = `${remain}s`;
      } else {
        clearInterval(adTimer);
        adTimer = null;
        closeBtn.disabled = false;
        closeBtn.classList.add('ready');
        closeBtn.textContent = '✕ 关闭 / Close';
      }
    }, 1000);

    closeBtn.onclick = () => {
      if (closeBtn.disabled) return;
      overlay.classList.remove('show');
      metrics.ivViews += 1;
      saveMetrics();
      if (onDone) onDone();
    };
  }

  function getEstimatedStats(theme) {
    const rvRev = (metrics.rvViews * theme.ecpm.rv) / 1000;
    const ivRev = (metrics.ivViews * theme.ecpm.iv) / 1000;
    const totalPerUser = rvRev + ivRev;
    const projected100kDau = totalPerUser > 0 ? totalPerUser * 100000 : (theme.ecpm.rv * 5.2 + theme.ecpm.iv * 3.1) * 100; // 若当前会话为0次，展示行业基准 DAU 10万日流水预估
    return {
      ...metrics,
      cur: theme.ecpm.currency,
      rvEcpm: theme.ecpm.rv,
      ivEcpm: theme.ecpm.iv,
      sessionRev: totalPerUser,
      projected100kDau
    };
  }

  function resetMetrics() {
    metrics = JSON.parse(JSON.stringify(defaultMetrics));
    saveMetrics();
  }

  return { showRewardedVideo, maybeShowInterstitial, getEstimatedStats, resetMetrics };
})();
