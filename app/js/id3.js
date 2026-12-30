/* ============================================================
 * id3.js — 零依赖的 ID3v2 / ID3v1 标签读取器
 * 提取：标题 / 歌手 / 专辑 / 年份 / 内嵌封面
 * ============================================================ */
(function (global) {
  'use strict';

  function syncsafe(b, o) {
    return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) |
           ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
  }

  function u32(b, o) {
    return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  }

  function decode(bytes, enc) {
    if (!bytes || !bytes.length) return '';
    try {
      if (enc === 0) return new TextDecoder('iso-8859-1').decode(bytes);
      if (enc === 1) return new TextDecoder('utf-16').decode(bytes);
      if (enc === 2) return new TextDecoder('utf-16be').decode(bytes);
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    } catch (e) {
      try { return new TextDecoder('utf-8', { fatal: false }).decode(bytes); } catch (e2) { return ''; }
    }
  }

  function clean(s) {
    return (s || '').replace(/\u0000+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // 在字节流中查找终止符（0x00，UTF-16 为双 0x00）
  function findTerminator(bytes, start, wide) {
    if (wide) {
      for (var i = start; i + 1 < bytes.length; i += 2) {
        if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
      }
      return bytes.length;
    }
    for (var j = start; j < bytes.length; j++) if (bytes[j] === 0) return j;
    return bytes.length;
  }

  function readV1(buffer) {
    var b = new Uint8Array(buffer);
    if (b.length < 128) return null;
    var o = b.length - 128;
    if (String.fromCharCode(b[o], b[o + 1], b[o + 2]) !== 'TAG') return null;
    function field(start, len) { return clean(decode(b.slice(start, start + len), 0)); }
    return { title: field(o + 3, 30), artist: field(o + 33, 30), album: field(o + 63, 30), year: field(o + 93, 4) };
  }

  function parseFilename(name) {
    var base = (name || '').replace(/\.[^.]+$/, '');
    var parts = base.split(/\s+-\s+/);
    if (parts.length >= 2) {
      return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
    }
    return { title: base.trim() || '未知歌曲', artist: '' };
  }

  function readTags(arrayBuffer, fileName) {
    var result = { title: '', artist: '', album: '', year: '', cover: null, hasTag: false };

    try {
      var b = new Uint8Array(arrayBuffer);
      if (b.length > 10 && String.fromCharCode(b[0], b[1], b[2]) === 'ID3') {
        result.hasTag = true;
        var ver = b[3];
        var tagSize = syncsafe(b, 6);
        var pos = 10;
        var end = Math.min(10 + tagSize, b.length);

        while (pos + 10 <= end) {
          var id = String.fromCharCode(b[pos], b[pos + 1], b[pos + 2], b[pos + 3]);
          if (!/^[A-Z0-9]{4}$/.test(id)) break;              // 进入 padding
          var size = (ver === 4) ? syncsafe(b, pos + 4) : u32(b, pos + 4);
          var ds = pos + 10;
          if (size <= 0 || ds + size > b.length) break;
          var data = b.slice(ds, ds + size);

          if (id === 'APIC') {
            try {
              var enc = data[0];
              var mimeEnd = findTerminator(data, 1, false);
              var mime = decode(data.slice(1, mimeEnd), 0) || 'image/jpeg';
              var p = mimeEnd + 1;        // 图片类型 1B
              p += 1;
              var wide = (enc === 1 || enc === 2);
              var descEnd = findTerminator(data, p, wide);
              var imgStart = wide ? descEnd + 2 : descEnd + 1;
              if (imgStart < data.length) {
                result.cover = new Blob([data.slice(imgStart)], { type: mime });
              }
            } catch (e) { /* 封面解析失败忽略 */ }
          } else if (id[0] === 'T') {
            result[id] = clean(decode(data.slice(1), data[0]));
          }
          pos = ds + size;
        }

        result.title = result.TIT2 || '';
        result.artist = result.TPE1 || result.TPE2 || '';
        result.album = result.TALB || '';
        result.year = result.TYER || result.TDRC || '';
      }

      if (!result.title && !result.artist) {
        var v1 = readV1(b.buffer);
        if (v1) {
          result.title = v1.title; result.artist = v1.artist;
          result.album = v1.album; result.year = v1.year;
          result.hasTag = true;
        }
      }
    } catch (e) {
      console.warn('[ID3] parse error:', e);
    }

    // 回退：文件名推断
    if (!result.title) {
      var fn = parseFilename(fileName);
      result.title = fn.title;
      if (!result.artist) result.artist = fn.artist;
    }
    if (!result.artist) result.artist = '未知歌手';
    if (!result.album) result.album = '未知专辑';
    return result;
  }

  global.ID3 = { readTags: readTags };
})(window);
