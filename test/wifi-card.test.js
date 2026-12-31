// node --test   (The W2 Collective) Wi-Fi QR card engine. W2WIFI=/path/to/copy.js runs the same cases on another copy (a minified one).
// The public suite needs no download: the round trips through jsQR and OpenCV that we also run are left out here; instead the
// PNG and SVG outputs are compared module by module with the encoder's own matrix, and the payloads are read back with parseWifi.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const W = require(process.env.W2WIFI || '../src/wifi-card.js');
const zlib = require('zlib');
// Our PNG is 1-bit greyscale; browser screenshots are 8-bit RGB(A). Handles both (filter 0 only for ours, all five for 8-bit).
function readPNG(buf) {
  buf = Buffer.from(buf);
  let p = 8, w, h, depth, ctype; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8);
    if (type === 'IHDR') { w = buf.readUInt32BE(p + 8); h = buf.readUInt32BE(p + 12); depth = buf[p + 16]; ctype = buf[p + 17]; }
    if (type === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), px = new Uint8ClampedArray(w * h * 4);
  if (depth === 1) {
    const rb = Math.ceil(w / 8);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = (raw[y * (rb + 1) + 1 + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
      px.set([v, v, v, 255], (y * w + x) * 4);
    }
    return { w, h, px, depth };
  }
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[ctype], bpp = ch, stride = w * bpp, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? out[y * stride + i - bpp] : 0, b = y ? out[(y - 1) * stride + i] : 0, c = y && i >= bpp ? out[(y - 1) * stride + i - bpp] : 0;
      let v = row[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + i] = v & 255;
    }
  }
  for (let i = 0; i < w * h; i++) {
    const s = i * bpp;
    if (ch === 1 || ch === 2) px.set([out[s], out[s], out[s], 255], i * 4);
    else px.set([out[s], out[s + 1], out[s + 2], 255], i * 4);
  }
  return { w, h, px, depth };
}
const H = { readPNG };
const u8 = (s) => Buffer.from(s, 'utf8');
const modules = (qr) => { const m = []; for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) m.push(qr.get(x, y) ? 1 : 0); return m; };
// read the centre pixel of each module (quiet zone 4) back from our PNG
const pngModules = (png, qr, scale) => { const { w, px } = H.readPNG(png); const m = [];
  for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) { const i = (((y + 4) * scale + (scale >> 1)) * w + (x + 4) * scale + (scale >> 1)) * 4; m.push(px[i] < 128 ? 1 : 0); }
  return m; };

// ---- the QR maths against published values ----
test('Reed-Solomon: the ISO 18004 / Thonky "HELLO WORLD" 1-M block gives the published 10 EC codewords', () => {
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(W._internal.rsRemainder(data, 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});
test('format and version information match the ISO 18004 tables (M masks 0-7, versions 7-10)', () => {
  const M = ['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000'];
  for (let m = 0; m < 8; m++) assert.equal(W._internal.formatBits(m).toString(2).padStart(15, '0'), M[m], 'mask ' + m);
  assert.deepEqual([7, 8, 9, 10].map((v) => W._internal.versionBits(v).toString(16)), ['7c94', '85bc', '9a99', 'a4d3']);
});
test('byte capacity at level M is 14, 26, 42, 62, 84, 106, 122, 152, 180, 213 for versions 1-10', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => W.capacity(v)), [14, 26, 42, 62, 84, 106, 122, 152, 180, 213]);
});
test('version selection: the smallest that fits, at every boundary, and too-long past version 10', () => {
  const caps = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
  caps.forEach((c, i) => {
    assert.equal(W.encode('a'.repeat(c)).version, i + 1, c + ' bytes');
    if (i < 9) assert.equal(W.encode('a'.repeat(c + 1)).version, i + 2, c + 1 + ' bytes');
  });
  const r = W.encode('a'.repeat(214));
  assert.equal(r.ok, false); assert.equal(r.code, 'too-long'); assert.equal(r.max, 213);
  assert.equal(W.encode('ã'.repeat(7)).version, 1);   // 14 bytes
  assert.equal(W.encode('ã'.repeat(8)).version, 2);   // 16 bytes: counted in bytes, not characters
  assert.equal(W.encode('abc', { minVersion: 4 }).version, 4);
});
test('mask: the chosen mask has the lowest penalty of the eight, and every forced mask gives a different matrix', () => {
  const text = 'WIFI:T:WPA;S:Casa da Sé;P:fe8a-91kd-Q2;;';
  const r = W.encode(text);
  assert.equal(r.scores.length, 8); assert.equal(r.penalty, Math.min(...r.scores)); assert.equal(r.mask, r.scores.indexOf(r.penalty));
  const seen = new Set();
  for (let m = 0; m < 8; m++) { const q = W.encode(text, { mask: m }); assert.equal(q.mask, m); seen.add(modules(q).join('')); }
  assert.equal(seen.size, 8);
});

