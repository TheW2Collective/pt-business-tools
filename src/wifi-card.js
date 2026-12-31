/* W2 Wi-Fi QR card engine (cook job 288, 23 Dec 2026). Plain JS, no dependencies, no network.
 * Runs in the browser (window.W2Wifi) and in Node (require('./wifi-card.js')). Nothing is sent anywhere.
 *
 * What it does
 * - QR encoder written here (no third-party code): byte mode, versions 1-10, error correction level M,
 *   mask chosen by the ISO/IEC 18004 penalty score. Output: SVG (one path, crisp in print), a PNG built in
 *   plain JS (no canvas needed) and a canvas drawing for the browser.
 * - Wi-Fi payload: WIFI:T:<WPA|WEP|nopass>;S:<ssid>;P:<password>;H:true;; with \ ; , : " escaped by a
 *   backslash. WPA2 and WPA3 are both "WPA". H:true is written only for a hidden network (readers take a
 *   missing H as false, and the shorter code is easier to scan); P is left out for an open network.
 * - Card texts in pt-PT and British English (the page lays them out; the engine never touches the DOM).
 * Sources: ISO/IEC 18004:2015 (QR); the WIFI: format as the ZXing project documents it
 * (github.com/zxing/zxing/wiki/Barcode-Contents#wi-fi-network-config-android-ios-11), which phone cameras read.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.W2Wifi = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- QR tables (level M only, versions 1-10) ----
  // [EC codewords per block, blocks in group 1, data codewords per block in group 1, blocks in group 2 (one more data codeword)]
  var M_BLOCKS = [null, [10, 1, 16, 0], [16, 1, 28, 0], [26, 1, 44, 0], [18, 2, 32, 0], [24, 2, 43, 0],
    [16, 4, 27, 0], [18, 4, 31, 0], [22, 2, 38, 2], [22, 3, 36, 2], [26, 4, 43, 1]];
  var ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  var MAX_VERSION = 10;
  var ECL_BITS = 0; // level M in the format information

  function dataCodewords(v) { var b = M_BLOCKS[v]; return b[1] * b[2] + b[3] * (b[2] + 1); }
  function countBits(v) { return v < 10 ? 8 : 16; }
  // Most bytes that fit in byte mode at level M (14, 26, 42 ... 213), with or without the UTF-8 ECI header (12 bits).
  function capacity(v, eci) { return Math.floor((dataCodewords(v) * 8 - 4 - countBits(v) - (eci ? 12 : 0)) / 8); }

  // ---- UTF-8 ----
  function utf8(s) {
    var out = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length) {
        var d = s.charCodeAt(i + 1);
        if (d >= 0xdc00 && d < 0xe000) { c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++; }
      }
      if (c >= 0xd800 && c < 0xe000) c = 0xfffd;
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }

  // ---- Reed-Solomon over GF(256), polynomial 0x11d ----
  var EXP = new Array(512), LOG = new Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  }());
  function gmul(a, b) { return a && b ? EXP[LOG[a] + LOG[b]] : 0; }
  function rsGenerator(n) {
    var g = [1];
    for (var i = 0; i < n; i++) {
      var next = new Array(g.length + 1).fill(0);
      for (var j = 0; j < g.length; j++) { next[j] ^= g[j]; next[j + 1] ^= gmul(g[j], EXP[i]); }
      g = next;
    }
    return g;
  }
  function rsRemainder(data, n) {
    var g = rsGenerator(n), r = new Array(n).fill(0);
    for (var i = 0; i < data.length; i++) {
      var f = data[i] ^ r[0];
      r.shift(); r.push(0);
      for (var j = 0; j < n; j++) r[j] ^= gmul(g[j + 1], f);
    }
    return r;
  }

  // ---- bit stream -> codewords with EC, interleaved ----
  function codewords(bytes, v, eci) {
    var bits = [];
    function put(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    if (eci) { put(7, 4); put(26, 8); }      // ECI 000026 = UTF-8
    put(4, 4); put(bytes.length, countBits(v));
    for (var i = 0; i < bytes.length; i++) put(bytes[i], 8);
    var cap = dataCodewords(v) * 8;
    put(0, Math.min(4, cap - bits.length));
    while (bits.length % 8) bits.push(0);
    var data = [];
    for (var k = 0; k < bits.length; k += 8) { var b = 0; for (var m = 0; m < 8; m++) b = (b << 1) | bits[k + m]; data.push(b); }
    for (var p = 0; data.length < dataCodewords(v); p++) data.push(p % 2 ? 0x11 : 0xec);

    var t = M_BLOCKS[v], ecLen = t[0], blocks = [], ecs = [], pos = 0;
    for (var n = 0; n < t[1] + t[3]; n++) {
      var len = t[2] + (n < t[1] ? 0 : 1), blk = data.slice(pos, pos + len);
      pos += len; blocks.push(blk); ecs.push(rsRemainder(blk, ecLen));
    }
    var out = [];
    for (var c = 0; c < t[2] + 1; c++) for (var q = 0; q < blocks.length; q++) if (c < blocks[q].length) out.push(blocks[q][c]);
    for (var e = 0; e < ecLen; e++) for (var w = 0; w < ecs.length; w++) out.push(ecs[w][e]);
    return out;
  }

  // ---- matrix ----
  function bch(data, gen, shift) {
    var r = data << shift;
    var glen = Math.floor(Math.log(gen) / Math.LN2);
    for (var b = 31; b >= glen; b--) if ((r >>> b) & 1) r ^= gen << (b - glen);
    return (data << shift) | r;
  }
  function formatBits(mask) { return bch((ECL_BITS << 3) | mask, 0x537, 10) ^ 0x5412; }
  function versionBits(v) { return bch(v, 0x1f25, 12); }

  function Matrix(v) {
    this.version = v; this.size = 17 + 4 * v;
    this.m = new Uint8Array(this.size * this.size);
    this.fn = new Uint8Array(this.size * this.size);
  }
  Matrix.prototype.set = function (x, y, dark, isFn) {
    var i = y * this.size + x; this.m[i] = dark ? 1 : 0; if (isFn) this.fn[i] = 1;
  };
  Matrix.prototype.get = function (x, y) { return this.m[y * this.size + x] === 1; };

  function drawFunctions(mx) {
    var s = mx.size, v = mx.version, i, j;
    for (i = 0; i < s; i++) { mx.set(6, i, i % 2 === 0, true); mx.set(i, 6, i % 2 === 0, true); }
    [[3, 3], [s - 4, 3], [3, s - 4]].forEach(function (c) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var x = c[0] + dx, y = c[1] + dy;
        if (x < 0 || y < 0 || x >= s || y >= s) continue;
        var d = Math.max(Math.abs(dx), Math.abs(dy));
        mx.set(x, y, d !== 2 && d !== 4, true);
      }
    });
    var al = ALIGN[v], n = al.length;
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue;
      for (var ay = -2; ay <= 2; ay++) for (var ax = -2; ax <= 2; ax++)
        mx.set(al[i] + ax, al[j] + ay, Math.max(Math.abs(ax), Math.abs(ay)) !== 1, true);
    }
    drawFormat(mx, 0);
    if (v >= 7) {
      var vb = versionBits(v);
      for (i = 0; i < 18; i++) {
        var bit = (vb >>> i) & 1, a = s - 11 + i % 3, b = Math.floor(i / 3);
        mx.set(a, b, bit, true); mx.set(b, a, bit, true);
      }
    }
  }
  function drawFormat(mx, mask) {
    var s = mx.size, f = formatBits(mask), i;
    function bit(k) { return (f >>> k) & 1; }
    for (i = 0; i <= 5; i++) mx.set(8, i, bit(i), true);
    mx.set(8, 7, bit(6), true); mx.set(8, 8, bit(7), true); mx.set(7, 8, bit(8), true);
    for (i = 9; i < 15; i++) mx.set(14 - i, 8, bit(i), true);
    for (i = 0; i < 8; i++) mx.set(s - 1 - i, 8, bit(i), true);
    for (i = 8; i < 15; i++) mx.set(8, s - 15 + i, bit(i), true);
    mx.set(8, s - 8, 1, true); // the dark module
  }
  function placeData(mx, cw) {
    var s = mx.size, k = 0, total = cw.length * 8;
    for (var right = s - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < s; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = right - j, up = ((right + 1) & 2) === 0, y = up ? s - 1 - vert : vert;
          if (mx.fn[y * s + x]) continue;
          var d = 0;
          if (k < total) { d = (cw[k >>> 3] >>> (7 - (k & 7))) & 1; k++; }
          mx.m[y * s + x] = d;
        }
      }
    }
  }
  var MASKS = [
    function (x, y) { return (x + y) % 2 === 0; },
    function (x, y) { return y % 2 === 0; },
    function (x) { return x % 3 === 0; },
    function (x, y) { return (x + y) % 3 === 0; },
    function (x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; },
    function (x, y) { return (x * y) % 2 + (x * y) % 3 === 0; },
    function (x, y) { return ((x * y) % 2 + (x * y) % 3) % 2 === 0; },
    function (x, y) { return ((x + y) % 2 + (x * y) % 3) % 2 === 0; }
  ];
  function applyMask(mx, mask) {
    var s = mx.size, f = MASKS[mask];
    for (var y = 0; y < s; y++) for (var x = 0; x < s; x++) if (!mx.fn[y * s + x] && f(x, y)) mx.m[y * s + x] ^= 1;
  }

  // ISO/IEC 18004 section 7.8.3: N1 = 3, N2 = 3, N3 = 40, N4 = 10.
  var FINDER_A = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], FINDER_B = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  function penalty(mx) {
    var s = mx.size, m = mx.m, score = 0, dark = 0, x, y;
    function at(px, py, horiz) { return horiz ? m[py * s + px] : m[px * s + py]; }
    for (var pass = 0; pass < 2; pass++) {
      var horiz = pass === 0;
      for (y = 0; y < s; y++) {
        var run = 1;
        for (x = 1; x <= s; x++) {
          if (x < s && at(x, y, horiz) === at(x - 1, y, horiz)) run++;
          else { if (run >= 5) score += 3 + run - 5; run = 1; }
        }
        for (x = 0; x + 11 <= s; x++) {
          var a = true, b = true;
          for (var k = 0; k < 11 && (a || b); k++) {
            var c = at(x + k, y, horiz);
            if (c !== FINDER_A[k]) a = false;
            if (c !== FINDER_B[k]) b = false;
          }
          if (a) score += 40;
          if (b) score += 40;
        }
      }
    }
    for (y = 0; y < s - 1; y++) for (x = 0; x < s - 1; x++) {
      var v = m[y * s + x];
      if (v === m[y * s + x + 1] && v === m[(y + 1) * s + x] && v === m[(y + 1) * s + x + 1]) score += 3;
    }
    for (var i = 0; i < m.length; i++) dark += m[i];
    score += Math.floor(Math.abs(dark * 20 - m.length * 10) / m.length) * 10;
    return score;
  }

  /* encode(text | byte array, {minVersion, mask, eci}) -> {ok, version, size, mask, bytes, get(x, y), rows}
   * or {ok: false, code: 'too-long', bytes, max}. */
  function encode(input, opts) {
    opts = opts || {};
    var bytes = typeof input === 'string' ? utf8(input) : Array.prototype.slice.call(input);
    var eci = !!opts.eci, v;
    for (v = Math.max(1, opts.minVersion || 1); v <= MAX_VERSION; v++) if (bytes.length <= capacity(v, eci)) break;
    if (v > MAX_VERSION) return { ok: false, code: 'too-long', bytes: bytes.length, max: capacity(MAX_VERSION, eci) };
    var cw = codewords(bytes, v, eci), best = null, bestScore = Infinity, scores = [];
    var masks = opts.mask === undefined ? [0, 1, 2, 3, 4, 5, 6, 7] : [opts.mask];
    for (var i = 0; i < masks.length; i++) {
      var mx = new Matrix(v);
      drawFunctions(mx); placeData(mx, cw); applyMask(mx, masks[i]); drawFormat(mx, masks[i]);
      var sc = penalty(mx); scores.push(sc);
      if (sc < bestScore) { bestScore = sc; best = mx; best.mask = masks[i]; }
    }
    var size = best.size, mm = best.m, rows = [];
    for (var y = 0; y < size; y++) rows.push(Array.prototype.slice.call(mm.subarray(y * size, (y + 1) * size)));
    return {
      ok: true, version: v, size: size, mask: best.mask, ecl: 'M', eci: eci, bytes: bytes.length, penalty: bestScore, scores: scores,
      rows: rows, get: function (x, y) { return x >= 0 && y >= 0 && x < size && y < size && mm[y * size + x] === 1; }
    };
  }

  // ---- SVG: one path, a module = 1 unit, quiet zone of 4 modules by default ----
  function xml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function toSVG(qr, o) {
    o = o || {};
    var q = o.quiet === undefined ? 4 : o.quiet, n = qr.size + 2 * q, d = [];
    for (var y = 0; y < qr.size; y++) {
      for (var x = 0; x < qr.size; x++) {
        if (!qr.get(x, y)) continue;
        var run = 1;
        while (x + run < qr.size && qr.get(x + run, y)) run++;
        d.push('M' + (x + q) + ' ' + (y + q) + 'h' + run + 'v1h-' + run + 'z');
        x += run - 1;
      }
    }
    var size = o.size ? ' width="' + xml(o.size) + '" height="' + xml(o.size) + '"' : '';
    var label = o.title ? ' role="img" aria-label="' + xml(o.title) + '"' : ' aria-hidden="true"';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + ' ' + n + '"' + size + label + ' shape-rendering="crispEdges">' +
      '<rect width="' + n + '" height="' + n + '" fill="' + xml(o.light || '#fff') + '"/>' +
      '<path fill="' + xml(o.dark || '#0e1111') + '" d="' + d.join('') + '"/></svg>';
  }

  // ---- PNG in plain JS: 1-bit greyscale, stored (uncompressed) deflate blocks ----
  var CRC = (function () {
    var t = new Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  }());
  function crc32(arr, from, to) {
    var c = 0xffffffff;
    for (var i = from; i < to; i++) c = CRC[(c ^ arr[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function u32(out, v) { out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); }
  function chunk(out, type, data) {
    u32(out, data.length);
    var start = out.length;
    for (var i = 0; i < 4; i++) out.push(type.charCodeAt(i));
    for (var j = 0; j < data.length; j++) out.push(data[j]);
    u32(out, crc32(out, start, out.length));
  }
  function toPNG(qr, o) {
    o = o || {};
    var q = o.quiet === undefined ? 4 : o.quiet, scale = o.scale || 10, px = (qr.size + 2 * q) * scale;
    var rowBytes = Math.ceil(px / 8), raw = [];
    for (var y = 0; y < px; y++) {
      raw.push(0);
      var my = Math.floor(y / scale) - q;
      for (var b = 0; b < rowBytes; b++) {
        var byte = 0;
        for (var k = 0; k < 8; k++) {
          var x = b * 8 + k, white = 1;
          if (x < px && qr.get(Math.floor(x / scale) - q, my)) white = 0;
          if (x >= px) white = 1;
          byte = (byte << 1) | white;
        }
        raw.push(byte);
      }
    }
    var z = [0x78, 0x01], a = 1, bsum = 0;
    for (var i = 0; i < raw.length; i += 65535) {
      var len = Math.min(65535, raw.length - i), last = i + len >= raw.length ? 1 : 0;
      z.push(last, len & 255, len >>> 8, ~len & 255, (~len >>> 8) & 255);
      for (var j = i; j < i + len; j++) { z.push(raw[j]); a = (a + raw[j]) % 65521; bsum = (bsum + a) % 65521; }
    }
    u32(z, ((bsum << 16) | a) >>> 0);
    var out = [137, 80, 78, 71, 13, 10, 26, 10], ihdr = [];
    u32(ihdr, px); u32(ihdr, px); ihdr.push(1, 0, 0, 0, 0);
    chunk(out, 'IHDR', ihdr);
    if (o.dpi) { var ppm = Math.round(o.dpi / 0.0254), phys = []; u32(phys, ppm); u32(phys, ppm); phys.push(1); chunk(out, 'pHYs', phys); }
    chunk(out, 'IDAT', z); chunk(out, 'IEND', []);
    return new Uint8Array(out);
  }

  // ---- canvas (browser): draws the code; the page calls canvas.toBlob for its own PNG of the whole card if it wants ----
  function drawCanvas(qr, canvas, o) {
    o = o || {};
    var q = o.quiet === undefined ? 4 : o.quiet, scale = o.scale || 10, px = (qr.size + 2 * q) * scale;
    canvas.width = px; canvas.height = px;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = o.light || '#fff'; ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = o.dark || '#0e1111';
    for (var y = 0; y < qr.size; y++) for (var x = 0; x < qr.size; x++)
      if (qr.get(x, y)) ctx.fillRect((x + q) * scale, (y + q) * scale, scale, scale);
    return canvas;
  }

  // ---- Wi-Fi ----
  function escapeWifi(s) { return String(s).replace(/([\\;,:"])/g, '\\$1'); }
  var SECURITY = { WPA: 'WPA', WPA2: 'WPA', WPA3: 'WPA', 'WPA2/WPA3': 'WPA', SAE: 'WPA', WEP: 'WEP', NOPASS: 'nopass', OPEN: 'nopass', NONE: 'nopass', '': 'nopass' };
  function isHex(s) { return /^[0-9a-fA-F]+$/.test(s); }

  /* wifi({ssid, password, security: 'WPA'|'WPA2'|'WPA3'|'WEP'|'nopass', hidden}) ->
   * {ok, code, payload, security, warnings[]}; codes: ok, ssid-missing, ssid-long, password-missing, password-long, security */
  function wifi(f) {
    f = f || {};
    var ssid = String(f.ssid == null ? '' : f.ssid), pass = String(f.password == null ? '' : f.password);
    var sec = SECURITY[String(f.security == null ? 'WPA' : f.security).toUpperCase()];
    var warnings = [];
    function fail(code) { return { ok: false, code: code, payload: '', security: sec, warnings: warnings }; }
    if (!sec) return fail('security');
    if (!ssid.length) return fail('ssid-missing');
    if (utf8(ssid).length > 32) return fail('ssid-long');
    if (/^\s|\s$/.test(ssid)) warnings.push('ssid-spaces');
    if (sec === 'nopass') { if (pass.length) warnings.push('password-ignored'); pass = ''; }
    else if (!pass.length) return fail('password-missing');
    if (sec === 'WPA') {
      if (pass.length > 64 || (pass.length === 64 && !isHex(pass))) return fail('password-long');
      if (pass.length < 8) warnings.push('password-short');
      if (/[^\x20-\x7e]/.test(pass)) warnings.push('password-not-ascii');
    }
    if (sec === 'WEP' && [5, 13, 16, 29].indexOf(pass.length) < 0 && !([10, 26, 32, 58].indexOf(pass.length) >= 0 && isHex(pass))) warnings.push('wep-length');
    if (sec === 'WEP') warnings.push('wep-old');
    var p = 'WIFI:T:' + sec + ';S:' + escapeWifi(ssid) + ';';
    if (sec !== 'nopass') p += 'P:' + escapeWifi(pass) + ';';
    if (f.hidden) p += 'H:true;';
    p += ';';
    return { ok: true, code: 'ok', payload: p, security: sec, warnings: warnings };
  }

  /* Reads a WIFI: string back (for the tests and for a "check" line on the page). */
  function parseWifi(s) {
    if (!/^WIFI:/.test(s)) return null;
    var out = {}, key = '', val = '', inKey = true, i = 5;
    for (; i < s.length; i++) {
      var c = s[i];
      if (c === '\\' && i + 1 < s.length && !inKey) { val += s[++i]; continue; }
      if (inKey) { if (c === ':') inKey = false; else if (c === ';') break; else key += c; continue; }
      if (c === ';') { out[key] = val; key = ''; val = ''; inKey = true; continue; }
      val += c;
    }
    return { security: out.T || 'nopass', ssid: out.S || '', password: out.P || '', hidden: out.H === 'true' };
  }

  // ---- card ----
  var L = {
    pt: {
      heading: 'Wi-Fi', scan: 'Aponte a câmara do telemóvel', network: 'Rede', password: 'Palavra-passe',
      inCode: 'A palavra-passe está no código', open: 'Rede aberta, sem palavra-passe', hidden: 'Rede oculta',
      footer: 'Feito em thew2collective.com',
      privacy: 'Nada sai do seu navegador: o código é feito aqui e só fica guardado se marcar «Lembrar neste dispositivo».',
      remember: 'Lembrar neste dispositivo',
      codes: {
        ok: 'Pronto: aponte a câmara para testar antes de imprimir.',
        'ssid-missing': 'Escreva o nome da rede.',
        'ssid-long': 'O nome da rede tem no máximo 32 bytes (letras com acento contam a dobrar).',
        'password-missing': 'Escreva a palavra-passe, ou escolha «Rede aberta».',
        'password-long': 'Uma palavra-passe WPA tem no máximo 63 caracteres.',
        security: 'Escolha o tipo de segurança.',
        'too-long': 'O nome e a palavra-passe juntos são longos demais para um código legível.'
      },
      warnings: {
        'ssid-spaces': 'O nome começa ou acaba com um espaço: confirme que é mesmo assim.',
        'password-ignored': 'Rede aberta: a palavra-passe não entra no código.',
        'password-short': 'Uma palavra-passe WPA tem pelo menos 8 caracteres: confirme-a no router.',
        'password-not-ascii': 'A palavra-passe tem acentos ou símbolos especiais: alguns telemóveis falham com eles.',
        'wep-length': 'Uma chave WEP tem 5 ou 13 caracteres (ou 10 ou 26 em hexadecimal).',
        'wep-old': 'WEP é antigo e inseguro: se o router deixar, mude para WPA2 ou WPA3.'
      },
      security: { WPA: 'WPA2 ou WPA3', WEP: 'WEP (antigo)', nopass: 'Rede aberta' }
    },
    en: {
      heading: 'Wi-Fi', scan: 'Point your phone camera here', network: 'Network', password: 'Password',
      inCode: 'The password is in the code', open: 'Open network, no password', hidden: 'Hidden network',
      footer: 'Feito em thew2collective.com',
      privacy: 'Nothing leaves your browser: the code is made here and is kept only if you tick "Remember on this device".',
      remember: 'Remember on this device',
      codes: {
        ok: 'Ready: point a phone camera at it before you print.',
        'ssid-missing': 'Type the network name.',
        'ssid-long': 'A network name is at most 32 bytes (accented letters count double).',
        'password-missing': 'Type the password, or choose "Open network".',
        'password-long': 'A WPA password is at most 63 characters.',
        security: 'Choose the security type.',
        'too-long': 'The name and password together are too long for a readable code.'
      },
      warnings: {
        'ssid-spaces': 'The name starts or ends with a space: check that it really does.',
        'password-ignored': 'Open network: the password is not put in the code.',
        'password-short': 'A WPA password has at least 8 characters: check it on the router.',
        'password-not-ascii': 'The password has accents or unusual symbols: some phones fail on them.',
        'wep-length': 'A WEP key has 5 or 13 characters (or 10 or 26 in hex).',
        'wep-old': 'WEP is old and unsafe: switch the router to WPA2 or WPA3 if you can.'
      },
      security: { WPA: 'WPA2 or WPA3', WEP: 'WEP (old)', nopass: 'Open network' }
    }
  };

  /* card({ssid, password, security, hidden, property, rule, showPassword}, {langs: ['pt','en'], eci}) ->
   * {ok, code, message, warnings[], payload, qr, svg, texts: {property, rule, lines: [{lang, heading, scan, network, password, ...}]}, footer} */
  function card(f, o) {
    f = f || {}; o = o || {};
    var langs = (o.langs || ['pt', 'en']).filter(function (l) { return L[l]; });
    if (!langs.length) langs = ['pt'];
    var main = L[langs[0]], w = wifi(f);
    var res = { ok: false, code: w.code, warnings: w.warnings, payload: w.payload, langs: langs };
    if (!w.ok) { res.message = main.codes[w.code]; return res; }
    var qr = encode(w.payload, { eci: !!o.eci });
    if (!qr.ok) { res.code = 'too-long'; res.message = main.codes['too-long']; return res; }
    var show = f.showPassword !== false && w.security !== 'nopass';
    res.ok = true; res.code = 'ok'; res.message = main.codes.ok; res.qr = qr;
    res.svg = toSVG(qr, { title: langs.map(function (l) { return L[l].scan; }).join(' / ') });
    res.warningText = w.warnings.map(function (k) { return main.warnings[k]; });
    res.texts = {
      property: String(f.property || '').trim(), rule: String(f.rule || '').trim(), ssid: String(f.ssid),
      password: show ? String(f.password) : '', showPassword: show, footer: main.footer,
      lines: langs.map(function (l) {
        var t = L[l];
        return {
          lang: l, heading: t.heading, scan: t.scan, network: t.network,
          password: w.security === 'nopass' ? t.open : show ? t.password : t.inCode,
          hidden: f.hidden ? t.hidden : ''
        };
      })
    };
    return res;
  }

  return {
    encode: encode, toSVG: toSVG, toPNG: toPNG, drawCanvas: drawCanvas, capacity: capacity, utf8: utf8,
    wifi: wifi, escapeWifi: escapeWifi, parseWifi: parseWifi, card: card, labels: L,
    _internal: { rsRemainder: rsRemainder, formatBits: formatBits, versionBits: versionBits, penalty: penalty, dataCodewords: dataCodewords }
  };
}));
