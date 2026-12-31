// A Wi-Fi QR code from Node, as SVG and PNG files. Run from the repository root: node examples/wifi-card.node.js
'use strict';
const fs = require('fs');
const W2Wifi = require('../src/wifi-card.js');

// The WIFI: text that phone cameras understand (special characters are escaped for you)
const wifi = W2Wifi.wifi({ ssid: 'Casa da Praia', password: 'sol-e-mar-2027', security: 'WPA' });
if (!wifi.ok) throw new Error(wifi.code);
console.log(wifi.payload);   // WIFI:T:WPA;S:Casa da Praia;P:sol-e-mar-2027;;

// Encode it as a QR code (byte mode, error correction level M, versions 1 to 10)
const qr = W2Wifi.encode(wifi.payload);
console.log('QR version ' + qr.version + ', ' + qr.size + ' x ' + qr.size + ' modules, mask ' + qr.mask);

fs.writeFileSync('wifi.svg', W2Wifi.toSVG(qr, { title: 'Wi-Fi: Casa da Praia' }));
fs.writeFileSync('wifi.png', Buffer.from(W2Wifi.toPNG(qr, { scale: 10, dpi: 300 })));
console.log('Wrote wifi.svg and wifi.png');

// The texts for a printed card, in Portuguese and English
const card = W2Wifi.card({ ssid: 'Casa da Praia', password: 'sol-e-mar-2027' });
for (const l of card.texts.lines) console.log(l.lang + ': ' + l.scan + ' / ' + l.network + ': ' + card.texts.ssid);