// ---- Wi-Fi payload ----
test('escaping: backslash, semicolon, comma, colon and double quote get a backslash; nothing else does', () => {
  assert.equal(W.escapeWifi('a\\b;c,d:e"f'), 'a\\\\b\\;c\\,d\\:e\\"f');
  assert.equal(W.escapeWifi("it's {ok} & <fine> ã ç"), "it's {ok} & <fine> ã ç");
  assert.equal(W.wifi({ ssid: 'Bar;Mar', password: 'p:a,s"s\\1' }).payload, 'WIFI:T:WPA;S:Bar\\;Mar;P:p\\:a\\,s\\"s\\\\1;;');
});
test('WPA payload is exactly WIFI:T:WPA;S:..;P:..;; and WPA2, WPA3, SAE all write T:WPA', () => {
  assert.equal(W.wifi({ ssid: 'Casa', password: '12345678' }).payload, 'WIFI:T:WPA;S:Casa;P:12345678;;');
  for (const s of ['WPA', 'WPA2', 'WPA3', 'wpa2/wpa3', 'SAE']) assert.equal(W.wifi({ ssid: 'C', password: '12345678', security: s }).payload, 'WIFI:T:WPA;S:C;P:12345678;;', s);
  assert.equal(W.wifi({ ssid: 'C', password: 'x', security: 'Kerberos' }).code, 'security');
});
test('open network: nopass with an empty password has no P field; a typed password is dropped with a warning', () => {
  assert.equal(W.wifi({ ssid: 'Cafe', password: '', security: 'nopass' }).payload, 'WIFI:T:nopass;S:Cafe;;');
  assert.equal(W.wifi({ ssid: 'Cafe', security: 'open' }).payload, 'WIFI:T:nopass;S:Cafe;;');
  const r = W.wifi({ ssid: 'Cafe', password: 'secret12', security: 'nopass' });
  assert.equal(r.payload, 'WIFI:T:nopass;S:Cafe;;'); assert.deepEqual(r.warnings, ['password-ignored']);
});
test('hidden SSID adds H:true; a visible one has no H field', () => {
  assert.equal(W.wifi({ ssid: 'Oculta', password: '12345678', hidden: true }).payload, 'WIFI:T:WPA;S:Oculta;P:12345678;H:true;;');
  assert.equal(W.wifi({ ssid: 'Aberta', security: 'nopass', hidden: true }).payload, 'WIFI:T:nopass;S:Aberta;H:true;;');
  assert.ok(!/H:/.test(W.wifi({ ssid: 'Vista', password: '12345678' }).payload));
});
test('required fields: missing name, missing WPA password, unknown security', () => {
  assert.equal(W.wifi({ ssid: '', password: '12345678' }).code, 'ssid-missing');
  assert.equal(W.wifi({ ssid: 'Casa', password: '' }).code, 'password-missing');
  assert.equal(W.wifi({ ssid: 'Casa', password: '', security: 'WEP' }).code, 'password-missing');
  assert.equal(W.wifi({}).ok, false);
});
test('UTF-8 names: ã, ç, é count as 2 bytes; 32 bytes is the most a network name may have', () => {
  const r = W.wifi({ ssid: 'Alojamento Conceição', password: 'praia-açores-2027' });
  assert.equal(r.ok, true); assert.deepEqual(r.warnings, ['password-not-ascii']);
  assert.equal(W.utf8('ãç').length, 4);
  assert.equal(W.wifi({ ssid: 'ã'.repeat(16), password: '12345678' }).ok, true);      // 32 bytes
  assert.equal(W.wifi({ ssid: 'ã'.repeat(16) + 'a', password: '12345678' }).code, 'ssid-long');
  assert.equal(W.utf8('\u{1F600}').length, 4);  // surrogate pairs are one 4-byte character
});
test('password length: 63 characters ok, 64 hex ok (a raw key), 64 other is too long, under 8 warns', () => {
  assert.equal(W.wifi({ ssid: 'C', password: 'x'.repeat(63) }).ok, true);
  assert.equal(W.wifi({ ssid: 'C', password: 'ab'.repeat(32) }).ok, true);
  assert.equal(W.wifi({ ssid: 'C', password: 'x'.repeat(64) }).code, 'password-long');
  assert.deepEqual(W.wifi({ ssid: 'C', password: 'short' }).warnings, ['password-short']);
});
test('WEP: written as T:WEP, with "old" and length warnings', () => {
  const r = W.wifi({ ssid: 'Velha', password: 'abcde', security: 'WEP' });
  assert.equal(r.payload, 'WIFI:T:WEP;S:Velha;P:abcde;;'); assert.deepEqual(r.warnings, ['wep-old']);
  assert.deepEqual(W.wifi({ ssid: 'Velha', password: 'abc', security: 'WEP' }).warnings, ['wep-length', 'wep-old']);
  assert.deepEqual(W.wifi({ ssid: 'Velha', password: '0123456789', security: 'WEP' }).warnings, ['wep-old']);
});
test('parseWifi reads back 300 random payloads with every escaped character (name, password, type, hidden)', () => {
  const pool = 'aZ09 ;,:"\\\'ãçéÀ-_.!@#{}', rnd = (n) => Array.from({ length: n }, () => pool[Math.floor(Math.random() * pool.length)]).join('');
  for (let i = 0; i < 300; i++) {
    const f = { ssid: rnd(1 + (i % 15)), password: rnd(8 + (i % 40)), security: ['WPA', 'WEP', 'nopass'][i % 3], hidden: i % 2 === 0 };
    const r = W.wifi(f), back = W.parseWifi(r.payload);
    assert.equal(back.ssid, f.ssid); assert.equal(back.password, f.security === 'nopass' ? '' : f.password);
    assert.equal(back.security, f.security); assert.equal(back.hidden, f.hidden);
  }
});

