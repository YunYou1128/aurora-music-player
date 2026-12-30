/* ============================================================
 * app.js — Aurora 极光音乐 应用逻辑
 * 音乐库 / 播放队列 / 歌词同步 / 均衡器 / 频谱 / 快捷交互
 * ============================================================ */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var AUDIO_EXT = /\.(mp3|flac|wav|ogg|oga|m4a|aac|opus|wma|ape|aiff|aif)$/i;

  var engine = new AudioEngine();

  var state = {
    tracks: [],
    queue: [],
    currentId: null,
    playing: false,
    shuffle: false,
    repeat: 'off',
    filter: 'all',
    search: '',
    activeAlbum: null,
    view: 'library',
    lyrics: { lines: [], index: -1, meta: {} },
    theme: 'dark',
    eqPreset: '平坦'
  };

  var favKeys = new Set();
  var seeking = false;
  var lyricToken = 0;
  var metaRunning = 0;
  var metaQueue = [];
  var renderTimer = null;
  var toastTimer = null;

  /* ---------------- 工具 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtTime(s) {
    if (!isFinite(s) || s < 0) s = 0;
    var m = Math.floor(s / 60);
    var sec = Math.floor(s % 60);
    return m + ':' + String(sec).padStart(2, '0');
  }
  function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
  function baseName(n) { return String(n || '').replace(/\.[^.]+$/, ''); }
  function trackById(id) {
    for (var i = 0; i < state.tracks.length; i++) if (state.tracks[i].id === id) return state.tracks[i];
    return null;
  }
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function isFav(t) { return t ? favKeys.has(t.key) : false; }

  /* ---------------- 设置与收藏持久化 ---------------- */
  function saveSettings() {
    try {
      localStorage.setItem('aurora.settings', JSON.stringify({
        theme: state.theme,
        volume: engine.volume,
        repeat: state.repeat,
        shuffle: state.shuffle,
        eqEnabled: engine.eqEnabled,
        gains: engine.getGains(),
        eqPreset: state.eqPreset
      }));
    } catch (e) { /* ignore */ }
  }

  function loadSettings() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem('aurora.settings') || '{}'); } catch (e) {}
    state.theme = s.theme === 'light' ? 'light' : 'dark';
    state.repeat = s.repeat || 'off';
    state.shuffle = !!s.shuffle;
    engine.volume = (typeof s.volume === 'number') ? s.volume : 0.8;
    engine.eqEnabled = s.eqEnabled !== false;
    if (Array.isArray(s.gains) && s.gains.length === engine.bands.length) {
      engine.gains = s.gains.slice();
    }
    state.eqPreset = s.eqPreset || '平坦';

    try {
      var favs = JSON.parse(localStorage.getItem('aurora.favs') || '[]');
      favs.forEach(function (k) { favKeys.add(k); });
    } catch (e) {}
  }

  function saveFavs() {
    try { localStorage.setItem('aurora.favs', JSON.stringify(Array.from(favKeys))); } catch (e) {}
  }

  /* ---------------- 导入与元数据 ---------------- */
  function isAudio(name) { return AUDIO_EXT.test(name || ''); }

  function importFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    var audioFiles = files.filter(function (f) { return isAudio(f.name); });
    var lrcFiles = files.filter(function (f) { return /\.lrc$/i.test(f.name); });

    if (!audioFiles.length) {
      toast(lrcFiles.length ? '请同时选择音频文件' : '没有找到可导入的音频文件');
      return;
    }

    // 按相对路径（去掉扩展名）建立歌词索引
    var lrcMap = {};
    lrcFiles.forEach(function (f) {
      var key = (f.webkitRelativePath || f.name).replace(/\.[^.]+$/, '').toLowerCase();
      lrcMap[key] = f;
    });

    var addedTracks = [];
    audioFiles.forEach(function (file) {
      var key = file.name + '|' + file.size;
      var exists = state.tracks.some(function (t) { return t.key === key; });
      if (exists) return;

      var rel = (file.webkitRelativePath || file.name).replace(/\.[^.]+$/, '').toLowerCase();
      var track = {
        id: uid(),
        key: key,
        file: file,
        url: URL.createObjectURL(file),
        name: file.name,
        title: baseName(file.name),
        artist: '未知歌手',
        album: '未知专辑',
        year: '',
        duration: 0,
        coverUrl: null,
        lyrics: null,
        lrcFile: lrcMap[rel] || null,
        metaDone: false
      };
      state.tracks.push(track);
      addedTracks.push(track);
    });

    if (!addedTracks.length) {
      toast('这些歌曲已在库中');
      renderAll();
      return;
    }

    if (state.currentId === null) {
      state.queue = state.tracks.map(function (t) { return t.id; });
    } else {
      addedTracks.forEach(function (t) {
        if (state.queue.indexOf(t.id) === -1) state.queue.push(t.id);
      });
    }

    renderAll();
    toast('已导入 ' + addedTracks.length + ' 首歌曲');

    addedTracks.forEach(function (t) { metaQueue.push(t); });
    pumpMeta();
  }

  function pumpMeta() {
    while (metaRunning < 4 && metaQueue.length) {
      var t = metaQueue.shift();
      if (!t || t.metaDone) continue;
      metaRunning++;
      loadMeta(t).then(function () {
        metaRunning--;
        pumpMeta();
      }, function () {
        metaRunning--;
        pumpMeta();
      });
    }
  }

  function loadMeta(t) {
    t.metaDone = true;
    return new Promise(function (resolve) {
      var head = t.file.slice(0, Math.min(t.file.size, 4 * 1024 * 1024));
      head.arrayBuffer().then(function (buf) {
        try {
          var tags = ID3.readTags(buf, t.file.name);
          if (tags.title) t.title = tags.title;
          if (tags.artist) t.artist = tags.artist;
          if (tags.album) t.album = tags.album;
          t.year = tags.year || '';
          if (tags.cover) t.coverUrl = URL.createObjectURL(tags.cover);
        } catch (e) { /* 标签失败不影响播放 */ }

        if (t.lrcFile && !t.lyrics) {
          t.lrcFile.text().then(function (txt) {
            try { t.lyrics = LRC.parse(txt); } catch (e) {}
            finish();
          }, finish);
        } else {
          finish();
        }

        function finish() {
          readDuration(t.url).then(function (d) {
            t.duration = d;
            scheduleRender();
            if (state.currentId === t.id) {
              updateNowPlaying();
              if (t.lyrics && state.lyrics.lines.length === 0) {
                state.lyrics = t.lyrics;
                renderLyrics();
              }
            }
            resolve();
          });
        }
      }).catch(function () { resolve(); });
    });
  }

  function readDuration(url) {
    return new Promise(function (resolve) {
      var a = new Audio();
      var done = false;
      function finish() {
        if (done) return;
        done = true;
        var d = a.duration;
        try { a.removeAttribute('src'); } catch (e) {}
        resolve(isFinite(d) ? d : 0);
      }
      a.preload = 'metadata';
      a.addEventListener('loadedmetadata', finish);
      a.addEventListener('error', finish);
      setTimeout(finish, 5000);
      a.src = url;
    });
  }

  /* ---------------- 播放控制 ---------------- */
  function playTrack(id, opts) {
    opts = opts || {};
    var t = trackById(id);
    if (!t) return;

    if (opts.queue && opts.queue.length) state.queue = opts.queue.slice();
    else if (state.queue.indexOf(id) === -1) state.queue.push(id);

    state.currentId = id;
    updateNowPlaying();
    renderTrackList();
    loadLyrics(t);

    engine.load(t.url, true).catch(function (err) {
      console.warn('[play]', err);
    });
  }

  function togglePlay() {
    if (state.currentId === null) {
      if (state.queue.length) playTrack(state.queue[0]);
      else toast('先导入一些音乐吧');
      return;
    }
    if (engine.audio.paused) engine.play().catch(function (e) { console.warn(e); });
    else engine.pause();
  }

  function next(auto) {
    var q = state.queue;
    if (!q.length) return;
    var i = q.indexOf(state.currentId);
    var target;

    if (state.shuffle && q.length > 1) {
      var r = i;
      while (r === i) r = Math.floor(Math.random() * q.length);
      target = q[r];
    } else if (i === -1) {
      target = q[0];
    } else if (i < q.length - 1) {
      target = q[i + 1];
    } else {
      if (auto && state.repeat !== 'all') {
        state.playing = false;
        syncPlayUI();
        return;
      }
      target = q[0];
    }
    playTrack(target);
  }

  function prev() {
    if (engine.audio.currentTime > 3) { engine.seek(0); return; }
    var q = state.queue;
    if (!q.length) return;
    var i = q.indexOf(state.currentId);
    if (i <= 0) {
      if (state.repeat === 'all') i = q.length;
      else { engine.seek(0); return; }
    }
    playTrack(q[(i - 1 + q.length) % q.length]);
  }

  function onEnded() {
    if (state.repeat === 'one') {
      engine.seek(0);
      engine.play().catch(function () {});
      return;
    }
    next(true);
  }

  function cycleRepeat() {
    state.repeat = state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off';
    updateRepeatUI();
    toast(state.repeat === 'one' ? '单曲循环' : state.repeat === 'all' ? '列表循环' : '不循环');
    saveSettings();
  }

  function updateRepeatUI() {
    var btn = $('#btnRepeat');
    btn.classList.toggle('active', state.repeat !== 'off');
    btn.title = state.repeat === 'one' ? '单曲循环' : state.repeat === 'all' ? '列表循环' : '不循环';
  }

  function syncPlayUI() {
    var icon = $('#playIcon');
    if (state.playing) {
      icon.innerHTML = '<rect x="7" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none"/>' +
                       '<rect x="13.4" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none"/>';
    } else {
      icon.innerHTML = '<path d="M8 5l12 7-12 7z" fill="currentColor" stroke="none"/>';
    }
    $('#btnPlay').title = state.playing ? '暂停' : '播放';
  }

  function updateProgress() {
    var a = engine.audio;
    var t = trackById(state.currentId);
    var d = (isFinite(a.duration) && a.duration > 0) ? a.duration : (t ? t.duration : 0);
    if (!seeking) $('#seek').value = d ? Math.min(1000, (a.currentTime / d) * 1000) : 0;
    $('#curTime').textContent = fmtTime(a.currentTime);
    $('#durTime').textContent = fmtTime(d);
  }

  function updateNowPlaying() {
    var t = trackById(state.currentId);
    var npTitle = $('#npTitle'), npArtist = $('#npArtist'), npAlbum = $('#npAlbum');
    var pbTitle = $('#pbTitle'), pbArtist = $('#pbArtist');

    if (!t) {
      npTitle.textContent = '未在播放';
      npArtist.textContent = '选择一首歌开始';
      npAlbum.textContent = '';
      pbTitle.textContent = '未在播放';
      pbArtist.textContent = '—';
      setCover('#npCover', '#npFallback', null);
      setCover('#pbCover', '#pbCoverFb', null);
      updateFavUI();
      return;
    }
    npTitle.textContent = t.title;
    npArtist.textContent = t.artist;
    npAlbum.textContent = t.album + (t.year ? ' · ' + t.year : '');
    pbTitle.textContent = t.title;
    pbArtist.textContent = t.artist;
    setCover('#npCover', '#npFallback', t.coverUrl);
    setCover('#pbCover', '#pbCoverFb', t.coverUrl);
    updateFavUI();
    updateProgress();
  }

  function setCover(imgSel, fbSel, url) {
    var img = $(imgSel), fb = $(fbSel);
    if (url) {
      img.src = url;
      img.classList.remove('hidden');
      fb.classList.add('hidden');
    } else {
      img.classList.add('hidden');
      fb.classList.remove('hidden');
    }
  }

  function updateFavUI() {
    var t = trackById(state.currentId);
    var on = isFav(t);
    var pb = $('#pbFav');
    pb.classList.toggle('active', on);
    var svg = pb.querySelector('svg');
    if (svg) svg.style.fill = on ? 'currentColor' : '';
    $('#npFav').textContent = on ? '♥ 已收藏' : '♡ 收藏';
  }

  function toggleFav(t) {
    if (!t) return;
    if (favKeys.has(t.key)) favKeys.delete(t.key);
    else favKeys.add(t.key);
    saveFavs();
    renderTrackList();
    updateFavUI();
    toast(favKeys.has(t.key) ? '已加入「我喜欢的音乐」' : '已取消收藏');
  }

  /* ---------------- 歌词 ---------------- */
  function loadLyrics(t) {
    var token = ++lyricToken;
    state.lyrics = { lines: [], index: -1, meta: {} };
    renderLyrics();
    if (!t) return;
    if (t.lyrics) { state.lyrics = t.lyrics; renderLyrics(); return; }
    if (t.lrcFile) {
      t.lrcFile.text().then(function (txt) {
        try {
          var parsed = LRC.parse(txt);
          t.lyrics = parsed;
          if (token === lyricToken) { state.lyrics = parsed; renderLyrics(); }
        } catch (e) {}
      }).catch(function () {});
    }
  }

  function renderLyrics() {
    var lines = state.lyrics.lines || [];
    var list = $('#lyricList'), big = $('#bigLyricList');
    if (!lines.length) {
      list.innerHTML = '<div class="lyric-empty">暂无歌词<br><span>将 .lrc 与歌曲放在同一文件夹，或点击「载入 .lrc」</span></div>';
      big.innerHTML = '<div class="big-lyric-line active">暂无歌词</div>';
      state.lyrics.index = -1;
      return;
    }
    var html = lines.map(function (l, i) {
      return '<div class="lyric-line" data-i="' + i + '">' + esc(l.text || '♪') + '</div>';
    }).join('');
    list.innerHTML = html;
    big.innerHTML = lines.map(function (l, i) {
      return '<div class="big-lyric-line" data-i="' + i + '">' + esc(l.text || '♪') + '</div>';
    }).join('');

    $$('#lyricList .lyric-line').forEach(function (el) {
      el.addEventListener('click', function () { engine.seek(lines[+el.dataset.i].time); });
    });
    $$('#bigLyricList .big-lyric-line').forEach(function (el) {
      el.addEventListener('click', function () { engine.seek(lines[+el.dataset.i].time); });
    });
    state.lyrics.index = -1;
    updateLyricSync(true);
  }

  function centerIn(container, el) {
    if (!container || !el) return;
    var cr = container.getBoundingClientRect();
    var er = el.getBoundingClientRect();
    var delta = (er.top - cr.top) - (container.clientHeight / 2 - el.clientHeight / 2);
    container.scrollTop += delta;
  }

  function updateLyricSync(force) {
    var lines = state.lyrics.lines;
    if (!lines || !lines.length) return;
    var idx = LRC.currentIndex(lines, engine.audio.currentTime);
    if (!force && idx === state.lyrics.index) return;
    state.lyrics.index = idx;

    var list = $('#lyricList'), big = $('#bigLyricList');
    var items = list.querySelectorAll('.lyric-line');
    var bigItems = big.querySelectorAll('.big-lyric-line');
    for (var i = 0; i < items.length; i++) items[i].classList.toggle('active', i === idx);
    for (var j = 0; j < bigItems.length; j++) bigItems[j].classList.toggle('active', j === idx);
    if (idx >= 0) {
      centerIn(list, items[idx]);
      centerIn(big, bigItems[idx]);
    }
  }

  /* ---------------- 渲染 ---------------- */
  function scheduleRender() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(function () { renderAlbums(); renderTrackList(); }, 140);
  }

  function renderAll() { renderAlbums(); renderTrackList(); updateLibSub(); }

  function updateLibSub() {
    var n = state.tracks.length;
    $('#libSub').textContent = n ? (n + ' 首歌曲 · 本地音乐库') : '还没有歌曲，导入本地音乐开始聆听';
  }

  function getVisibleTracks() {
    var list = state.tracks.slice();
    if (state.filter === 'fav') list = list.filter(isFav);
    if (state.activeAlbum) list = list.filter(function (t) { return t.album === state.activeAlbum; });
    if (state.search) {
      var q = state.search.toLowerCase();
      list = list.filter(function (t) {
        return (t.title + ' ' + t.artist + ' ' + t.album).toLowerCase().indexOf(q) !== -1;
      });
    }
    return list;
  }

  function renderAlbums() {
    var section = $('#albumSection'), grid = $('#albumGrid');
    var map = {};
    var order = [];
    state.tracks.forEach(function (t) {
      if (!map[t.album]) { map[t.album] = { name: t.album, artist: t.artist, cover: null, count: 0 }; order.push(t.album); }
      map[t.album].count++;
      if (!map[t.album].cover && t.coverUrl) map[t.album].cover = t.coverUrl;
    });

    if (!order.length || state.search) { section.classList.add('hidden'); return; }
    section.classList.remove('hidden');
    grid.innerHTML = '';

    order.slice(0, 18).forEach(function (name) {
      var a = map[name];
      var card = document.createElement('div');
      card.className = 'album-card';
      card.innerHTML =
        '<div class="album-cover">' +
          (a.cover ? '<img src="' + a.cover + '" alt="">' : '<span class="ph">♪</span>') +
          '<div class="play-fab">' +
            '<svg viewBox="0 0 24 24" style="width:16px;height:16px"><path d="M8 5l12 7-12 7z" fill="currentColor" stroke="none"/></svg>' +
          '</div>' +
        '</div>' +
        '<div class="name">' + esc(a.name) + '</div>' +
        '<div class="sub">' + esc(a.artist) + ' · ' + a.count + ' 首</div>';
      card.addEventListener('click', function () {
        state.activeAlbum = (state.activeAlbum === a.name) ? null : a.name;
        renderTrackList();
      });
      grid.appendChild(card);
    });
  }

  function renderTrackList() {
    var list = getVisibleTracks();
    var wrap = $('#trackList');
    $('#trackCount').textContent = list.length ? (list.length + ' 首') : '';
    $('#trackTitle').textContent = state.filter === 'fav'
      ? '我喜欢的音乐'
      : (state.activeAlbum || '全部歌曲');

    if (!list.length) {
      wrap.innerHTML =
        '<div class="empty-state">' +
          '<div class="empty-icon">' + (state.tracks.length ? '⌕' : '♪') + '</div>' +
          '<p>' + (state.tracks.length ? '没有匹配的歌曲' : '把音乐文件或文件夹拖到这里') + '</p>' +
          '<span>' + (state.tracks.length ? '试试更换搜索关键词' : '支持 MP3 · FLAC · WAV · OGG · M4A · AAC · OPUS · APE') + '</span>' +
        '</div>';
      return;
    }

    wrap.innerHTML = '';
    var frag = document.createDocumentFragment();
    list.forEach(function (t, i) {
      var row = document.createElement('div');
      row.className = 'track-row' + (t.id === state.currentId ? ' playing' : '');
      row.dataset.id = t.id;
      row.innerHTML =
        '<span class="col-idx">' + (i + 1) + '</span>' +
        '<div class="t-main">' +
          '<div class="t-thumb">' + (t.coverUrl ? '<img src="' + t.coverUrl + '" alt="">' : '♪') + '</div>' +
          '<div class="t-text"><div class="t-title">' + esc(t.title) + '</div></div>' +
        '</div>' +
        '<span class="col-artist">' + esc(t.artist) + '</span>' +
        '<span class="col-album">' + esc(t.album) + '</span>' +
        '<span class="col-dur">' + fmtTime(t.duration) + '</span>' +
        '<button class="fav-btn' + (isFav(t) ? ' is-fav' : '') + '" title="收藏">' + (isFav(t) ? '♥' : '♡') + '</button>';

      row.addEventListener('click', function (e) {
        if (e.target.closest('.fav-btn')) return;
        playTrack(t.id, { queue: list.map(function (x) { return x.id; }) });
      });
      row.querySelector('.fav-btn').addEventListener('click', function (e) {
        e.stopPropagation();
        toggleFav(t);
      });
      frag.appendChild(row);
    });
    wrap.appendChild(frag);
  }

  /* ---------------- 视图切换 ---------------- */
  function showView(name) {
    state.view = name;
    $$('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
    $$('.nav-item').forEach(function (b) { b.classList.toggle('active', b.dataset.view === name); });
    if (name === 'library') { renderAlbums(); renderTrackList(); }
  }

  /* ---------------- 均衡器 UI ---------------- */
  function buildEQ() {
    var wrap = $('#eqBands');
    wrap.innerHTML = '';
    engine.getBands().forEach(function (f, i) {
      var band = document.createElement('div');
      band.className = 'eq-band';
      var freq = f >= 1000 ? (f / 1000) + 'k' : String(f);
      band.innerHTML =
        '<span class="eq-val" data-i="' + i + '">0</span>' +
        '<input class="eq-slider" type="range" min="-12" max="12" step="0.5" value="0" data-i="' + i + '">' +
        '<span class="eq-freq">' + freq + '</span>';
      wrap.appendChild(band);
    });

    wrap.addEventListener('input', function (e) {
      var el = e.target.closest('.eq-slider');
      if (!el) return;
      var i = +el.dataset.i;
      var v = parseFloat(el.value);
      engine.setBand(i, v);
      var label = wrap.querySelector('.eq-val[data-i="' + i + '"]');
      if (label) label.textContent = (v > 0 ? '+' : '') + v;
      setActivePreset(matchPreset(engine.getGains()));
      saveSettings();
    });
  }

  function renderPresets() {
    var wrap = $('#eqPresets');
    wrap.innerHTML = '';
    Object.keys(AudioEngine.PRESETS).forEach(function (name) {
      var b = document.createElement('button');
      b.className = 'chip';
      b.textContent = name;
      b.dataset.preset = name;
      b.addEventListener('click', function () { applyPreset(name); });
      wrap.appendChild(b);
    });
  }

  function applyPreset(name) {
    if (!engine.setPreset(name)) return;
    syncEQSliders();
    state.eqPreset = name;
    setActivePreset(name);
    saveSettings();
  }

  function syncEQSliders() {
    var gains = engine.getGains();
    var sliders = $$('.eq-slider');
    sliders.forEach(function (el) {
      var i = +el.dataset.i;
      el.value = gains[i];
      var label = $('.eq-val[data-i="' + i + '"]');
      if (label) label.textContent = (gains[i] > 0 ? '+' : '') + gains[i];
    });
  }

  function matchPreset(gains) {
    var names = Object.keys(AudioEngine.PRESETS);
    for (var n = 0; n < names.length; n++) {
      var p = AudioEngine.PRESETS[names[n]];
      var same = true;
      for (var i = 0; i < p.length; i++) {
        if (Math.abs(p[i] - gains[i]) > 0.01) { same = false; break; }
      }
      if (same) return names[n];
    }
    return null;
  }

  function setActivePreset(name) {
    $$('#eqPresets .chip').forEach(function (c) {
      c.classList.toggle('active', c.dataset.preset === name);
    });
  }

  /* ---------------- 频谱可视化 ---------------- */
  function drawViz() {
    requestAnimationFrame(drawViz);
    var canvas = $('#viz');
    if (!canvas) return;
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;

    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var freq = engine.getFreq();
    if (!freq) return;

    var bars = Math.max(32, Math.min(96, Math.floor(w / 16)));
    var step = Math.max(1, Math.floor(freq.length / bars));
    var bw = w / bars;
    var grad = ctx.createLinearGradient(0, h, 0, h * 0.2);
    grad.addColorStop(0, 'rgba(124,92,255,0.85)');
    grad.addColorStop(1, 'rgba(33,212,253,0.92)');
    ctx.fillStyle = grad;

    for (var i = 0; i < bars; i++) {
      var sum = 0;
      for (var j = 0; j < step; j++) sum += freq[i * step + j];
      var v = Math.pow((sum / step) / 255, 0.85);
      var bh = Math.max(3, Math.min(h * 0.95, v * h * 1.15));
      ctx.fillRect(i * bw + 1.5, h - bh, bw - 3, bh);
    }
  }

  /* ---------------- 事件绑定 ---------------- */
  function bindNav() {
    $$('.nav-item').forEach(function (b) {
      b.addEventListener('click', function () { showView(b.dataset.view); });
    });
    $$('.side-item').forEach(function (btn) {
      btn.addEventListener('click', function () {
        $$('.side-item').forEach(function (x) { x.classList.remove('active'); });
        btn.classList.add('active');
        state.filter = btn.dataset.pl;
        state.activeAlbum = null;
        showView('library');
        renderAll();
      });
    });
  }

  function bindImport() {
    var fileInput = $('#fileInput'), folderInput = $('#folderInput');

    $('#importBtn').addEventListener('click', function () { fileInput.click(); });
    $('#filesBtn').addEventListener('click', function () { fileInput.click(); });
    $('#folderBtn').addEventListener('click', function () { folderInput.click(); });
    $('#addFilesBtn').addEventListener('click', function () { fileInput.click(); });
    $('#addFolderBtn').addEventListener('click', function () { folderInput.click(); });

    fileInput.addEventListener('change', function (e) {
      importFiles(e.target.files);
      e.target.value = '';
    });
    folderInput.addEventListener('change', function (e) {
      importFiles(e.target.files);
      e.target.value = '';
    });
  }

  function bindDragDrop() {
    var zone = $('#dropZone');
    var depth = 0;

    ['dragenter'].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        e.preventDefault();
        depth++;
        zone.classList.add('show');
      });
    });
    ['dragover'].forEach(function (ev) {
      document.addEventListener(ev, function (e) { e.preventDefault(); });
    });
    ['dragleave'].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        e.preventDefault();
        depth = Math.max(0, depth - 1);
        if (depth === 0) zone.classList.remove('show');
      });
    });
    document.addEventListener('drop', function (e) {
      e.preventDefault();
      depth = 0;
      zone.classList.remove('show');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        importFiles(e.dataTransfer.files);
      }
    });
  }

  function bindPlayer() {
    $('#btnPlay').addEventListener('click', togglePlay);
    $('#btnNext').addEventListener('click', function () { next(false); });
    $('#btnPrev').addEventListener('click', prev);

    $('#btnShuffle').addEventListener('click', function () {
      state.shuffle = !state.shuffle;
      $('#btnShuffle').classList.toggle('active', state.shuffle);
      toast(state.shuffle ? '随机播放已开启' : '随机播放已关闭');
      saveSettings();
    });

    $('#btnRepeat').addEventListener('click', cycleRepeat);

    var seek = $('#seek');
    seek.addEventListener('pointerdown', function () { seeking = true; });
    seek.addEventListener('pointerup', function () { seeking = false; });
    seek.addEventListener('input', function () {
      var d = engine.audio.duration || (trackById(state.currentId) || {}).duration || 0;
      var t = (seek.value / 1000) * d;
      $('#curTime').textContent = fmtTime(t);
      engine.seek(t);
    });

    var vol = $('#volume');
    vol.addEventListener('input', function () {
      engine.setVolume(vol.value / 100);
      saveSettings();
    });

    $('#pbFav').addEventListener('click', function () { toggleFav(trackById(state.currentId)); });
    $('#npFav').addEventListener('click', function () { toggleFav(trackById(state.currentId)); });

    $('#btnEq2').addEventListener('click', function () { showView('equalizer'); });
  }

  function bindEQ() {
    $('#eqToggle').addEventListener('change', function (e) {
      engine.setEQEnabled(e.target.checked);
      saveSettings();
    });
    $('#eqReset').addEventListener('click', function () { applyPreset('平坦'); });
  }

  function bindLyrics() {
    $('#loadLrcBtn').addEventListener('click', function () { $('#lrcInput').click(); });
    $('#lrcInput').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      f.text().then(function (txt) {
        var parsed = LRC.parse(txt);
        var t = trackById(state.currentId);
        if (t) t.lyrics = parsed;
        state.lyrics = parsed;
        renderLyrics();
        toast(parsed.lines.length ? '歌词已载入' : '未解析到有效歌词');
      }).catch(function () { toast('歌词读取失败'); });
      e.target.value = '';
    });

    $('#npLyricBtn').addEventListener('click', function () { $('#lyricOverlay').classList.add('show'); });
    $('#lyricClose').addEventListener('click', function () { $('#lyricOverlay').classList.remove('show'); });
  }

  function bindTheme() {
    function toggleTheme() {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      document.body.classList.toggle('light', state.theme === 'light');
      saveSettings();
    }
    $('#themeToggle').addEventListener('click', toggleTheme);
    $('#themeBtn2').addEventListener('click', toggleTheme);
  }

  function bindSearch() {
    $('#searchInput').addEventListener('input', function (e) {
      state.search = e.target.value.trim();
      renderAll();
    });
  }

  function bindKeys() {
    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;

      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      else if (e.code === 'ArrowRight') { engine.seek(engine.audio.currentTime + 5); }
      else if (e.code === 'ArrowLeft') { engine.seek(engine.audio.currentTime - 5); }
      else if (e.code === 'ArrowUp') {
        e.preventDefault();
        var up = Math.min(100, (+$('#volume').value) + 5);
        $('#volume').value = up;
        engine.setVolume(up / 100);
        saveSettings();
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        var down = Math.max(0, (+$('#volume').value) - 5);
        $('#volume').value = down;
        engine.setVolume(down / 100);
        saveSettings();
      } else if (e.key === 'n' || e.key === 'N') { next(false); }
      else if (e.key === 'Escape') { $('#lyricOverlay').classList.remove('show'); }
    });
  }

  function bindMediaKeys() {
    if (window.aurora && window.aurora.onMediaKey) {
      window.aurora.onMediaKey(function (action) {
        if (action === 'playpause') togglePlay();
        else if (action === 'next') next(false);
        else if (action === 'prev') prev();
        else if (action === 'stop') { engine.pause(); engine.seek(0); }
      });
    }
  }

  /* ---------------- 初始化 ---------------- */
  function init() {
    loadSettings();

    document.body.classList.toggle('light', state.theme === 'light');
    $('#volume').value = Math.round(engine.volume * 100);
    engine.setVolume(engine.volume);
    $('#eqToggle').checked = engine.eqEnabled;

    buildEQ();
    renderPresets();
    syncEQSliders();
    setActivePreset(matchPreset(engine.getGains()));
    updateRepeatUI();
    $('#btnShuffle').classList.toggle('active', state.shuffle);

    engine.onEvent = function (ev) {
      if (ev === 'play') { state.playing = true; syncPlayUI(); }
      else if (ev === 'pause') { state.playing = false; syncPlayUI(); }
      else if (ev === 'ended') { onEnded(); }
      else if (ev === 'timeupdate') { updateProgress(); updateLyricSync(false); }
      else if (ev === 'loadedmetadata' || ev === 'durationchange') { updateProgress(); }
    };

    bindNav();
    bindImport();
    bindDragDrop();
    bindPlayer();
    bindEQ();
    bindLyrics();
    bindTheme();
    bindSearch();
    bindKeys();
    bindMediaKeys();

    renderAll();
    updateNowPlaying();
    syncPlayUI();
    drawViz();

    console.log('[Aurora] ready · tracks=' + state.tracks.length);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
