/* ============================================================
 * audio-engine.js — Web Audio 播放引擎
 * 链路：MediaElementSource → 10 段 PEQ → 前置增益 → 分析器 → 音量 → 输出
 * ============================================================ */
(function (global) {
  'use strict';

  var BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

  var PRESETS = {
    '平坦':   [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    '流行':   [-1, 0, 1, 2, 3, 2, 1, 0, -1, -2],
    '摇滚':   [4, 3, 2, 0, -1, -1, 0, 2, 3, 4],
    '古典':   [3, 2, 1, 0, 0, 0, -1, -1, 0, 1],
    '爵士':   [3, 2, 1, 2, -1, -1, 0, 1, 2, 3],
    '重低音': [7, 6, 5, 3, 1, 0, 0, 0, 0, 0],
    '人声':   [-3, -2, -1, 1, 3, 4, 4, 2, 0, -2],
    '电子':   [4, 3, 1, 0, -1, 0, 1, 2, 3, 4]
  };

  function AudioEngine() {
    this.audio = new Audio();
    this.audio.preload = 'metadata';
    this.audio.volume = 1;          // 音量交给 GainNode 统一控制
    this.ctx = null;
    this.source = null;
    this.filters = [];
    this.preamp = null;
    this.analyser = null;
    this.volumeGain = null;
    this.bands = BANDS.slice();
    this.gains = new Array(BANDS.length).fill(0);
    this.eqEnabled = true;
    this.volume = 0.8;
    this.onEvent = null;
    this._freq = null;

    var self = this;
    ['play', 'pause', 'ended', 'timeupdate', 'loadedmetadata', 'durationchange',
     'error', 'waiting', 'playing', 'seeking', 'seeked'].forEach(function (ev) {
      self.audio.addEventListener(ev, function () {
        if (self.onEvent) self.onEvent(ev, self.audio);
      });
    });
  }

  AudioEngine.prototype._ensureGraph = function () {
    if (this.ctx) return;
    var Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx();

    this.source = this.ctx.createMediaElementSource(this.audio);

    var node = this.source;
    var self = this;
    this.filters = this.bands.map(function (f) {
      var b = self.ctx.createBiquadFilter();
      b.type = 'peaking';
      b.frequency.value = f;
      b.Q.value = 1.0;
      b.gain.value = 0;
      return b;
    });
    this.filters.forEach(function (b) { node.connect(b); node = b; });

    this.preamp = this.ctx.createGain();
    this.preamp.gain.value = 1;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.82;

    this.volumeGain = this.ctx.createGain();
    this.volumeGain.gain.value = this.volume;

    node.connect(this.preamp);
    this.preamp.connect(this.analyser);
    this.analyser.connect(this.volumeGain);
    this.volumeGain.connect(this.ctx.destination);

    this._apply();
  };

  AudioEngine.prototype._apply = function () {
    if (!this.filters.length) return;
    var self = this;
    this.filters.forEach(function (b, i) {
      b.gain.value = self.eqEnabled ? self.gains[i] : 0;
    });
    if (this.preamp) {
      // 防止提升过多导致削波：按最大增益做反相衰减
      var maxBoost = 0;
      if (this.eqEnabled) {
        for (var i = 0; i < this.gains.length; i++) maxBoost = Math.max(maxBoost, this.gains[i]);
      }
      this.preamp.gain.value = Math.pow(10, -maxBoost / 20);
    }
  };

  AudioEngine.prototype.load = function (url, autoplay) {
    this._ensureGraph();
    this.audio.src = url;
    this.audio.load();
    if (autoplay) return this.play();
  };

  AudioEngine.prototype.play = function () {
    this._ensureGraph();
    var self = this;
    var resume = (this.ctx.state === 'suspended') ? this.ctx.resume() : Promise.resolve();
    return resume.then(function () { return self.audio.play(); });
  };

  AudioEngine.prototype.pause = function () { this.audio.pause(); };

  AudioEngine.prototype.toggle = function () {
    if (this.audio.paused) return this.play();
    this.pause();
    return Promise.resolve();
  };

  AudioEngine.prototype.seek = function (t) {
    if (isFinite(t)) this.audio.currentTime = Math.max(0, t);
  };

  AudioEngine.prototype.setVolume = function (v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.volumeGain) this.volumeGain.gain.value = this.volume;
  };

  AudioEngine.prototype.setEQEnabled = function (on) {
    this.eqEnabled = !!on;
    this._apply();
  };

  AudioEngine.prototype.setBand = function (i, gain) {
    if (i < 0 || i >= this.gains.length) return;
    this.gains[i] = gain;
    this._apply();
  };

  AudioEngine.prototype.setPreset = function (name) {
    var p = PRESETS[name];
    if (!p) return false;
    this.gains = p.slice(0, this.bands.length);
    this._apply();
    return true;
  };

  AudioEngine.prototype.getBands = function () { return this.bands.slice(); };
  AudioEngine.prototype.getGains = function () { return this.gains.slice(); };

  AudioEngine.prototype.getFreq = function () {
    if (!this.analyser) return null;
    if (!this._freq || this._freq.length !== this.analyser.frequencyBinCount) {
      this._freq = new Uint8Array(this.analyser.frequencyBinCount);
    }
    this.analyser.getByteFrequencyData(this._freq);
    return this._freq;
  };

  AudioEngine.PRESETS = PRESETS;
  AudioEngine.BANDS = BANDS;
  global.AudioEngine = AudioEngine;
})(window);