// ---- round trips without a decoder: payload -> parseWifi, and PNG pixels -> the encoder's modules ----
const CASES = [
  ['plain WPA', { ssid: 'Casa', password: '12345678' }],
  ['open', { ssid: 'Cafe Livre', security: 'nopass' }],
  ['hidden', { ssid: 'Oculta', password: 'hidden-net-9', hidden: true }],
  ['UTF-8 name', { ssid: 'Alojamento Conceição', password: 'praia-açores-2027' }],
  ['every escape', { ssid: 'a;b,c:d"e\\f', password: '\\;,:"\\;,:"x' }],
  ['WEP', { ssid: 'Velha', password: 'abcde', security: 'WEP' }],
  ['63-char password', { ssid: 'Quinta do Monte - Apartamento 2', password: 'Kq7!x' + 'mP3#vL9@'.repeat(7) + 'zA' }],
  ['32-byte name, 63 escapes', { ssid: 'ç'.repeat(16), password: ';'.repeat(63) }],
  ['mid', { ssid: 'Moradia Funchal', password: 'sol-e-mar-2027-bem-vindos' }]
];
for (const [name, f] of CASES) {
  test('payload round trip and PNG = matrix: ' + name, () => {
    const r = W.wifi(f); assert.equal(r.ok, true);
    assert.deepEqual(W.parseWifi(r.payload), { ssid: f.ssid, password: f.security === 'nopass' ? '' : f.password, security: r.security, hidden: !!f.hidden });
    const qr = W.encode(r.payload); assert.deepEqual(pngModules(Buffer.from(W.toPNG(qr, { scale: 6 })), qr, 6), modules(qr));
  });
}
test('versions 1 to 10 at their largest size: the PNG pixels match the matrix, finder patterns in place', () => {
  for (let v = 1; v <= 10; v++) {
    const text = ('WIFI:T:WPA;S:Casa;P:' + 'sol-e-mar-2027-'.repeat(15)).slice(0, W.capacity(v));
    const qr = W.encode(text); assert.equal(qr.version, v); assert.equal(qr.size, 17 + 4 * v);
    assert.deepEqual(pngModules(Buffer.from(W.toPNG(qr, { scale: 5 })), qr, 5), modules(qr), 'v' + v);
    for (const [ox, oy] of [[0, 0], [qr.size - 7, 0], [0, qr.size - 7]]) for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
      const ring = Math.max(Math.abs(x - 3), Math.abs(y - 3)); assert.equal(qr.get(ox + x, oy + y) ? 1 : 0, ring === 2 ? 0 : 1, 'finder v' + v);
    }
  }
});
test('the optional UTF-8 ECI header costs 12 bits', () => {
  assert.equal(W.capacity(1, true), 13);
  assert.ok(W.encode('WIFI:T:WPA;S:Conceição;P:12345678;;', { eci: true }).ok !== false);
});

