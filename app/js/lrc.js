/* ============================================================
 * lrc.js — LRC 歌词解析（支持多时间戳、元信息、偏移）
 * ============================================================ */
(function (global) {
  'use strict';

  var TIME_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

  function parse(text) {
    var lines = [];
    var meta = {};
    if (!text) return { meta: meta, lines: lines };

    text.split(/\r?\n/).forEach(function (raw) {
      // 元信息标签 [ti:] [ar:] [al:] [by:] [offset:]
      var mm = raw.match(/^\s*\[(ti|ar|al|by|offset|length|re|ve):\s*(.*?)\s*\]\s*$/i);
      if (mm) {
        meta[mm[1].toLowerCase()] = mm[2];
        return;
      }

      var times = [];
      var m;
      TIME_RE.lastIndex = 0;
      while ((m = TIME_RE.exec(raw)) !== null) {
        var min = parseInt(m[1], 10) || 0;
        var sec = parseInt(m[2], 10) || 0;
        var frac = m[3] || '';
        var ms = 0;
        if (frac.length === 1) ms = parseInt(frac, 10) * 100;
        else if (frac.length === 2) ms = parseInt(frac, 10) * 10;
        else if (frac.length === 3) ms = parseInt(frac, 10);
        times.push(min * 60 + sec + ms / 1000);
      }

      var txt = raw.replace(TIME_RE, '').trim();
      if (times.length) {
        times.forEach(function (t) { lines.push({ time: t, text: txt }); });
      } else if (txt) {
        // 无时间戳的纯文本行（有的歌词文件会有），忽略
      }
    });

    // 应用 offset（毫秒，正值表示歌词提前）
    var offset = parseFloat(meta.offset || '0') || 0;
    if (offset) {
      lines.forEach(function (l) { l.time = Math.max(0, l.time - offset / 1000); });
    }

    lines.sort(function (a, b) { return a.time - b.time; });
    return { meta: meta, lines: lines };
  }

  // 二分查找当前行索引
  function currentIndex(lines, t) {
    if (!lines || !lines.length) return -1;
    var lo = 0, hi = lines.length - 1, ans = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (lines[mid].time <= t + 0.05) { ans = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    return ans;
  }

  global.LRC = { parse: parse, currentIndex: currentIndex };
})(window);
