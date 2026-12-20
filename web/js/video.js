/* Undula · 自研视频播放器（VideoPlayer）
 * 不依赖浏览器原生 controls，也不嵌入第三方播放器：
 * 自带播放/暂停、进度拖拽、缓冲进度、时间、独立音量、倍速、画中画、全屏、迷你窗与键盘快捷键。
 */
(function () {
  'use strict';
  var X = window.XY;
  var instances = [];
  var active = null;

  var RATES = [1, 1.25, 1.5, 2, 0.75];

  function fmt(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    var mm = (m < 10 ? '0' : '') + m;
    var ss = (s < 10 ? '0' : '') + s;
    return h ? h + ':' + mm + ':' + ss : mm + ':' + ss;
  }

  function template(opts) {
    return '<div class="vplayer" tabindex="0">' +
      '<video class="vp-video" playsinline preload="metadata"></video>' +
      '<div class="vp-cover" hidden><div class="vp-cover-t"></div></div>' +
      '<button class="vp-big" type="button" aria-label="播放"><svg class="ico"><use href="#i-play"></use></svg></button>' +
      '<div class="vp-spinner" hidden><i></i></div>' +
      '<div class="vp-error" hidden></div>' +
      '<div class="vp-next" hidden><button type="button">播放下一段</button></div>' +
      '<div class="vp-bar">' +
      '<button class="vp-btn" data-vp="play" type="button" aria-label="播放/暂停"><svg class="ico"><use href="#i-play"></use></svg></button>' +
      '<span class="vp-time" data-vp="cur">00:00</span>' +
      '<div class="vp-progress" data-vp="seek">' +
      '<div class="vp-buffer"></div><div class="vp-fill"></div><div class="vp-dot"></div>' +
      '<div class="vp-tip"></div></div>' +
      '<span class="vp-time" data-vp="dur">00:00</span>' +
      '<div class="vp-volbox">' +
      '<button class="vp-btn" data-vp="mute" type="button" aria-label="静音"><svg class="ico"><use href="#i-volume"></use></svg></button>' +
      '<div class="vp-vol" data-vp="vol"><div class="vp-volfill"></div><div class="vp-voldot"></div></div></div>' +
      '<button class="vp-btn vp-rate" data-vp="rate" type="button" aria-label="倍速">1.0x</button>' +
      (opts && opts.pip === false ? '' : '<button class="vp-btn vp-pip" data-vp="pip" type="button" aria-label="画中画" title="画中画" aria-pressed="false"><svg class="ico"><use href="#i-pip"></use></svg></button>') +
      '<button class="vp-btn" data-vp="fs" type="button" aria-label="全屏"><svg class="ico"><use href="#i-expand"></use></svg></button>' +
      (opts && opts.closable ? '<button class="vp-btn" data-vp="close" type="button" aria-label="关闭"><svg class="ico"><use href="#i-close"></use></svg></button>' : '') +
      '</div>' +
      '</div>';
  }

  function mount(container, opts) {
    opts = opts || {};
    if (!container) return null;
    container.innerHTML = template(opts);
    var el = container.querySelector('.vplayer');
    var video = el.querySelector('.vp-video');
    var bar = el.querySelector('.vp-bar');
    var big = el.querySelector('.vp-big');
    var spinner = el.querySelector('.vp-spinner');
    var errBox = el.querySelector('.vp-error');
    var nextBox = el.querySelector('.vp-next');
    var fill = el.querySelector('.vp-fill');
    var buffer = el.querySelector('.vp-buffer');
    var dot = el.querySelector('.vp-dot');
    var seek = el.querySelector('[data-vp="seek"]');
    var tip = el.querySelector('.vp-tip');
    var curEl = el.querySelector('[data-vp="cur"]');
    var durEl = el.querySelector('[data-vp="dur"]');
    var playBtn = el.querySelector('[data-vp="play"]');
    var muteBtn = el.querySelector('[data-vp="mute"]');
    var volWrap = el.querySelector('[data-vp="vol"]');
    var volFill = el.querySelector('.vp-volfill');
    var volDot = el.querySelector('.vp-voldot');
    var rateBtn = el.querySelector('[data-vp="rate"]');
    var pipBtn = el.querySelector('[data-vp="pip"]');
    var fsBtn = el.querySelector('[data-vp="fs"]');
    var vol = X.cfg().volumeVideo;
    if (vol == null) vol = 0.8;
    video.volume = vol;
    var hideTimer = null;
    var destroyed = false;
    var rateIdx = 0;

    function setIcon(node, id) {
      var use = node && node.querySelector('use');
      if (use) use.setAttribute('href', '#' + id);
    }
    function updatePlayIcon() {
      var playing = !video.paused && !video.ended;
      setIcon(playBtn, playing ? 'i-pause' : 'i-play');
      big.classList.toggle('playing', playing);
      big.hidden = playing;
    }
    function showControls(force) {
      el.classList.add('ctrls');
      clearTimeout(hideTimer);
      if (video.paused) return;
      hideTimer = setTimeout(function () { if (!video.paused) el.classList.remove('ctrls'); }, 2400);
    }
    function setVolume(v) {
      vol = Math.max(0, Math.min(1, v));
      video.volume = vol;
      video.muted = vol === 0;
      volFill.style.width = (vol * 100) + '%';
      volDot.style.left = (vol * 100) + '%';
      setIcon(muteBtn, video.muted || vol === 0 ? 'i-mute' : 'i-volume');
      X.saveCfg({ volumeVideo: vol });
    }
    function paintProgress() {
      var dur = video.duration || 0;
      var pct = dur ? (video.currentTime / dur) * 100 : 0;
      fill.style.width = pct + '%';
      dot.style.left = pct + '%';
      curEl.textContent = fmt(video.currentTime);
      durEl.textContent = fmt(dur);
      try {
        if (video.buffered.length && dur) {
          var end = video.buffered.end(video.buffered.length - 1);
          buffer.style.width = Math.min(100, end / dur * 100) + '%';
        }
      } catch (e) {}
    }
    function toggle() {
      if (video.paused || video.ended) video.play().catch(function () { showError('无法播放：' + (video.error ? 'code ' + video.error.code : '地址无效或跨域被拦截')); });
      else video.pause();
    }
    function showError(msg) {
      errBox.hidden = false;
      errBox.textContent = msg;
      spinner.hidden = true;
      big.hidden = false;
    }
    function seekToRatio(r) {
      var dur = video.duration;
      if (!dur) return;
      video.currentTime = Math.max(0, Math.min(1, r)) * dur;
      paintProgress();
    }
    function ratioAt(e) {
      var rect = seek.getBoundingClientRect();
      var x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
      return Math.max(0, Math.min(1, x / rect.width));
    }

    /* 事件绑定 */
    video.addEventListener('play', function () { updatePlayIcon(); showControls(); });
    video.addEventListener('pause', function () { updatePlayIcon(); showControls(true); });
    video.addEventListener('timeupdate', paintProgress);
    video.addEventListener('progress', paintProgress);
    video.addEventListener('durationchange', paintProgress);
    video.addEventListener('waiting', function () { spinner.hidden = false; });
    video.addEventListener('playing', function () { spinner.hidden = true; errBox.hidden = true; updatePlayIcon(); });
    video.addEventListener('canplay', function () { spinner.hidden = true; });
    video.addEventListener('ended', function () { updatePlayIcon(); showControls(true); });
    video.addEventListener('error', function () {
      if (!video.src) return;
      showError('视频加载失败：可能是 CDN 地址失效、跨域限制或需要登录');
    });
    function pipSupported() { return !!document.pictureInPictureEnabled && !!video.requestPictureInPicture; }
    function paintPip() {
      if (!pipBtn) return;
      var on = document.pictureInPictureElement === video;
      pipBtn.classList.toggle('on', on);
      pipBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      pipBtn.title = on ? '退出画中画' : '画中画';
      pipBtn.setAttribute('aria-label', pipBtn.title);
    }
    function exitPip() {
      if (document.pictureInPictureElement === video && document.exitPictureInPicture) {
        return document.exitPictureInPicture().catch(function () {});
      }
      return Promise.resolve();
    }
    video.addEventListener('enterpictureinpicture', paintPip);
    video.addEventListener('leavepictureinpicture', paintPip);
    video.addEventListener('click', toggle);
    video.addEventListener('dblclick', function () { if (video.requestFullscreen) video.requestFullscreen().catch(function () {}); });
    big.onclick = toggle;
    playBtn.onclick = function (e) { e.stopPropagation(); toggle(); };
    el.addEventListener('mousemove', function () { showControls(); });
    el.addEventListener('pointerdown', function () { active = api; });
    el.addEventListener('mouseleave', function () { if (!video.paused) el.classList.remove('ctrls'); });

    seek.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      seek.setPointerCapture(e.pointerId);
      var move = function (ev) { seekToRatio(ratioAt(ev)); if (tip) tip.textContent = fmt((video.duration || 0) * ratioAt(ev)); };
      var up = function () {
        seek.removeEventListener('pointermove', move);
        seek.removeEventListener('pointerup', up);
      };
      seek.addEventListener('pointermove', move);
      seek.addEventListener('pointerup', up);
      move(e);
    });
    seek.addEventListener('mousemove', function (e) { if (tip) tip.textContent = fmt((video.duration || 0) * ratioAt(e)); });

    volWrap.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      volWrap.setPointerCapture(e.pointerId);
      var rect = volWrap.getBoundingClientRect();
      var set = function (ev) {
        var x = (ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left;
        setVolume(x / rect.width);
      };
      set(e);
      var move = function (ev) { set(ev); };
      var up = function () { volWrap.removeEventListener('pointermove', move); volWrap.removeEventListener('pointerup', up); };
      volWrap.addEventListener('pointermove', move);
      volWrap.addEventListener('pointerup', up);
    });
    muteBtn.onclick = function (e) { e.stopPropagation(); video.muted = !video.muted; setIcon(muteBtn, video.muted ? 'i-mute' : 'i-volume'); };
    rateBtn.onclick = function (e) {
      e.stopPropagation();
      rateIdx = (rateIdx + 1) % RATES.length;
      video.playbackRate = RATES[rateIdx];
      rateBtn.textContent = RATES[rateIdx].toFixed(2).replace(/0$/, '') + 'x';
    };
    if (pipBtn) {
      if (!pipSupported()) pipBtn.hidden = true;
      else pipBtn.onclick = function (e) {
        e.stopPropagation();
        if (document.pictureInPictureElement === video) {
          exitPip().then(paintPip);
          return;
        }
        video.requestPictureInPicture().then(paintPip).catch(function (err) {
          paintPip();
          X.toast((err && err.name === 'NotAllowedError') ? '当前视频无法进入画中画' : '当前环境不支持画中画', 'err');
        });
      };
    }
    fsBtn.onclick = function (e) {
      e.stopPropagation();
      if (document.fullscreenElement) document.exitFullscreen();
      else if (el.requestFullscreen) el.requestFullscreen().catch(function () {});
      else X.toast('当前环境不支持全屏');
    };
    var closeBtn = el.querySelector('[data-vp="close"]');
    if (closeBtn) closeBtn.onclick = function () { if (opts.onClose) opts.onClose(); else api.destroy(); };

    function onKey(e) {
      if (active !== api) return;
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      var k = e.key;
      if (k === ' ' || k === 'k') { e.preventDefault(); toggle(); }
      else if (k === 'ArrowLeft') { e.preventDefault(); video.currentTime = Math.max(0, video.currentTime - 5); }
      else if (k === 'ArrowRight') { e.preventDefault(); video.currentTime = Math.min(video.duration || 0, video.currentTime + 5); }
      else if (k === 'ArrowUp') { e.preventDefault(); setVolume(vol + 0.05); }
      else if (k === 'ArrowDown') { e.preventDefault(); setVolume(vol - 0.05); }
      else if (k === 'm') { video.muted = !video.muted; setIcon(muteBtn, video.muted ? 'i-mute' : 'i-volume'); }
      else if (k === 'f') fsBtn.click();
      else if (k === 'Escape' && document.fullscreenElement) document.exitFullscreen();
      showControls();
    }
    document.addEventListener('keydown', onKey);

    var api = {
      el: el, video: video,
      play: function () { return video.play().catch(function () {}); },
      pause: function () { video.pause(); },
      setUrl: function (url, autoplay) {
        exitPip();
        errBox.hidden = true;
        video.src = url;
        video.load();
        paintProgress();
        if (autoplay) video.play().catch(function () {});
      },
      setPoster: function (url) { if (url) video.setAttribute('poster', url); },
      requestPiP: function () { if (pipBtn) pipBtn.click(); },
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        if (pipBtn) pipBtn.classList.remove('on');
        if (document.pictureInPictureElement === video && document.exitPictureInPicture) {
          try { document.exitPictureInPicture().catch(function () {}); } catch (e) {}
        }
        document.removeEventListener('keydown', onKey);
        try { video.pause(); } catch (e) {}
        video.removeAttribute('src');
        try { video.load(); } catch (e) {}
        instances = instances.filter(function (x) { return x !== api; });
        if (active === api) active = null;
        container.innerHTML = '';
      }
    };
    instances.push(api);
    active = api;
    setVolume(vol);
    paintPip();
    updatePlayIcon();
    paintProgress();
    if (opts.url) video.src = opts.url;
    if (opts.poster) video.setAttribute('poster', opts.poster);
    if (opts.title) el.setAttribute('aria-label', opts.title);
    if (opts.autoplay) video.play().catch(function () { spinner.hidden = true; });
    showControls(true);
    return api;
  }

  window.VideoPlayer = {
    mount: mount,
    instances: instances,
    fmt: fmt,
    stopAll: function () {
      instances.slice().forEach(function (i) { try { i.destroy(); } catch (e) {} });
    }
  };
})();
