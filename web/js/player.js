/* Undula · 播放内核 */
(function () {
  'use strict';
  var X = window.XY;
  var $ = X.$;

  var audio = new Audio();
  audio.preload = 'auto';
  // 网易云 CDN 带 Access-Control-Allow-Origin: *，开启 CORS 后 WebAudio 均衡器才有声
  audio.crossOrigin = 'anonymous';
  function kindVolume(kind) {
    var c = X.cfg();
    var v;
    if (kind === 'radio') v = c.volumeRadio;
    else if (kind === 'video') v = c.volumeVideo;
    else v = c.volumeMusic;
    if (v == null) v = c.volume;
    return v == null ? 0.75 : Number(v);
  }
  audio.volume = kindVolume('music');

  var failStreak = 0;
  var skipTimer = null;
  var loadToken = 0;
  /* 切歌过渡：只临时改 audio.volume（EQ 开启时同时改 master gain），不动 X.cfg().volume */
  var fade = { timer: null, token: 0, base: 1, current: null, active: false, pendingIn: false, inTimer: null };
  var trackRenderKey = '';
  var switchToken = 0;
  /* 预加载：Map<id|level, { candidates, at }> + 去重 + TTL */
  var prefetch = { map: {}, inflight: {}, order: [], limit: 24, ttl: 8 * 60 * 1000, timer: null };
  var state = {
    kind: 'music',
    level: 'exhigh',
    fallbackStandard: false,
    pendingSeek: 0,
    shuffleOrder: [],
    shufflePos: 0,
    candidateToken: 0,
    queueManage: false,
    queueSel: {},
    queue: [],
    index: -1,
    playing: false,
    repeat: 'list',
    muted: false,
    candidates: [],
    candIndex: 0,
    lyric: [],
    lyricIndex: -1,
    hasYrc: false,
    wordKey: '',
    speed: 1,
    source: '',
    track: null,
    loading: false,
    pendingResumePos: 0
  };

  var listeners = {};
  function emit(name, data) {
    (listeners[name] || []).forEach(function (fn) { try { fn(data); } catch (e) {} });
    document.dispatchEvent(new CustomEvent('xy:' + name, { detail: data }));
  }
  function onPlayer(name, fn) { (listeners[name] = listeners[name] || []).push(fn); }
  function offPlayer(name, fn) {
    if (!name) return;
    if (!fn) { listeners[name] = []; return; }
    listeners[name] = (listeners[name] || []).filter(function (x) { return x !== fn; });
  }

  function normalize(song) {
    if (!song) return null;
    var artists = song.ar || song.artists || (song.artist ? [{ name: song.artist }] : []);
    var album = song.al || song.album || {};
    var cover = song.cover || album.picUrl || album.pic || song.picUrl || (song.album && song.album.picUrl) || '';
    if (cover && cover.indexOf('?') > 0) cover = cover.split('?')[0];
    var duration = song.dt || song.duration || (song.song && song.song.dt) || 0;
    var name = song.name || (song.song && song.song.name) || '未知曲目';
    return {
      id: song.id || (song.song && song.song.id),
      name: name,
      artist: artists.map(function (a) { return a.name; }).filter(Boolean).join(' / ') || '未知',
      album: album.name || (song.album && song.album.name) || '',
      cover: cover,
      duration: Number(duration) || 0,
      fee: song.fee,
      mv: song.mv || 0,
      /* 本地音乐：保留本地标记、直链、封面与标签歌词，播放时不再请求网易云 */
      local: !!song.local,
      url: song.url || '',
      lyric: song.lyric || song.lrc || '',
      wordLyric: song.wordLyric || song.yrc || '',
      translation: song.translation || song.tlrc || '',
      format: song.format || ''
    };
  }

  function setKind(kind) {
    if (fade.active || fade.pendingIn) fadeStop();
    state.kind = kind;
    if (kind !== 'video') {
      audio.volume = kindVolume(kind);
      renderVolume();
    }
  }

  /* ---------- 切歌过渡（0.25s 淡出 → 切歌 → 0.25s 淡入，总 0.5s） ---------- */
  function volumeBase() { return Math.max(0, Math.min(1, kindVolume(state.kind))); }
  function applyFadeGain(ratio) {
    ratio = Math.max(0, Math.min(1, Number(ratio) || 0));
    audio.volume = Math.max(0, Math.min(1, volumeBase() * ratio));
    // EQ 的 MediaElementSource 链路下 element.volume 不一定生效，master gain 兜底
    if (typeof eq !== 'undefined' && eq && eq.master && eq.ctx) {
      try { eq.master.gain.value = ratio; } catch (e) {}
    }
  }
  function clearFadeTimers() {
    if (fade.timer) { clearTimeout(fade.timer); fade.timer = null; }
    if (fade.inTimer) { clearTimeout(fade.inTimer); fade.inTimer = null; }
  }
  function fadeStop() {
    clearFadeTimers();
    state.fadingSwitch = false;
    fade.token++;
    fade.active = false;
    fade.pendingIn = false;
    fade.current = null;
    fade.base = volumeBase();
    applyFadeGain(1);
  }
  function fadeTo(targetRatio, ms, done) {
    var base = volumeBase();
    fade.base = base;
    var token = ++fade.token;
    var fromRatio = fade.current == null ? 1 : fade.current;
    var target = Math.max(0, Math.min(1, targetRatio));
    var startAt = Date.now();
    fade.active = true;
    clearFadeTimers();
    function step() {
      if (token !== fade.token) return;
      var p = Math.min(1, (Date.now() - startAt) / Math.max(40, ms));
      var ratio = fromRatio + (target - fromRatio) * p;
      fade.current = ratio;
      applyFadeGain(ratio);
      if (p >= 1) {
        fade.timer = null;
        if (target >= 1) {
          fade.active = false;
          fade.current = null;
        }
        if (done) done();
        return;
      }
      fade.timer = setTimeout(step, 16);
    }
    fade.timer = setTimeout(step, 0);
  }
  function restoreAfterFail() {
    fade.pendingIn = false;
    if (fade.inTimer) { clearTimeout(fade.inTimer); fade.inTimer = null; }
    fadeTo(1, 120);
  }
  function fadeInNew() {
    if (!fade.pendingIn || state.fadingSwitch) return; /* 切歌淡出期间不要取消切歌 */
    fade.pendingIn = false;
    if (fade.inTimer) { clearTimeout(fade.inTimer); fade.inTimer = null; }
    fadeTo(1, 250);
  }
  /* 包装一次切歌动作：正在播放时先淡出，新歌开始播放后淡入。
   * mode='ended'：上一首已结束，跳过淡出只做淡入。 */
  function switchTrack(loader, mode) {
    if (typeof loader !== 'function') return;
    if (X.cfg().crossfade === false) { loader(); return; }
    var thenable = state.track && audio.src && !audio.paused && !audio.ended && !state.loading && !state.fadingSwitch;
    if (mode === 'ended') thenable = false;
    if (!thenable) {
      // 没有正在播放的旧歌：直接切，但新歌从 0 淡入，避免爆音
      state.fadingSwitch = false;
      var directToken = ++switchToken;
      audio.volume = 0;
      fade.pendingIn = true;
      fade.current = 0;
      fade.active = true;
      loader();
      if (fade.inTimer) clearTimeout(fade.inTimer);
      fade.inTimer = setTimeout(function () {
        if (directToken === switchToken && fade.pendingIn) restoreAfterFail();
      }, 6000);
      return;
    }
    var token = ++switchToken;
    state.fadingSwitch = true;
    var committed = false;
    var fallbackTimer = null;
    function commitSwitch () {
      if (committed || token !== switchToken) return;
      committed = true;
      if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
      state.fadingSwitch = false;
      fade.pendingIn = true;
      fade.current = 0;
      fade.active = true;
      applyFadeGain(0);
      loader();
      if (fade.inTimer) clearTimeout(fade.inTimer);
      fade.inTimer = setTimeout(function () {
        if (token === switchToken && fade.pendingIn) restoreAfterFail();
      }, 6000);
    }
    fadeTo(0, 250, commitSwitch);
    /* 兜底：淡出回调可能被其它 fade/事件打断，700ms 后强制完成切歌 */
    fallbackTimer = setTimeout(commitSwitch, 700);
  }

  function playList(songs, index, opts) {
    failStreak = 0;
    if (skipTimer) { clearTimeout(skipTimer); skipTimer = null; }
    /* 用户点列表歌曲时先暂停当前曲，再走直接加载：
     * 避免淡出回调/异步取 URL 期间旧歌继续播放，造成“点了没切/没声”。 */
    if (opts && opts.pauseFirst && audio && !audio.paused) {
      try { audio.pause(); } catch (e) {}
      state.playing = false;
      try { renderPlayState(); } catch (e) {}
    }
    var list = (songs || []).map(normalize).filter(function (s) { return s && s.id; });
    if (!list.length) { X.toast('没有可播放的曲目', 'err'); return; }
    var target = Math.max(0, Math.min(list.length - 1, index || 0));
    var onlySame = state.queue.length === list.length && state.index === target &&
      state.track && state.queue[target] && String(state.queue[target].id) === String(state.track.id);
    var loader = function () {
      setKind('music');
      state.pendingSeek = 0;
      state.queue = list;
      state.index = target;
      state.shuffleOrder = [];
      if (state.repeat === 'shuffle') buildShuffle(state.index);
      if (opts && opts.shuffle) { state.repeat = 'shuffle'; }
      loadCurrent(true);
      emit('queue', state.queue);
    };
    // 同一首重复点击不必淡出重载
    if (onlySame && audio.src && !audio.paused) { renderTrack(state.track); return; }
    switchTrack(loader);
  }

  function playSong(song, kind) {
    var s = normalize(song);
    if (!s) return;
    var same = state.track && String(state.track.id) === String(s.id) && !audio.paused && audio.src;
    var loader = function () {
      state.pendingSeek = 0;
      if (kind) setKind(kind);
      else setKind('music');
      var i = state.queue.findIndex(function (x) { return x.id === s.id; });
      if (i < 0) {
        state.queue.splice(state.index + 1, 0, s);
        i = state.index + 1;
      }
      state.index = i;
      state.shuffleOrder = [];
      loadCurrent(true);
      emit('queue', state.queue);
    };
    switchTrack(loader);
  }

  function addToQueue(songs, silent) {
    var list = (Array.isArray(songs) ? songs : [songs]).map(normalize).filter(Boolean);
    if (!list.length) return;
    state.queue = state.queue.concat(list);
    renderQueueIfOpen();
    emit('queue', state.queue);
    if (!silent) X.toast('已加入播放列表');
  }

  /* ---------- 预加载：上下各 N 首（默认 2，去重 + TTL 缓存） ---------- */
  function prefetchKey(song, level) { return String(song && song.id) + '|' + String(level || ''); }
  function prefetchGet(song, level) {
    if (!song || song.local) return null;
    var key = prefetchKey(song, level);
    var item = prefetch.map[key];
    if (!item) return null;
    if (Date.now() - item.at > prefetch.ttl) { prefetchEvict(song, level); return null; }
    return item.candidates || null;
  }
  function prefetchPut(song, level, candidates) {
    if (!song || !candidates || !candidates.length) return;
    var key = prefetchKey(song, level);
    if (prefetch.map[key]) {
      prefetch.map[key].candidates = candidates.slice();
      prefetch.map[key].at = Date.now();
      return;
    }
    prefetch.map[key] = { key: key, id: String(song.id), level: level, candidates: candidates.slice(), at: Date.now() };
    prefetch.order.push(key);
    while (prefetch.order.length > prefetch.limit) {
      var oldKey = prefetch.order.shift();
      delete prefetch.map[oldKey];
    }
  }
  function prefetchEvict(song, level) {
    var key = prefetchKey(song, level);
    if (!prefetch.map[key]) return;
    delete prefetch.map[key];
    prefetch.order = prefetch.order.filter(function (k) { return k !== key; });
  }
  function prefetchCount() {
    var n = Number(X.cfg().preloadCount);
    if (X.cfg().preloadCount == null) n = 2;
    return Math.max(0, Math.min(4, isNaN(n) ? 2 : n));
  }
  function prefetchNeighbors() {
    var count = prefetchCount();
    if (!count) return;
    if (prefetch.timer) { clearTimeout(prefetch.timer); prefetch.timer = null; }
    prefetch.timer = setTimeout(function () {
      prefetch.timer = null;
      var len = state.queue.length;
      if (!len || state.index < 0) return;
      var level = state.level || X.cfg().quality;
      var offsets = [];
      for (var d = 1; d <= count; d++) { offsets.push(d); offsets.push(-d); }
      var seen = {};
      offsets.forEach(function (off) {
        var idx = state.index + off;
        if (idx < 0 || idx >= len) {
          if (state.repeat !== 'list') return;
          idx = ((idx % len) + len) % len;
        }
        if (idx === state.index) return;
        var song = state.queue[idx];
        if (!song || song.local || song.id == null) return;
        var key = prefetchKey(song, level);
        if (seen[key] || prefetch.map[key] || prefetch.inflight[key]) return;
        seen[key] = true;
        prefetch.inflight[key] = true;
        API.playCandidates(song, level).then(function (res) {
          // 竞态修复：异步结果只按发起时的歌曲 id 入缓存，绝不影响当前播放状态
          var list = (res && res.candidates) || [];
          var raw = res && res.raw;
          if (raw && raw.id != null && String(raw.id) !== String(song.id)) return;
          if (list.length) prefetchPut(song, level, list);
        }).catch(function () {}).then(function () { delete prefetch.inflight[key]; });
      });
    }, 320);
  }

  function loadCurrent(autoplay, levelOverride, seekTo) {
    var song = state.queue[state.index];
    if (!song) return;
    var prevSong = state.track;
    var token = ++loadToken;
    var songId = song.id;
    /* 切到不同歌曲时立即停掉上一首，避免新歌无音源/加载慢时旧歌继续播放，
     * 造成“界面换了但声音没换”的假象。 */
    if (prevSong && String(prevSong.id) !== String(song.id)) {
      try { if (audio && !audio.paused) audio.pause(); } catch (e) {}
      state.playing = false;
      try { renderPlayState(); } catch (e) {}
    }
    state.candidateToken = 0;
    state.level = levelOverride || X.cfg().quality;
    state.fallbackStandard = levelOverride === 'standard';
    state.track = song;
    state.candidates = [];
    state.candIndex = 0;
    state.loading = true;
    state.source = '';
    state.lyric = [];
    state.lyricIndex = -1;
    state.cacheRetry = false;
    renderTrack(song);
    renderLyricEmpty();
    X.toast('正在取音：' + song.name, '', 1200);

    var startPos = Math.max(0, Number(seekTo) || 0);
    state.pendingResumePos = startPos;
    var cached = song.local ? null : prefetchGet(song, state.level);
    state.usedCache = !!(cached && cached.length);
    var candidatesPromise = (song.local && song.url)
      ? Promise.resolve({ candidates: [{ url: song.url, source: '本地文件', br: 0 }], raw: null, level: 'local' })
      : (state.usedCache
        ? Promise.resolve({ candidates: cached.slice(0), raw: null, level: state.level, fromCache: true })
        : API.playCandidates(song, state.level));
    candidatesPromise.then(function (res) {
      // 竞态修复：token + 当前 track id 双重校验，旧歌的异步结果直接丢弃
      if (token !== loadToken) return;
      if (!state.track || String(state.track.id) !== String(songId)) return;
      state.candidates = (res && res.candidates) || [];
      state.candIndex = 0;
      if (!res || !res.fromCache) prefetchPut(song, state.level, state.candidates);
      if (startPos > 0) applyPendingSeek(startPos, token);
      if (!state.candidates.length) {
        state.loading = false;
        onAllCandidatesFailed();
        return;
      }
      startCandidate(autoplay, token);
      prefetchNeighbors();
    }).catch(function (err) {
      if (token !== loadToken) return;
      if (!state.track || String(state.track.id) !== String(songId)) return;
      state.loading = false;
      onAllCandidatesFailed();
    });
    if (song.local) applyLocalLyric(song);
    else loadLyric(song);
    savePositionSoon();
  }

  /* 续播定位：等元数据就绪后按保存的秒数跳转（只执行一次，避免旧进度套到新歌上） */
  function applyPendingSeek(seekTo, token) {
    var applied = false;
    function doSeek() {
      if (applied || token !== loadToken) return;
      var dur = Number(audio.duration) || 0;
      var target = Number(seekTo) || 0;
      if (dur > 0 && target > Math.max(0, dur - 1.5)) target = 0;
      if (dur > 0) target = Math.min(target, Math.max(0, dur - 0.5));
      try { audio.currentTime = target; } catch (e) {}
      state.pendingResumePos = 0;
      applied = true;
    }
    audio.addEventListener('loadedmetadata', doSeek);
    audio.addEventListener('canplay', doSeek);
    setTimeout(doSeek, 4000);
  }

  function safePlay(token) {
    var pr = audio.play();
    if (pr && pr.catch) pr.catch(function (err) {
      if (token != null && token !== loadToken) return;
      if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
        if (err.name === 'NotAllowedError') {
          state.playing = false;
          renderPlayState();
          if (fade.pendingIn) restoreAfterFail();
          X.toast('浏览器拦截了自动播放，请再点一次播放', '', 2200);
        }
        return;
      }
      // 音源失效或被浏览器拒绝：交给候选/失败逻辑处理
      onCandidatesFailed();
    });
  }

  function startCandidate(autoplay, token) {
    if (token != null && token !== loadToken) return;
    if (!state.track || !state.queue[state.index] || String(state.track.id) !== String(state.queue[state.index].id)) return;
    var c = state.candidates[state.candIndex];
    if (!c) { onAllCandidatesFailed(); return; }
    state.candidateToken = token == null ? loadToken : token;
    state.source = c.source || '';
    audio.src = c.url;
    audio.defaultPlaybackRate = state.speed || 1;
    audio.playbackRate = state.speed || 1;
    audio.load();
    if (autoplay) safePlay(state.candidateToken);
  }

  function onCandidatesFailed() {
    if (state.candidateToken !== loadToken) return;
    if (state.candIndex + 1 < state.candidates.length) {
      state.candIndex++;
      startCandidate(true);
      return;
    }
    onAllCandidatesFailed();
  }
  function onAllCandidatesFailed() {
    if (state.candidates.length && state.candidateToken !== loadToken) return;
    state.loading = false;
    try { X.toast('《' + ((state.track && state.track.name) || '当前歌曲') + '》暂无可用音源', 'err', 2600); } catch (e) {}
    if (fade.pendingIn) restoreAfterFail();
    // 预加载缓存里的地址可能过期：清掉缓存重取一次，避免误判“无音源”
    if (state.usedCache && !state.cacheRetry && state.track && !state.track.local) {
      state.cacheRetry = true;
      var keep = Math.max(0, Number(audio.currentTime) || 0);
      prefetchEvict(state.track, state.level);
      loadCurrent(true, null, keep > 1 ? keep : 0);
      return;
    }
    // 游客请求了高音质但拿不到地址：退回标准音质重试当前曲目
    if (!API.isLoggedIn() && state.level !== 'standard' && !state.fallbackStandard) {
      state.fallbackStandard = true;
      X.toast('未登录时无法使用该音质，已改用标准音质', '', 2200);
      loadCurrent(true, 'standard');
      return;
    }
    failStreak++;
    if (failStreak >= 2) {
      failStreak = 0;
      if (skipTimer) { clearTimeout(skipTimer); skipTimer = null; }
      audio.pause();
      state.playing = false;
      renderPlayState();
      X.toast('连续多首无法获取音源，已暂停播放。请降低音质或登录后重试', 'err', 3500);
      return;
    }
    if (skipTimer) return;
    X.toast('该曲目暂无可用音源，已跳过', 'err');
    skipTimer = setTimeout(function () {
      skipTimer = null;
      next();
    }, 900);
  }

  audio.addEventListener('error', function () {
    if (!audio.src) return;
    onCandidatesFailed();
  });
  audio.addEventListener('loadedmetadata', function () {
    state.loading = false;
    audio.playbackRate = state.speed || 1;
    updateDuration();
  });
  audio.addEventListener('playing', function () {
    failStreak = 0;
    fadeInNew();
  });
  audio.addEventListener('timeupdate', function () {
    updateProgress();
    syncLyric(audio.currentTime);
    pushDeskLyric(false);
  });
  audio.addEventListener('play', function () {
    state.playing = true;
    pushDeskLyric(true);
    audio.playbackRate = state.speed || 1;
    if (window.History && state.track) window.History.addPlay(state.track);
    renderPlayState();
    emit('play', state.track);
    if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
  });
  audio.addEventListener('pause', function () {
    state.playing = false;
    if (fade.active && !fade.pendingIn && !state.loading) restoreAfterFail();
    pushDeskLyric(true);
    renderPlayState();
    emit('pause', state.track);
    savePositionNow();
    if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused';
  });
  audio.addEventListener('ended', function () { onEnded(); });
  audio.addEventListener('volumechange', function () {
    state.muted = audio.muted;
    renderVolume();
  });

  function onEnded() {
    if (state.candidateToken !== loadToken) return;
    savePositionNow();
    if (state.repeat === 'one') {
      try { audio.currentTime = 0; } catch (e) {}
      safePlay();
      return;
    }
    switchTrack(function () { next(true); }, 'ended');
  }

  function next(auto) {
    if (!state.queue.length) return;
    if (state.repeat === 'shuffle') {
      if (state.shuffleOrder.length !== state.queue.length || state.shufflePos >= state.shuffleOrder.length - 1) {
        buildShuffle(state.index);
        state.shufflePos = 0;
      }
      state.shufflePos++;
      state.index = state.shuffleOrder[state.shufflePos];
    } else if (state.index + 1 >= state.queue.length) {
      if (state.repeat === 'list') state.index = 0;
      else { audio.pause(); return; }
    } else {
      state.index++;
    }
    loadCurrent(true);
    emit('queue', state.queue);
  }
  function prev(force) {
    if (!state.queue.length) return;
    if (!force && audio.currentTime > 4) { audio.currentTime = 0; return; }
    if (state.repeat === 'shuffle') {
      if (!state.shuffleOrder.length || state.shuffleOrder.length !== state.queue.length) buildShuffle(state.index);
      state.shufflePos = state.shufflePos - 1 < 0 ? state.shuffleOrder.length - 1 : state.shufflePos - 1;
      state.index = state.shuffleOrder[state.shufflePos];
    } else {
      state.index = state.index - 1 < 0 ? state.queue.length - 1 : state.index - 1;
    }
    loadCurrent(true);
    emit('queue', state.queue);
  }
  function requestNext() { switchTrack(function () { next(); }); }
  function requestPrev() {
    if (!state.queue.length) return;
    if (audio.currentTime > 4) { audio.currentTime = 0; return; }
    switchTrack(function () { prev(true); });
  }
  function toggle() {
    if (!state.track) { X.toast('请先选择一首曲子'); return; }
    // 没有音源，或上次音源加载失败：重新取音，避免“点了没反应”
    if (!audio.src || audio.error || state.candidates.length === 0) {
      loadCurrent(true);
      // 某些浏览器在重载后仍会拒绝首次 play，再补一次
      setTimeout(function () {
        if (audio.paused && state.track && !audio.error) safePlay();
      }, 1500);
      return;
    }
    if (audio.paused) safePlay(); else audio.pause();
  }
  function seek(ratio) {
    if (!audio.duration) return;
    audio.currentTime = Math.max(0, Math.min(1, ratio)) * audio.duration;
  }
  function setVolume(v) {
    if (fade.active || fade.pendingIn) fadeStop();
    v = Math.max(0, Math.min(1, v));
    audio.volume = v;
    audio.muted = v === 0 ? true : false;
    var patch = { volume: v };
    if (state.kind === 'radio') patch.volumeRadio = v;
    else patch.volumeMusic = v;
    X.saveCfg(patch);
    renderVolume();
  }
  function toggleMute() {
    if (fade.active || fade.pendingIn) fadeStop();
    audio.muted = !audio.muted;
    renderVolume();
  }
  function buildShuffle(start) {
    var arr = [];
    for (var i = 0; i < state.queue.length; i++) if (i !== start) arr.push(i);
    for (var j = arr.length - 1; j > 0; j--) {
      var k = Math.floor(Math.random() * (j + 1));
      var t = arr[j]; arr[j] = arr[k]; arr[k] = t;
    }
    state.shuffleOrder = [start].concat(arr);
    state.shufflePos = 0;
  }

  function setRepeat(mode) {
    if (['list', 'one', 'shuffle'].indexOf(mode) < 0) return;
    state.repeat = mode;
    if (mode === 'shuffle') buildShuffle(state.index < 0 ? 0 : state.index);
    else { state.shuffleOrder = []; state.shufflePos = 0; }
    renderRepeat();
  }

  function cyclePlayMode() {
    var order = ['list', 'one', 'shuffle'];
    var next = order[(order.indexOf(state.repeat) + 1) % order.length];
    setRepeat(next);
    X.toast(next === 'list' ? '列表循环' : next === 'one' ? '单曲循环' : '随机播放', '', 1200);
  }

  function toggleShuffle() {
    setRepeat(state.repeat === 'shuffle' ? 'list' : 'shuffle');
    X.toast(state.repeat === 'shuffle' ? '随机播放' : '列表循环', '', 1200);
  }

  function toggleRepeat() {
    setRepeat(state.repeat === 'one' ? 'list' : 'one');
    X.toast(state.repeat === 'one' ? '单曲循环' : '列表循环', '', 1200);
  }

  /* ---------- 渲染 ---------- */
  function coverSrc(url, size) {
    var u = String(url || '');
    if (!u) return '';
    // 本地封面走 /xy-media 相对地址、内嵌封面是 data:，都不该再拼网易云尺寸参数
    if (/^(data:|blob:|\/xy-media)/i.test(u)) return u;
    return X.picUrl(u, size || 200);
  }
  function setCoverImg(img, fallback, url, size) {
    if (!img) return;
    var src = coverSrc(url, size || 200);
    var box = img.closest('.cover') || img.parentElement;
    if (box) box.classList.remove('imgfail');
    if (!src) { img.removeAttribute('src'); if (box) box.classList.add('imgfail'); return; }
    var prev = img.getAttribute('src') || '';
    if (box && prev && prev !== src && !box.classList.contains('imgfail')) {
      /* 旧封面留一层残影淡出，新封面上浮+缩放淡入，避免切歌时封面“闪一下” */
      var ghost = document.createElement('img');
      ghost.className = 'cover-ghost';
      ghost.alt = '';
      ghost.src = prev;
      box.appendChild(ghost);
      box.classList.remove('track-change');
      void box.offsetWidth;
      box.classList.add('track-change');
      setTimeout(function () { if (ghost.parentNode) ghost.parentNode.removeChild(ghost); }, 560);
      setTimeout(function () { if (box) box.classList.remove('track-change'); }, 620);
    }
    img.onerror = function () { if (box) box.classList.add('imgfail'); };
    img.src = src;
  }

  function renderQueueIfOpen() {
    var q = $('#queue');
    if (q && !q.hidden) renderQueue();
  }

  function renderTrack(song) {
    if (!song) return;
    // 竞态修复：只渲染当前曲目，旧曲异步回调一律丢弃
    if (state.track && String(song.id) !== String(state.track.id)) return;
    var first = !trackRenderKey;
    var key = String(song.id) + '|' + String(song.name);
    trackRenderKey = key;
    function swapText(el, text) {
      if (!el) return;
      el.textContent = text;
      if (first || !key) return;
      el.classList.remove('track-swap');
      void el.offsetWidth;
      el.classList.add('track-swap');
    }
    swapText($('#pbTitle'), song.name);
    swapText($('#pbSub'), song.artist + (song.album ? ' · ' + song.album : ''));
    setCoverImg($('#pbImg'), null, song.cover, 200);
    swapText($('#pfTitle'), song.name);
    swapText($('#pfSub'), song.artist + (song.album ? ' · ' + song.album : ''));
    setCoverImg($('#pfImg'), null, song.cover, 600);
    var bg = $('#pfBg');
    if (bg) bg.style.backgroundImage = song.cover ? 'url("' + coverSrc(song.cover, 600) + '")' : 'none';
    document.title = song.name + ' - ' + song.artist + ' · Undula';
    renderLike(song);
    updateMediaSession(song);
    renderQueueIfOpen();
    emit('track', song);
  }

  function updateMediaSession(song) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.name, artist: song.artist, album: song.album,
        artwork: song.cover ? [{ src: coverSrc(song.cover, 400), sizes: '400x400', type: 'image/jpeg' }] : []
      });
      navigator.mediaSession.setActionHandler('play', function () { audio.play(); });
      navigator.mediaSession.setActionHandler('pause', function () { audio.pause(); });
      navigator.mediaSession.setActionHandler('previoustrack', requestPrev);
      navigator.mediaSession.setActionHandler('nexttrack', requestNext);
      navigator.mediaSession.setActionHandler('seekto', function (d) { if (d.seekTime != null) audio.currentTime = d.seekTime; });
    } catch (e) {}
  }

  function renderLike(song) {
    var btn = $('#pbLike');
    if (!btn) return;
    var liked = !!(window.Fav && window.Fav.has(song.id)) || !!(window.XY_LIKES && window.XY_LIKES[song.id]);
    btn.innerHTML = '<svg class="ico"><use href="#i-heart' + (liked ? '-fill' : '') + '"></use></svg>';
    btn.classList.toggle('on', liked);
  }

  function renderPlayState() {
    var bar = $('#playerBar');
    if (bar) bar.classList.toggle('playing', state.playing);
    var pbc = $('#pbCover');
    if (pbc) pbc.classList.toggle('playing', state.playing);
    if (state.playing && X.cfg().eqEnabled) ensureEq();
    var icon = state.playing ? 'pause' : 'play';
    ['#btnPlay', '#pfPlay'].forEach(function (sel) {
      var b = $(sel);
      if (b) b.innerHTML = '<svg class="ico"><use href="#i-' + icon + '"></use></svg>';
    });
    var pf = $('#pfCoverWrap');
    if (pf) pf.classList.toggle('playing', state.playing);
    if (navigator.mediaSession) navigator.mediaSession.playbackState = state.playing ? 'playing' : 'paused';
  }

  function renderRepeat() {
    var mode = state.repeat;
    var icon = mode === 'one' ? 'repeat-one' : mode === 'shuffle' ? 'shuffle' : 'repeat';
    var label = mode === 'one' ? '单曲循环' : mode === 'shuffle' ? '随机播放' : '列表循环';
    ['#btnRepeat', '#pfRepeat'].forEach(function (sel) {
      var b = $(sel);
      if (!b) return;
      b.classList.toggle('on', mode !== 'list');
      b.innerHTML = '<svg class="ico"><use href="#i-' + icon + '"></use></svg>';
      b.title = label + '（点击切换）';
      b.setAttribute('aria-label', label);
      b.setAttribute('data-mode', mode);
    });
  }

  function renderVolume() {
    var v = audio.muted ? 0 : audio.volume;
    ['#volumeFill', '#volumeDot'].forEach(function (sel) {
      var el = $(sel);
      if (!el) return;
      if (sel.indexOf('Fill') > 0) el.style.width = (v * 100) + '%';
      else el.style.left = (v * 100) + '%';
    });
    var btn = $('#btnMute');
    if (btn) btn.innerHTML = '<svg class="ico"><use href="#i-' + (audio.muted || v === 0 ? 'mute' : 'volume') + '"></use></svg>';
  }

  function ratio() { return audio.duration ? audio.currentTime / audio.duration : 0; }
  function updateProgress() {
    var r = ratio();
    ['#progress', '#pfProgress'].forEach(function (id) {
      var wrap = $(id);
      if (!wrap) return;
      var fill = wrap.querySelector('.range-fill');
      var dot = wrap.querySelector('.range-dot');
      if (fill) fill.style.width = (r * 100) + '%';
      if (dot) dot.style.left = (r * 100) + '%';
    });
    var cur = X.fmtTime(audio.currentTime);
    var t1 = $('#tCur'), t2 = $('#pfCur');
    if (t1) t1.textContent = cur;
    if (t2) t2.textContent = cur;
  }
  function updateDuration() {
    var d = X.fmtTime(audio.duration || (state.track ? state.track.duration / 1000 : 0));
    var a = $('#tDur'), b = $('#pfDur');
    if (a) a.textContent = d;
    if (b) b.textContent = d;
  }

  /* ---------- 歌词 ---------- */
  function parseLrc(text) {
    var out = [];
    if (!text) return out;
    text.split(/\r?\n/).forEach(function (line) {
      var times = [];
      var re = /\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g, m;
      while ((m = re.exec(line))) {
        var ms = m[3] ? Number(('0.' + m[3]) * 1000) : 0;
        times.push(Number(m[1]) * 60 + Number(m[2]) + ms / 1000);
      }
      var content = line.replace(/\[[^\]]*\]/g, '').trim();
      if (!content) return;
      if (times.length) times.forEach(function (t) { out.push({ t: t, s: content }); });
    });
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }

  /* ---------- 桌面歌词（Electron 独立置顶窗口） ---------- */
  var deskLyricApi = (window.xyDesktop && window.xyDesktop.desktopLyric) ? window.xyDesktop.desktopLyric : null;
  var deskLyricState = { open: false, lastKey: '', lastAt: 0 };
  function deskLyricPayload() {
    var track = state.track;
    if (!track) return null;
    var lines = state.lyric || [];
    var idx = state.lyricIndex;
    var line = idx >= 0 ? lines[idx] : lines[0];
    var nextLine = idx >= 0 ? lines[idx + 1] : (lines[1] || null);
    return {
      title: track.name || '',
      artist: track.artist || '',
      line: line ? line.s : '',
      tr: line && line.tr ? line.tr : '',
      next: nextLine ? nextLine.s : '',
      playing: !!state.playing,
      progress: audio.duration ? (audio.currentTime / audio.duration) : 0,
      duration: audio.duration || 0,
      theme: (typeof X !== 'undefined' && X.cfg) ? X.cfg().theme : 'night'
    };
  }
  function pushDeskLyric(force) {
    if (!deskLyricApi || !deskLyricState.open) return;
    var payload = deskLyricPayload();
    if (!payload) return;
    var now = Date.now();
    var key = payload.title + '|' + payload.line + '|' + payload.tr + '|' + (payload.playing ? 1 : 0);
    if (!force && key === deskLyricState.lastKey && now - deskLyricState.lastAt < 900) return;
    if (!force && key === deskLyricState.lastKey && now - deskLyricState.lastAt < 250) return;
    deskLyricState.lastKey = key;
    deskLyricState.lastAt = now;
    try { deskLyricApi.send(payload); } catch (e) {}
  }
  function paintDeskLyricBtn() {
    var b = $('#btnDeskLyric');
    if (!b) return;
    b.hidden = false;
    b.classList.toggle('on', !!deskLyricState.open);
    b.classList.toggle('debug', !deskLyricApi);
    b.title = deskLyricApi
      ? (deskLyricState.open ? '关闭桌面歌词' : '开启桌面歌词')
      : '桌面歌词：桌面版可用（当前为调试入口）';
    b.setAttribute('aria-pressed', deskLyricState.open ? 'true' : 'false');
  }
  function toggleDesktopLyric() {
    if (!deskLyricApi) { X.toast('桌面歌词需要 Electron 桌面版，当前为调试入口（网页版不显示独立歌词窗）'); return; }
    deskLyricApi.toggle().then(function (st) {
      deskLyricState.open = !!(st && st.open);
      if (deskLyricState.open) pushDeskLyric(true);
      paintDeskLyricBtn();
      X.toast(deskLyricState.open ? '桌面歌词已开启' : '桌面歌词已关闭');
    }).catch(function () { X.toast('桌面歌词操作失败', 'err'); });
  }
  if (deskLyricApi) {
    deskLyricApi.isOpen().then(function (st) { deskLyricState.open = !!(st && st.open); paintDeskLyricBtn(); }).catch(function () {});
    deskLyricApi.onState(function (st) {
      if (!st) return;
      deskLyricState.open = !!st.open;
      if (deskLyricState.open) pushDeskLyric(true);
      paintDeskLyricBtn();
    });
    deskLyricApi.onControl(function (action) {
      if (action === 'toggle') toggle();
      else if (action === 'prev') requestPrev();
      else if (action === 'next') requestNext();
    });
  }

  /* ---------- 逐字歌词（YRC） ---------- */
  // YRC 行格式：[行开始ms,行时长ms](字开始ms,字时长ms,0)字 ...；另外还有 JSON 元信息行
  function parseYrc(text) {
    var out = [];
    if (!text) return out;
    text.split(/\r?\n/).forEach(function (raw) {
      var line = String(raw || '').trim();
      if (!line) return;
      if (line.charAt(0) === '{') {
        try {
          var j = JSON.parse(line);
          var credit = (j.c || []).map(function (x) { return x.tx || ''; }).join('').trim();
          if (credit) out.push({ t: (Number(j.t) || 0) / 1000, s: credit, words: [] });
        } catch (e) {}
        return;
      }
      var head = /^\[(\d+),(\d+)\]/.exec(line);
      if (!head) return;
      var lineStart = Number(head[1]) / 1000;
      var lineDur = Number(head[2]) / 1000;
      var rest = line.slice(head[0].length);
      var words = [];
      var re = /\((\d+),(\d+),-?\d+\)([^()]*)/g, w;
      while ((w = re.exec(rest))) {
        var tx = w[3];
        if (!tx) continue;
        words.push({ t: Number(w[1]) / 1000, d: Number(w[2]) / 1000, s: tx });
      }
      var textLine = words.map(function (x) { return x.s; }).join('').trim() || rest.replace(/\(\d+,\d+,-?\d+\)/g, '').trim();
      if (!textLine) return;
      if (!words.length) words = [{ t: lineStart, d: lineDur, s: textLine }];
      out.push({ t: lineStart, d: lineDur, s: textLine, words: words });
    });
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }
  function nearestTranslation(trLines, time) {
    if (!trLines || !trLines.length) return '';
    var best = '', diff = 0.9;
    for (var i = 0; i < trLines.length; i++) {
      var d = Math.abs(trLines[i].t - time);
      if (d < diff) { diff = d; best = trLines[i].s; }
    }
    return best;
  }
  var wordRaf = null;
  function paintWords(time, idx) {
    var line = state.lyric[idx];
    if (!line || !line.words || !line.words.length) return;
    var wi = -1;
    for (var i = 0; i < line.words.length; i++) { if (line.words[i].t <= time + 0.02) wi = i; else break; }
    var key = idx + ':' + wi;
    if (state.wordKey === key) return;
    state.wordKey = key;
    ['#lyricBody', '#pfLyric', '#pageLyric'].forEach(function (sel) {
      var root = $(sel);
      if (!root) return;
      var node = root.querySelector('.lyric-line[data-i="' + idx + '"]');
      if (!node) return;
      var ws = node.querySelectorAll('.lyric-word');
      for (var k = 0; k < ws.length; k++) {
        ws[k].classList.toggle('sung', k < wi);
        ws[k].classList.toggle('cur', k === wi);
      }
    });
  }
  function wordLoop() {
    wordRaf = null;
    if (!state.hasYrc) return;
    paintWords(audio.currentTime || 0, state.lyricIndex);
    if (!audio.paused) wordRaf = requestAnimationFrame(wordLoop);
  }
  function ensureWordTicker() {
    if (wordRaf || !state.hasYrc) return;
    wordRaf = requestAnimationFrame(wordLoop);
  }
  function lyricLineHTML(l, i, showTr) {
    var inner;
    if (l.words && l.words.length && X.cfg().yrc !== false) {
      inner = l.words.map(function (w, wi) {
        return '<span class="lyric-word" data-wi="' + wi + '">' + X.esc(w.s) + '</span>';
      }).join('');
    } else {
      inner = X.esc(l.s);
    }
    return '<div class="lyric-line" data-i="' + i + '" data-t="' + l.t + '">' +
      '<span class="lyric-orig">' + inner + '</span>' +
      (showTr && l.tr ? '<span class="lyric-tr">' + X.esc(l.tr) + '</span>' : '') + '</div>';
  }
  function lyricHTML(showTr) {
    if (!state.lyric.length) return '';
    return state.lyric.map(function (l, i) { return lyricLineHTML(l, i, showTr); }).join('');
  }

  /* 歌词落盘：统一入口，逐字 / 翻译 / 普通歌词都由这里写入 state */
  function applyLyricText(lrcText, trText, yrcText) {
    var trLines = parseLrc(trText || '');
    var lrcLines = parseLrc(lrcText || '').map(function (l) {
      return { t: l.t, s: l.s, tr: nearestTranslation(trLines, l.t) };
    });
    var yrcLines = yrcText ? parseYrc(yrcText) : [];
    var timedYrc = yrcLines.filter(function (l) { return l.words && l.words.length; });
    if (timedYrc.length && X.cfg().yrc !== false) {
      state.lyric = yrcLines.map(function (l) {
        return {
          t: l.t, s: l.s, d: l.d, words: l.words || [],
          tr: (l.words && l.words.length) ? nearestTranslation(trLines, l.t) : ''
        };
      });
      state.hasYrc = true;
      state.wordKey = '';
    } else {
      state.lyric = lrcLines;
      state.hasYrc = false;
    }
    state.lyricIndex = -1;
    renderLyric();
    ensureWordTicker();
    deskLyricState.lastKey = '';
    pushDeskLyric(true);
  }
  function isYrcText(text) {
    return /^\s*\[\d+\s*,\s*\d+\]/m.test(String(text || ''));
  }
  /* 本地音乐：歌词来自扫描标签 / 同名 .lrc / .yrc，不需要请求接口 */
  function applyLocalLyric(song) {
    var lrc = song.lyric || '';
    var word = song.wordLyric || '';
    if (!word && isYrcText(lrc)) { word = lrc; lrc = ''; }
    if (!lrc && !word) { renderLyricEmpty(); return; }
    applyLyricText(lrc || word, song.translation || '', word);
  }
  function loadLyric(song) {
    var songId = song && song.id;
    if (!songId) return;
    if (song.local || song.local === undefined && String(songId).indexOf('local:') === 0) {
      applyLocalLyric(song);
      return;
    }
    var token = loadToken;
    // 同时请求普通歌词（含翻译）与新版歌词接口（含逐字 YRC）
    Promise.all([
      API.api('/lyric', { id: songId }).catch(function () { return null; }),
      API.api('/lyric/new', { id: songId }).catch(function () { return null; })
    ]).then(function (res) {
      // 竞态修复：token + 当前 track id 双重校验（旧歌返回一律丢弃）
      if (token !== loadToken) return;
      if (!state.track || String(state.track.id) !== String(songId)) return;
      var body = res[0] || {};
      var nb = res[1] || {};
      var lrc = (body.lrc && body.lrc.lyric) || (nb.lrc && nb.lrc.lyric) || '';
      var tlrc = (body.tlyric && body.tlyric.lyric) || (nb.tlyric && nb.tlyric.lyric) || '';
      var yrcText = (nb.yrc && nb.yrc.lyric) || '';
      applyLyricText(lrc, tlrc, yrcText);
    }).catch(function () {
      if (token !== loadToken) return;
      if (!state.track || String(state.track.id) !== String(songId)) return;
      renderLyricEmpty();
    });
  }

  function renderLyricEmpty() {
    state.lyric = [];
    state.hasYrc = false;
    state.wordKey = '';
    deskLyricState.lastKey = '';
    pushDeskLyric(true);
    var a = $('#lyricBody'), b = $('#pfLyric');
    if (a) a.innerHTML = '<div class="lrc-empty">暂无歌词</div>';
    if (b) b.innerHTML = '<div class="lrc-empty">暂无歌词</div>';
    var head = $('#lyricHead');
    if (head) head.textContent = state.track ? state.track.name : '歌词';
  }

  function renderLyric() {
    var showTr = X.cfg().showTranslation !== false;
    var html = lyricHTML(showTr) || '<div class="lrc-empty">纯音乐，请静听</div>';
    var a = $('#lyricBody'), b = $('#pfLyric'), c = $('#pageLyric');
    if (a) a.innerHTML = html;
    if (b) b.innerHTML = html;
    if (c) c.innerHTML = html;
    bindLyricClick(c);
    var head = $('#lyricHead');
    if (head && state.track) head.textContent = state.track.name + (state.hasYrc ? ' · 逐字' : '');
    bindLyricClick(a);
    bindLyricClick(b);
    state.lyricIndex = -1;
  }

  function bindLyricClick(root) {
    if (!root) return;
    root.onclick = function (e) {
      var line = e.target.closest('.lyric-line');
      if (!line) return;
      audio.currentTime = Number(line.getAttribute('data-t')) || 0;
      if (audio.paused) audio.play();
    };
  }

  function syncLyric(time) {
    if (!state.lyric.length) return;
    var idx = state.lyricIndex;
    var sameLine = idx >= 0 && state.lyric[idx] && time >= state.lyric[idx].t && (!state.lyric[idx + 1] || time < state.lyric[idx + 1].t);
    if (!sameLine) {
    var lo = 0, hi = state.lyric.length - 1, found = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (state.lyric[mid].t <= time) { found = mid; lo = mid + 1; } else hi = mid - 1;
    }
    if (found === state.lyricIndex) {
      if (state.hasYrc) ensureWordTicker();
      return;
    }
    state.lyricIndex = found;
    state.wordKey = '';
    deskLyricState.lastKey = '';
    pushDeskLyric(true);
    ['#lyricBody', '#pfLyric', '#pageLyric'].forEach(function (sel) {
      var root = $(sel);
      if (!root) return;
      var old = root.querySelector('.lyric-line.on');
      if (old) {
        old.classList.remove('on');
        old.classList.add('leaving');
        setTimeout(function () { old.classList.remove('leaving'); }, 560);
      }
      var node = root.querySelector('.lyric-line[data-i="' + found + '"]');
      if (node) {
        node.classList.remove('leaving');
        node.classList.add('on');
        var panelOpen = !$('#lyricPanel').hidden || !$('#playerFull').hidden || sel === '#pageLyric';
        if (panelOpen) {
          if (window.XY.LyricScroll) XY.LyricScroll.center(root, node);
          else root.scrollTop = node.offsetTop - root.clientHeight / 2 + node.clientHeight / 2;
        }
      }
    });
    }
    if (state.hasYrc) {
      paintWords(time, state.lyricIndex);
      ensureWordTicker();
    }
  }

  /* ---------- 进度条拖动 ---------- */
  function bindRange(wrapId, onRatio) {
    var wrap = $(wrapId);
    if (!wrap) return;
    var dragging = false;
    function ratioAt(e) {
      var rect = wrap.getBoundingClientRect();
      var x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
      return Math.max(0, Math.min(1, x / rect.width));
    }
    function start(e) {
      dragging = true;
      wrap.classList.add('act');
      onRatio(ratioAt(e), true);
      e.preventDefault();
    }
    function move(e) {
      if (!dragging) return;
      onRatio(ratioAt(e), true);
      e.preventDefault();
    }
    function end(e) {
      if (!dragging) return;
      dragging = false;
      wrap.classList.remove('act');
      onRatio(ratioAt(e.touches && e.touches[0] ? e : e), false);
    }
    wrap.addEventListener('pointerdown', start);
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', end);
  }

  function updateSeekVisual(r) {
    ['#progress', '#pfProgress'].forEach(function (id) {
      var wrap = $(id);
      if (!wrap) return;
      var fill = wrap.querySelector('.range-fill');
      var dot = wrap.querySelector('.range-dot');
      if (fill) fill.style.width = (r * 100) + '%';
      if (dot) dot.style.left = (r * 100) + '%';
    });
  }

  function bindAll() {
    bindRange('#progress', function (r, live) { updateSeekVisual(r); if (!live) seek(r); });
    bindRange('#pfProgress', function (r, live) { updateSeekVisual(r); if (!live) seek(r); });
    bindRange('#volume', function (r, live) { setVolume(r); });
    X.on($('#btnPlay'), 'click', toggle);
    X.on($('#pfPlay'), 'click', toggle);
    X.on($('#btnPrev'), 'click', requestPrev);
    X.on($('#btnNext'), 'click', requestNext);
    X.on($('#pfPrev'), 'click', requestPrev);
    X.on($('#pfNext'), 'click', requestNext);
    X.on($('#btnRepeat'), 'click', cyclePlayMode);
    X.on($('#pfRepeat'), 'click', cyclePlayMode);
    X.on($('#btnMute'), 'click', toggleMute);
    X.on($('#pbLike'), 'click', function () { likeCurrent(); });
    X.on($('#btnQueue'), 'click', function () { toggleQueue(); });
    X.on($('#btnDownload'), 'click', downloadCurrent);
    X.on($('#pfQueue'), 'click', function () { toggleQueue(); });
    X.on($('#queueClose'), 'click', function () { toggleQueue(false); });
    X.on($('#queueSave'), 'click', function () { window.Manage.saveQueueAsPlaylist(); });
    X.on($('#queueManage'), 'click', toggleQueueManage);
    X.on($('#queueSelDel'), 'click', deleteSelected);
    X.on($('#queueSelAll'), 'click', toggleSelectAll);
    X.on($('#queueClear'), 'click', function () { window.Manage && window.Manage.clearQueue(); });
    X.on($('#btnSpeed'), 'click', function () { openSpeed(); });
    X.on($('#btnLyric'), 'click', function () { toggleLyric(); });
    X.on($('#lyricClose'), 'click', function () { toggleLyric(false); });
    X.on($('#lyricEq'), 'click', function () { openEq(); });
    paintDeskLyricBtn();
    var topDeskBtn = $('#btnDeskLyric');
    if (topDeskBtn) {
      X.on(topDeskBtn, 'click', function () { toggleDesktopLyric(); });
    }
    var lyricDeskBtn = $('#lyricDesk');
    if (lyricDeskBtn) {
      lyricDeskBtn.hidden = false;
      lyricDeskBtn.classList.toggle('debug', !deskLyricApi);
      X.on(lyricDeskBtn, 'click', function () { toggleDesktopLyric(); });
    }
    X.on($('#pfEq'), 'click', function () { openEq(); });
    X.on($('#lyricPageBtn'), 'click', function () { toggleLyric(false); location.hash = '#/lyrics'; });
    X.on($('#pfLyricPage'), 'click', function () { closeFull(); location.hash = '#/lyrics'; });
    X.on($('#pfSettings'), 'click', function () { openPlaySettings(); });
    X.on($('#pfDown'), 'click', closeFull);
    X.on($('#pbCover'), 'click', openLyricPage);
    X.on($('#pbTitle'), 'click', openLyricPage);
    X.on(document.querySelector('.pb-left'), 'click', function (e) {
      if (!e.target.closest('#pbLike')) openLyricPage();
    });
    document.addEventListener('keydown', function (e) {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (e.code === 'Space') { e.preventDefault(); toggle(); }
      else if (e.code === 'ArrowRight' && e.shiftKey) { e.preventDefault(); requestNext(); }
      else if (e.code === 'ArrowLeft' && e.shiftKey) { e.preventDefault(); requestPrev(); }
    });
    document.addEventListener('xy:like', function (e) {
      var d = e.detail || {};
      if (state.track && String(state.track.id) === String(d.id)) renderLike(state.track);
    });
    audio.volume = kindVolume(state.kind);
    renderVolume(); renderRepeat(); renderPlayState();
    startProgressCache();
  }

  function likeCurrent() {
    var song = state.track;
    if (!song) return;
    if (!API.isLoggedIn()) {
      X.toast('登录后才能收藏歌曲', 'err');
      return;
    }
    var liked = !(window.XY_LIKES && window.XY_LIKES[song.id]);
    API.api('/like', { id: song.id, like: liked }).then(function () {
      window.XY_LIKES = window.XY_LIKES || {};
      window.XY_LIKES[song.id] = liked;
      renderLike(song);
      document.dispatchEvent(new CustomEvent('xy:like', { detail: { id: song.id, liked: liked } }));
      X.toast(liked ? '已收藏' : '已取消收藏');
    }).catch(function (err) { X.toast(err.message, 'err'); });
  }

  /* 侧栏开合动画：先 display，再下一帧加 .open，让 transform 过渡真正跑起来 */
  var panelTimers = {};
  function openPanel (el) {
    if (!el) return;
    clearTimeout(panelTimers[el.id]);
    el.hidden = false;
    void el.offsetWidth;
    requestAnimationFrame(function () { el.classList.add('open'); });
  }
  function closePanel (el) {
    if (!el) return;
    el.classList.remove('open');
    clearTimeout(panelTimers[el.id]);
    panelTimers[el.id] = setTimeout(function () { el.hidden = true; }, 380);
  }
  function toggleQueue(force) {
    var q = $('#queue');
    var show = typeof force === 'boolean' ? force : !q.classList.contains('open');
    if (show) { toggleLyric(false); renderQueue(); openPanel(q); }
    else closePanel(q);
  }
  function toggleLyric(force) {
    var p = $('#lyricPanel');
    var show = typeof force === 'boolean' ? force : !p.classList.contains('open');
    if (show) { toggleQueue(false); renderLyric(); openPanel(p); }
    else closePanel(p);
  }
  function reloadCurrent() {
    if (!state.track) return;
    var t = audio.currentTime || 0;
    var playing = !audio.paused;
    if (fade.active || fade.pendingIn) fadeStop();
    loadCurrent(playing, null, t);
  }

  function openLyricPage() {
    if (window.innerWidth <= 820) openFull();
    else location.hash = '#/lyrics';
  }

  function openFull() {
    if (window.innerWidth > 820) return;
    var f = $('#playerFull');
    f.hidden = false;
    document.body.style.overflow = 'hidden';
    updateProgress();
    if (state.lyric.length) renderLyric();
  }
  function closeFull() {
    $('#playerFull').hidden = true;
    document.body.style.overflow = '';
  }

  function renderQueue() {
    var box = $('#queueList');
    if (!box) return;
    var manage = state.queueManage;
    $('#queueCount').textContent = state.queue.length + ' 首';
    var selCount = Object.keys(state.queueSel).filter(function (k) { return state.queueSel[k]; }).length;
    var delBtn = $('#queueSelDel');
    if (delBtn) {
      delBtn.hidden = !manage;
      delBtn.textContent = '删除所选' + (selCount ? '（' + selCount + '）' : '');
    }
    var manageBtn = $('#queueManage');
    if (manageBtn) manageBtn.textContent = manage ? '完成' : '管理';
    var allBtn = $('#queueSelAll');
    if (allBtn) {
      allBtn.hidden = !manage || !state.queue.length;
      allBtn.textContent = (manage && selCount > 0 && selCount >= state.queue.length) ? '取消全选' : '全选';
    }

    box.innerHTML = state.queue.map(function (s, i) {
      var sel = !!state.queueSel[i];
      var mark = manage
        ? '<span class="qcheck' + (sel ? ' on' : '') + '">' + (sel ? '<svg class="ico"><use href="#i-check"></use></svg>' : '') + '</span>'
        : '<span class="row-idx">' + (i + 1) + '</span>';
      return '<div class="row' + (i === state.index ? ' playing' : '') + (sel ? ' sel' : '') + '" data-qi="' + i + '">' +
        mark +
        X.cover(s.cover, { size: 80, title: s.name }) +
        '<div class="row-main"><div class="row-t">' + X.esc(s.name) + '</div><div class="row-s">' + X.esc(s.artist) + '</div></div>' +
        '<div class="row-act"><button class="icon-btn sm" data-qdel="' + i + '" title="移除"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
        '</div>';
    }).join('');

    box.onclick = function (e) {
      var del = e.target.closest('[data-qdel]');
      if (del) {
        var di = Number(del.getAttribute('data-qdel'));
        state.queue.splice(di, 1);
        state.queueSel = {};
        if (di < state.index) state.index--;
        else if (di === state.index) state.index = Math.min(state.index, state.queue.length - 1);
        renderQueue(); emit('queue', state.queue);
        return;
      }
      var row = e.target.closest('[data-qi]');
      if (!row) return;
      var idx = Number(row.getAttribute('data-qi'));
      if (state.queueManage) {
        state.queueSel[idx] = !state.queueSel[idx];
        renderQueue();
        return;
      }
      if (state.index === idx && audio.src && !audio.paused) return;
      switchTrack(function () { state.index = idx; loadCurrent(true); renderQueue(); });
    };
  }

  function toggleSelectAll() {
    var total = state.queue.length;
    var selCount = Object.keys(state.queueSel).filter(function (k) { return state.queueSel[k]; }).length;
    if (total && selCount >= total) {
      state.queueSel = {};
    } else {
      state.queueSel = {};
      state.queue.forEach(function (s, i) { state.queueSel[i] = true; });
    }
    renderQueue();
  }

  function toggleQueueManage() {
    state.queueManage = !state.queueManage;
    state.queueSel = {};
    renderQueue();
  }

  function deleteSelected() {
    var idxs = Object.keys(state.queueSel).filter(function (k) { return state.queueSel[k]; }).map(Number).sort(function (a, b) { return b - a; });
    if (!idxs.length) { X.toast('请先勾选要移除的曲目'); return; }
    idxs.forEach(function (i) { state.queue.splice(i, 1); });
    state.queueSel = {};
    if (state.index >= state.queue.length) state.index = state.queue.length - 1;
    renderQueue(); emit('queue', state.queue);
    X.toast('已移除 ' + idxs.length + ' 首');
  }

  /* ---------- 进度缓存：每 5s 存 {track,pos,queue,index,ts}，重启续播 ---------- */
  var posTimer = null;
  var restoredOnce = false;
  var lastSaved = { trackId: '', pos: -1, at: 0 };

  function snapshotProgress() {
    if (!state.track) return null;
    var pos = Math.max(0, Number(audio.currentTime) || 0);
    if ((!audio.src || (state.loading && pos <= 0)) && Number(state.pendingResumePos) > 0) {
      pos = Math.max(0, Number(state.pendingResumePos));
    }
    return {
      track: state.track,
      pos: pos,
      queue: state.queue,
      index: state.index,
      repeat: state.repeat,
      playing: !!(state.playing && !audio.paused),
      ts: Date.now(),
      savedAt: Date.now()
    };
  }
  function savePositionNow() {
    var snap = snapshotProgress();
    if (!snap) return;
    if (!state.track || state.track.id == null) return;
    lastSaved = { trackId: String(snap.track.id), pos: snap.pos, at: Date.now() };
    try { X.writeJSON(X.keys.queue, snap); } catch (e) {}
  }
  function savePositionSoon() {
    if (!state.track) return;
    savePosThrottled();
  }
  var savePosThrottled = X.throttle(savePositionNow, 1200);
  function startProgressCache() {
    if (posTimer) return;
    if (X.cfg().progressCache === false) return;
    posTimer = setInterval(function () {
      if (!state.track) return;
      if (!state.playing && !(Number(audio.currentTime) > 0)) return;
      savePositionNow();
    }, 5000);
  }
  function stopProgressCache() {
    if (posTimer) { clearInterval(posTimer); posTimer = null; }
  }

  /* 读取上次进度并修正旧数据里的错曲 / 越界 / 进度重置问题：
   * - 以 track.id 为准重新定位 index，而不是盲信保存的 index
   * - 队列里找不到对应曲目时放弃续播，避免“点播放是另一首歌”
   * - 位置做慢速区界校验，时长单位历史数据是毫秒 */
  function readSavedProgress() {
    var q = X.readJSON(X.keys.queue, null);
    if (!q || !Array.isArray(q.queue) || !q.queue.length) return null;
    var queue = q.queue.filter(function (item) { return item && item.id != null; });
    if (!queue.length) return null;
    var savedIndex = Math.max(0, Math.min(queue.length - 1, Number(q.index) || 0));
    var track = queue[savedIndex];
    if (q.track && q.track.id != null) {
      var found = -1;
      for (var i = 0; i < queue.length; i++) {
        if (String(queue[i].id) === String(q.track.id)) { found = i; break; }
      }
      // 队列已变化、找不到上次曲目：宁可从头开始，也不续到另一首歌上
      if (found < 0) return null;
      savedIndex = found;
      track = queue[found];
    }
    if (!track) return null;
    var duration = Number(track.duration) || 0;
    var pos = Math.max(0, Number(q.pos) || 0);
    if (!isFinite(pos)) pos = 0;
    if (duration > 0) {
      var durSec = duration / 1000;
      if (pos > durSec - 1.5) pos = 0; // 上次已播完：从头开始
      pos = Math.min(pos, Math.max(0, durSec - 1));
    }
    return {
      queue: queue,
      index: savedIndex,
      repeat: q.repeat || 'list',
      track: track,
      pos: pos,
      playing: q.playing !== false,
      ts: Number(q.ts || q.savedAt) || 0
    };
  }
  function applySavedProgress(saved) {
    if (!saved) return false;
    state.queue = saved.queue;
    state.index = saved.index;
    state.repeat = saved.repeat;
    state.track = saved.track;
    state.pendingSeek = 0;
    renderTrack(state.track);
    emit('queue', state.queue);
    renderRepeat();
    renderQueueIfOpen();
    return true;
  }
  /* 启动恢复：先把上次队列/进度铺到界面，然后按上次播放态继续（或待播） */
  function restore() {
    var savedSpeed = Number(X.cfg().speed);
    state.speed = (savedSpeed >= 0.5 && savedSpeed <= 2) ? savedSpeed : 1;
    audio.defaultPlaybackRate = state.speed;
    audio.playbackRate = state.speed;
    paintSpeed();
    startProgressCache();
    if (restoredOnce) return;
    restoredOnce = true;
    var saved = readSavedProgress();
    if (!saved) return;
    applySavedProgress(saved);
    if (state.track && saved.pos > 0) {
      // 上次在播放：自动从保存进度继续；上次是暂停态：加载到进度点但不自动出声
      loadCurrent(!!saved.playing, null, saved.pos);
    } else if (state.track) {
      state.playing = false;
      renderPlayState();
    }
  }
  /* 播放记录页「继续播放」 */
  function resume() {
    var saved = readSavedProgress();
    if (!saved) return false;
    applySavedProgress(saved);
    if (!state.track) return false;
    loadCurrent(true, null, saved.pos);
    return true;
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', savePositionNow);
    window.addEventListener('pagehide', savePositionNow);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) savePositionNow();
    });
  }

  /* ---------- 均衡器 ---------- */
  var EQ_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  var EQ_PRESETS = {
    flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    pop: [-1, 0, 2, 4, 4, 2, 0, -1, -1, -2],
    rock: [5, 4, 2, -1, -2, -1, 2, 4, 5, 6],
    classical: [3, 2, 1, 0, 0, 0, -1, -1, -2, -3],
    vocal: [-3, -2, 0, 3, 5, 5, 4, 2, 0, -2],
    bass: [8, 7, 5, 2, 0, -1, -1, 0, 1, 2]
  };
  var eq = {
    ctx: null,
    master: null,
    filters: [],
    gains: (X.cfg().eqGains && X.cfg().eqGains.length === 10) ? X.cfg().eqGains.slice() : EQ_PRESETS.flat.slice()
  };

  function ensureEq() {
    if (eq.ctx) { if (eq.ctx.state === 'suspended') eq.ctx.resume().catch(function () {}); return true; }
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;
    try {
      eq.ctx = new Ctx();
      var src = eq.ctx.createMediaElementSource(audio);
      var prev = src;
      eq.analyser = eq.ctx.createAnalyser();
      eq.analyser.fftSize = 512;
      eq.filters = EQ_FREQS.map(function (freq, i) {
        var b = eq.ctx.createBiquadFilter();
        b.type = 'peaking';
        b.frequency.value = freq;
        b.Q.value = 1.1;
        b.gain.value = eq.gains[i];
        prev.connect(b);
        prev = b;
        return b;
      });
      // 主增益：切歌淡入淡出在 WebAudio 链路下也能生效
      eq.master = eq.ctx.createGain();
      eq.master.gain.value = 1;
      prev.connect(eq.master);
      eq.master.connect(eq.analyser);
      eq.analyser.connect(eq.ctx.destination);
      return true;
    } catch (e) {
      eq.ctx = null;
      return false;
    }
  }

  /* 可视化用：复用 EQ 的 AudioContext / AnalyserNode，避免重复 createMediaElementSource */
  function ensureAnalyser() {
    if (!ensureEq()) return null;
    try { if (eq.ctx && eq.ctx.state === 'suspended') eq.ctx.resume(); } catch (e) {}
    return eq.analyser || null;
  }

  function applyEq() {
    var on = !!X.cfg().eqEnabled;
    if (eq.filters.length) {
      eq.filters.forEach(function (b, i) { b.gain.value = on ? eq.gains[i] : 0; });
    }
    X.saveCfg({ eqGains: eq.gains.slice() });
  }

  function eqRms() {
    if (!eq.analyser) return null;
    var arr = new Uint8Array(eq.analyser.fftSize);
    eq.analyser.getByteTimeDomainData(arr);
    var sum = 0;
    for (var i = 0; i < arr.length; i++) { var v = (arr[i] - 128) / 128; sum += v * v; }
    return Math.sqrt(sum / arr.length);
  }

  function openEq() {
    var enabled = !!X.cfg().eqEnabled;
    var html = '<div class="modal-head"><b>均衡器</b><span class="hint" style="margin-left:auto">十段 · ±12dB</span>' +
      '<button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
      '<div class="modal-body">' +
      '<div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;flex-wrap:wrap">' +
      '<button class="switch ' + (enabled ? 'on' : '') + '" id="eqToggle" type="button" aria-label="启用均衡器"></button>' +
      '<span class="hint">启用</span><div class="seg" id="eqPresets" style="margin-left:auto">' +
      Object.keys(EQ_PRESETS).map(function (k) {
        return '<button type="button" data-preset="' + k + '">' + ({ flat: '平直', pop: '流行', rock: '摇滚', classical: '古典', vocal: '人声', bass: '低音' })[k] + '</button>';
      }).join('') + '</div></div>' +
      '<div class="eq-panel" id="eqPanel">' + EQ_FREQS.map(function (freq, i) {
        var v = eq.gains[i];
        return '<div class="eq-band"><span class="val" data-val="' + i + '">' + (v > 0 ? '+' : '') + v + '</span>' +
          '<div class="eq-slider" data-i="' + i + '"><div class="eq-fill" style="height:' + Math.abs(v) / 12 * 50 + '%;' + (v >= 0 ? 'bottom:50%' : 'top:50%') + '"></div>' +
          '<div class="eq-knob" style="top:' + (50 - (v / 12) * 50) + '%"></div></div>' +
          '<label>' + (freq >= 1000 ? (freq / 1000) + 'k' : freq) + '</label></div>';
      }).join('') + '</div></div>';
    var m = X.modal({ html: html, wide: false });
    m.querySelector('[data-close]').onclick = function () { X.closeModal(); };
    var toggle = m.querySelector('#eqToggle');
    toggle.onclick = function () {
      var on = !toggle.classList.contains('on');
      toggle.classList.toggle('on', on);
      X.saveCfg({ eqEnabled: on });
      if (on) ensureEq();
      applyEq();
      X.toast(on ? '均衡器已启用' : '均衡器已关闭（曲线已保留）');
    };
    var panel = m.querySelector('#eqPanel');
    function paint(i) {
      var v = eq.gains[i];
      var band = panel.querySelector('[data-i="' + i + '"]').parentElement;
      band.querySelector('.val').textContent = (v > 0 ? '+' : '') + v;
      var fill = band.querySelector('.eq-fill');
      fill.style.height = Math.abs(v) / 12 * 50 + '%';
      fill.style.bottom = v >= 0 ? '50%' : 'auto';
      fill.style.top = v >= 0 ? 'auto' : '50%';
      band.querySelector('.eq-knob').style.top = (50 - (v / 12) * 50) + '%';
    }
    function bindSlider(slider) {
      var i = Number(slider.getAttribute('data-i'));
      var dragging = false;
      function setFromEvent(e) {
        var rect = slider.getBoundingClientRect();
        var y = (e.touches ? e.touches[0].clientY : e.clientY) - rect.top;
        var ratio = 1 - Math.max(0, Math.min(1, y / rect.height));
        var v = Math.round((ratio * 24 - 12) * 2) / 2;
        eq.gains[i] = v;
        paint(i);
        applyEq();
      }
      slider.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        dragging = true;
        try { slider.setPointerCapture(e.pointerId); } catch (err) {}
        setFromEvent(e);
      });
      slider.addEventListener('pointermove', function (e) {
        if (!dragging) return;
        e.preventDefault();
        setFromEvent(e);
      });
      slider.addEventListener('pointerup', function () { dragging = false; });
      slider.addEventListener('pointercancel', function () { dragging = false; });
    }
    Array.prototype.forEach.call(panel.querySelectorAll('.eq-slider'), bindSlider);
    m.querySelector('#eqPresets').onclick = function (e) {
      var b = e.target.closest('[data-preset]');
      if (!b) return;
      eq.gains = (EQ_PRESETS[b.getAttribute('data-preset')] || EQ_PRESETS.flat).slice();
      for (var i = 0; i < 10; i++) paint(i);
      applyEq();
      if (!eq.ctx) { ensureEq(); applyEq(); }
    };
    if (enabled) { ensureEq(); applyEq(); }
  }

  /* ---------- 播放倍速 ---------- */
  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  function speedText(rate) {
    var r = Number(rate) || 1;
    return (r % 1 === 0 ? r.toFixed(1) : String(r).replace(/0+$/, '')) + 'x';
  }
  function paintSpeed() {
    var btn = $('#btnSpeed');
    if (btn) btn.textContent = speedText(state.speed);
    var seg = document.querySelector('#psSpeed');
    if (seg) {
      Array.prototype.forEach.call(seg.querySelectorAll('[data-speed]'), function (b) {
        b.classList.toggle('on', Number(b.getAttribute('data-speed')) === state.speed);
      });
    }
    var box = document.querySelector('#speedOptions');
    if (box) {
      Array.prototype.forEach.call(box.querySelectorAll('[data-speed]'), function (b) {
        b.classList.toggle('on', Number(b.getAttribute('data-speed')) === state.speed);
      });
    }
  }
  function setSpeed(rate, silent) {
    var r = Math.max(0.5, Math.min(2, Number(rate) || 1));
    r = Math.round(r * 100) / 100;
    state.speed = r;
    audio.defaultPlaybackRate = r;
    audio.playbackRate = r;
    X.saveCfg({ speed: r });
    paintSpeed();
    if (!silent) X.toast('播放速度 ' + speedText(r), '', 1400);
    return r;
  }
  function openSpeed() {
    var html = '<div class="modal-head"><b>播放倍速</b><span class="hint" style="margin-left:auto">' + speedText(state.speed) + '</span>' +
      '<button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
      '<div class="modal-body"><div class="seg" id="speedOptions" style="margin-bottom:14px">' +
      SPEEDS.map(function (r) {
        return '<button type="button" data-speed="' + r + '" class="' + (r === state.speed ? 'on' : '') + '">' + speedText(r) + '</button>';
      }).join('') + '</div>' +
      '<p class="hint">倍速只影响播放速度，不影响音质与歌词同步；设置会保存在本机并应用到之后播放的所有歌曲。</p></div>';
    X.modal({
      html: html,
      onMount: function (m) {
        m.querySelector('[data-close]').onclick = function () { X.closeModal(); };
        m.querySelector('#speedOptions').onclick = function (e) {
          var b = e.target.closest('[data-speed]');
          if (!b) return;
          setSpeed(Number(b.getAttribute('data-speed')));
          var hint = m.querySelector('.modal-head .hint');
          if (hint) hint.textContent = speedText(state.speed);
        };
      }
    });
  }

  /* ---------- 睡眠定时：到点前 5 秒淡出后暂停 ---------- */
  var sleepTimer = null, sleepAt = 0, sleepSavedVolume = null;
  function setSleepTimer(minutes) {
    if (sleepTimer) { clearTimeout(sleepTimer); sleepTimer = null; }
    var min = Number(minutes) || 0;
    if (min <= 0) { sleepAt = 0; X.toast('已取消睡眠定时'); return 0; }
    sleepAt = Date.now() + min * 60000;
    sleepTimer = setTimeout(function () {
      sleepTimer = null; sleepAt = 0;
      sleepSavedVolume = audio.volume;
      var step = audio.volume / 50;
      var fade = setInterval(function () {
        audio.volume = Math.max(0, audio.volume - step);
        if (audio.volume <= 0.001) {
          clearInterval(fade);
          audio.pause();
          audio.volume = sleepSavedVolume == null ? 0.75 : sleepSavedVolume;
          state.playing = false;
          renderPlayState();
          X.toast('睡眠定时到，已暂停播放', '', 2600);
        }
      }, 100);
    }, min * 60000);
    X.toast('将在 ' + min + ' 分钟后暂停播放');
    return min;
  }
  function sleepRemain() {
    return sleepTimer ? Math.max(0, Math.round((sleepAt - Date.now()) / 60000)) : 0;
  }

  /* ---------- 播放设置（移动端歌词页） ---------- */
  function openPlaySettings() {
    var quality = X.cfg().quality || 'exhigh';
    var showTr = X.cfg().showTranslation !== false;
    var modes = [['list', '列表循环'], ['one', '单曲循环'], ['shuffle', '随机播放']];
    X.modal({
      html: '<div class="modal-head"><b>播放设置</b><button class="icon-btn sm" data-close="1"><svg class="ico"><use href="#i-close"></use></svg></button></div>' +
        '<div class="modal-body">' +
        '<div class="field"><label>音质</label><div class="seg" id="psQuality">' +
        [['standard', '标准'], ['higher', '较高'], ['exhigh', '极高'], ['lossless', '无损'], ['hires', 'Hi-Res']].map(function (x) {
          return '<button type="button" data-q="' + x[0] + '" class="' + (quality === x[0] ? 'on' : '') + '">' + x[1] + '</button>';
        }).join('') + '</div></div>' +
        '<div class="field"><label>播放模式</label><div class="seg" id="psMode">' +
        modes.map(function (x) {
          return '<button type="button" data-mode="' + x[0] + '" class="' + (state.repeat === x[0] ? 'on' : '') + '">' + x[1] + '</button>';
        }).join('') + '</div></div>' +
        '<div class="field"><label>播放倍速</label><div class="seg" id="psSpeed">' +
        [0.75, 1, 1.25, 1.5, 2].map(function (r) { return '<button type="button" data-speed="' + r + '" class="' + (r === state.speed ? 'on' : '') + '">' + speedText(r) + '</button>'; }).join('') + '</div></div>' +
        '<div class="field"><label>睡眠定时<em class="hint" id="psSleepHint" style="font-style:normal;margin-left:8px">' + (sleepRemain() ? '剩余约 ' + sleepRemain() + ' 分钟' : '未开启') + '</em></label><div class="seg" id="psSleep">' +
        [[0, '关闭'], [15, '15 分'], [30, '30 分'], [60, '60 分'], [90, '90 分']].map(function (x) {
          return '<button type="button" data-sleep="' + x[0] + '" class="' + (x[0] === 0 && !sleepRemain() ? 'on' : '') + '">' + x[1] + '</button>';
        }).join('') + '</div><p class="hint" style="margin-top:6px">到点后音量淡出 5 秒再暂停，适合睡前听。</p></div>' +
        '<div style="display:flex;align-items:center;gap:12px;margin:6px 0 16px"><span class="switch ' + (showTr ? 'on' : '') + '" id="psTr" role="button"></span><span class="hint">显示歌词翻译</span></div>' +
        '<div class="field"><label>桌面歌词</label><div class="mini-actions">' +
        '<button class="btn small' + (deskLyricApi ? '' : ' debug') + '" id="psDesk" type="button">' + (deskLyricApi ? (deskLyricState.open ? '关闭桌面歌词' : '开启桌面歌词') : '桌面歌词（桌面版可用）') + '</button>' +
        '<span class="hint">独立置顶歌词窗口，可拖动、锁定鼠标穿透' + (deskLyricApi ? '' : '；网页版仅作调试入口') + '</span></div></div>' +
        '<div class="field"><label>当前歌曲</label><div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="btn small" id="psFav" type="button">收藏到歌单</button>' +
        '<button class="btn small" id="psSong" type="button">歌曲详情</button>' +
        '<button class="btn small" id="psShare" type="button">分享</button></div></div>' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn" id="psKeys" type="button">快捷键</button>' +
        '<button class="btn" id="psEq" type="button">均衡器</button>' +
        '<button class="btn" id="psDownload" type="button">下载当前</button>' +
        '<button class="btn" id="psClear" type="button">清空队列</button></div>' +
        '</div>',
      onMount: function (m) {
        m.querySelector('[data-close]').onclick = function () { X.closeModal(); };
        m.querySelector('#psQuality').onclick = function (e) {
          var b = e.target.closest('[data-q]'); if (!b) return;
          X.saveCfg({ quality: b.getAttribute('data-q') });
          Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
          X.toast('音质已切换，正在重新取音');
          reloadCurrent();
        };
        m.querySelector('#psMode').onclick = function (e) {
          var b = e.target.closest('[data-mode]'); if (!b) return;
          setRepeat(b.getAttribute('data-mode'));
          Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
        };
        m.querySelector('#psSpeed').onclick = function (e) {
          var b = e.target.closest('[data-speed]');
          if (!b) return;
          setSpeed(Number(b.getAttribute('data-speed')));
          Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
        };
        var psSleep = m.querySelector('#psSleep');
        if (psSleep) psSleep.onclick = function (e) {
          var b = e.target.closest('[data-sleep]');
          if (!b) return;
          var min = Number(b.getAttribute('data-sleep'));
          setSleepTimer(min);
          Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
          var h = m.querySelector('#psSleepHint');
          if (h) h.textContent = min ? '剩余约 ' + min + ' 分钟' : '未开启';
        };
        var tr = m.querySelector('#psTr');
        tr.onclick = function () {
          var on = !tr.classList.contains('on');
          tr.classList.toggle('on', on);
          X.saveCfg({ showTranslation: on });
          renderLyric();
        };
        var psDesk = m.querySelector('#psDesk');
        if (psDesk) psDesk.onclick = function () {
          if (!deskLyricApi) { X.toast('桌面歌词需要 Electron 桌面版，当前为调试入口（网页版不显示独立歌词窗）'); return; }
          deskLyricApi.toggle().then(function (st) {
            deskLyricState.open = !!(st && st.open);
            if (deskLyricState.open) pushDeskLyric(true);
            psDesk.textContent = deskLyricState.open ? '关闭桌面歌词' : '开启桌面歌词';
            X.toast(deskLyricState.open ? '桌面歌词已开启' : '桌面歌词已关闭');
          }).catch(function () { X.toast('桌面歌词操作失败', 'err'); });
        };
        m.querySelector('#psFav').onclick = function () {
          var t = state.track;
          if (!t) { X.toast('当前没有播放歌曲'); return; }
          X.closeModal();
          setTimeout(function () { if (window.Manage) window.Manage.addToPlaylist(t); }, 80);
        };
        m.querySelector('#psSong').onclick = function () {
          var t = state.track;
          if (!t) { X.toast('当前没有播放歌曲'); return; }
          X.closeModal();
          location.hash = '#/song/' + t.id;
        };
        m.querySelector('#psShare').onclick = function () {
          var t = state.track;
          if (!t) { X.toast('当前没有播放歌曲'); return; }
          var link = 'https://music.163.com/song?id=' + t.id;
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(link).then(function () { X.toast('歌曲链接已复制'); }).catch(function () { X.toast(link, '', 3500); });
          } else X.toast(link, '', 3500);
        };
        var psKeys = m.querySelector('#psKeys');
        if (psKeys) psKeys.onclick = function () { if (window.XY.Shortcuts) XY.Shortcuts.open(); };
        m.querySelector('#psEq').onclick = function () { openEq(); };
        m.querySelector('#psDownload').onclick = function () { downloadCurrent(); };
        m.querySelector('#psClear').onclick = function () {
          if (window.Manage) window.Manage.clearQueue();
          X.closeModal();
        };
      }
    });
  }

  /* ---------- 下载：优先交给主进程下载管理（断点续传 + 标签写入） ---------- */
  function downloadSong(song) {
    if (!song) { X.toast('请先选择曲目'); return; }
    if (song.local) { X.toast('本地歌曲无需下载'); return; }
    var target = normalize(song) || song;
    if (window.XY && XY.Downloads && XY.Downloads.add) {
      XY.Downloads.add(target);
      return;
    }
    // 网页版 / 桌面端未集成下载模块：退回浏览器方式
    legacyDownload(target);
  }
  function legacyDownload(song) {
    X.toast('正在解析下载地址…', '', 1500);
    function saveUrl(url) {
      var filename = ((song.name || 'song') + ' - ' + (song.artist || '')).replace(/[\\/:*?"<>|]/g, '_') + '.mp3';
      if (window.xyDesktop && window.xyDesktop.download) {
        window.xyDesktop.download(url, filename).then(function (ok) {
          X.toast(ok ? '已加入下载队列' : '下载失败');
        }).catch(function () { X.toast('下载失败', 'err'); });
        return;
      }
      fetch(url, { mode: 'cors' }).then(function (r) { if (!r.ok) throw new Error('下载地址不可用'); return r.blob(); })
        .then(function (blob) {
          var obj = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = obj; a.download = filename; a.rel = 'noopener';
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(obj); }, 4000);
          X.toast('已开始下载');
        })
        .catch(function () {
          window.open(url, '_blank', 'noopener');
          X.toast('已在新窗口打开音频，可右键另存', '', 3000);
        });
    }
    API.api('/song/download/url', { id: song.id, br: 320000 }).then(function (body) {
      var url = body && body.data && body.data.url;
      if (!url) {
        return API.playCandidates(song, 'exhigh').then(function (r) {
          var c = r && r.candidates && r.candidates[0];
          if (!c) throw new Error('该曲目暂不提供下载');
          saveUrl(c.url);
        });
      }
      saveUrl(url);
    }).catch(function (err) {
      X.toast(err && err.message ? err.message : '下载失败', 'err');
    });
  }

  function downloadCurrent() { downloadSong(state.track); }


  window.Player = {
    audio: audio, state: state,
    playList: playList, playSong: playSong, playRadio: function (song) { playSong(song, 'radio'); },
    setKind: setKind, kindVolume: kindVolume, addToQueue: addToQueue,
    toggle: toggle, next: requestNext, prev: requestPrev,
    seek: seek, setVolume: setVolume, toggleMute: toggleMute, cycleRepeat: cyclePlayMode, cyclePlayMode: cyclePlayMode,
    current: function () { return state.track; }, isPlaying: function () { return state.playing; },
    likeCurrent: likeCurrent,
    openFull: openFull, closeFull: closeFull, toggleQueue: toggleQueue, toggleLyric: toggleLyric,
    renderQueue: renderQueue, bindAll: bindAll, restore: restore, on: onPlayer, off: offPlayer,
    openEq: openEq, eqRms: eqRms, ensureAnalyser: ensureAnalyser, setSleepTimer: setSleepTimer, sleepRemain: sleepRemain, toggleShuffle: toggleShuffle, toggleRepeat: toggleRepeat, openPlaySettings: openPlaySettings, setRepeat: setRepeat, toggleQueueManage: toggleQueueManage,
    downloadCurrent: downloadCurrent, downloadSong: downloadSong, reloadCurrent: reloadCurrent,
    normalize: normalize, toggleDesktopLyric: toggleDesktopLyric, deskLyricAvailable: !!deskLyricApi, setSpeed: setSpeed, getSpeed: function () { return state.speed; }, openSpeed: openSpeed, lyricHTML: lyricHTML, reloadLyric: function () { if (state.track) loadLyric(state.track); }, applyLocalLyric: applyLocalLyric, resume: resume,
    refreshLyric: function () { syncLyric(audio.currentTime || 0); },
    savePositionNow: savePositionNow, readSavedProgress: readSavedProgress, startProgressCache: startProgressCache,
    prefetchInfo: function () { var out = []; Object.keys(prefetch.map).forEach(function (k) { out.push({ key: k, count: prefetch.map[k].candidates.length, at: prefetch.map[k].at }); }); return out; },
    prefetchClear: function () { prefetch.map = {}; prefetch.order = []; },
    fadeState: function () { return { active: fade.active, pendingIn: fade.pendingIn, current: fade.current, base: fade.base }; },
    crossfadeEnabled: function () { return X.cfg().crossfade !== false; },
    setQueue: function (list, i) { playList(list, i || 0); }
  };
})();