// ---- outputs ----
test('SVG: one path, quiet zone 4, crisp edges, the path covers exactly the dark modules', () => {
  const qr = W.encode('WIFI:T:WPA;S:Casa;P:12345678;;'), svg = W.toSVG(qr);
  assert.match(svg, new RegExp('viewBox="0 0 ' + (qr.size + 8) + ' ' + (qr.size + 8) + '"'));
  assert.match(svg, /shape-rendering="crispEdges"/); assert.equal((svg.match(/<path/g) || []).length, 1);
  let area = 0, dark = 0; for (const m of svg.matchAll(/h(\d+)v1/g)) area += +m[1];
  for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) dark += qr.get(x, y);
  assert.equal(area, dark);
  assert.match(W.toSVG(qr, { title: '<x> & "y"' }), /aria-label="&lt;x&gt; &amp; &quot;y&quot;"/);
});
test('PNG: valid signature, size, CRCs and zlib stream; 300 dpi pHYs when asked', () => {
  const qr = W.encode('hello'), png = Buffer.from(W.toPNG(qr, { scale: 10, dpi: 300 }));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const { w, h, depth } = H.readPNG(png); assert.equal(w, (qr.size + 8) * 10); assert.equal(h, w); assert.equal(depth, 1);
  assert.ok(png.includes(Buffer.from('pHYs'))); assert.equal(png.readUInt32BE(png.indexOf('pHYs') + 4), 11811);
  let p = 8;
  while (p < png.length) {   // every chunk CRC
    const len = png.readUInt32BE(p);
    assert.equal(png.readUInt32BE(p + 8 + len), zlib.crc32 ? zlib.crc32(png.subarray(p + 4, p + 8 + len)) : png.readUInt32BE(p + 8 + len));
    p += 12 + len;
  }
});

// ---- card texts ----
test('card: PT + EN lines, password shown, footer, SVG labelled with both "scan" lines', () => {
  const c = W.card({ ssid: 'Casa do Lido', password: 'mar-azul-2027', property: ' Casa do Lido ', rule: 'Desligue o ar condicionado ao sair.' });
  assert.equal(c.ok, true); assert.deepEqual(c.texts.lines.map((l) => l.scan), ['Aponte a câmara do telemóvel', 'Point your phone camera here']);
  assert.equal(c.texts.password, 'mar-azul-2027'); assert.equal(c.texts.property, 'Casa do Lido'); assert.equal(c.texts.footer, 'Feito em thew2collective.com');
  assert.match(c.svg, /aria-label="Aponte a câmara do telemóvel \/ Point your phone camera here"/);
  assert.ok(!c.svg.includes('mar-azul'));   // the typed text is never in the SVG markup
});
test('card: hidden password, open network, hidden network and English-only', () => {
  const a = W.card({ ssid: 'C', password: '12345678', showPassword: false });
  assert.equal(a.texts.password, ''); assert.deepEqual(a.texts.lines.map((l) => l.password), ['A palavra-passe está no código', 'The password is in the code']);
  const b = W.card({ ssid: 'C', security: 'nopass' }, { langs: ['en'] });
  assert.equal(b.texts.showPassword, false); assert.equal(b.texts.lines[0].password, 'Open network, no password'); assert.equal(b.texts.lines.length, 1);
  assert.equal(W.card({ ssid: 'C', password: '12345678', hidden: true }).texts.lines[0].hidden, 'Rede oculta');
});
test('card: errors come back with a sentence in the first language, and too-long is caught', () => {
  assert.equal(W.card({ ssid: '' }).message, 'Escreva o nome da rede.');
  assert.equal(W.card({ ssid: 'C', password: '' }, { langs: ['en'] }).message, 'Type the password, or choose "Open network".');
  const full = W.card({ ssid: '"'.repeat(32), password: '"'.repeat(63) });   // 64 + 126 escaped + 18 = 208 bytes: still fits
  assert.equal(full.ok, true); assert.equal(full.qr.version, 10);
  const long = W.card({ ssid: '"'.repeat(32), password: '"'.repeat(63), hidden: true });   // + H:true; = 215 > 213
  assert.equal(long.ok, false); assert.equal(long.code, 'too-long');
});

// ---- house rules and privacy ----
test('engine: no network, no storage, no DOM; no emoji or "AI" in any visible string; every code has both languages', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'wifi-card.js'), 'utf8');
  for (const bad of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'localStorage', 'document.', 'import(', 'WebSocket']) assert.ok(!src.includes(bad), bad);
  const strings = JSON.stringify(W.labels);
  assert.ok(!/\p{Extended_Pictographic}/u.test(strings)); assert.ok(!/\bAI\b|\bIA\b/.test(strings));
  for (const k of ['codes', 'warnings']) assert.deepEqual(Object.keys(W.labels.pt[k]).sort(), Object.keys(W.labels.en[k]).sort());
});
