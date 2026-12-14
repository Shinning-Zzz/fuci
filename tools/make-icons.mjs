// 生成 PWA 图标：夜绿底 +  jade 呼吸环 + 月 orb。纯 JS PNG 编码，无外部依赖。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '..', 'icons');
fs.mkdirSync(OUT, { recursive: true });

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

function draw(S) {
  const px = Buffer.alloc(S * S * 4);
  const r = S * 0.22;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S, v = (y + 0.5) / S;
      // rounded-rect alpha
      const dx = Math.max(Math.abs(u - 0.5) - (0.5 - r / S), 0);
      const dy = Math.max(Math.abs(v - 0.5) - (0.5 - r / S), 0);
      const corner = Math.sqrt(dx * dx + dy * dy) / (r / S);
      const alpha = 1 - smooth(0.98, 1.0, corner);
      // background vertical gradient deep pine
      let R = mix(10, 5, v), G = mix(20, 10, v), B = mix(18, 9, v);
      // faint aurora glow top-left jade
      const g1 = Math.exp(-(((u - 0.28) ** 2 + (v - 0.24) ** 2) / 0.10));
      R += 20 * g1; G += 60 * g1; B += 45 * g1;
      // breathing ring
      const d = Math.sqrt((u - 0.5) ** 2 + (v - 0.47) ** 2);
      const ring = 1 - smooth(0.0, 0.012, Math.abs(d - 0.30));
      R = mix(R, 127, ring * 0.5); G = mix(G, 203, ring * 0.5); B = mix(B, 168, ring * 0.5);
      // moon orb
      const orb = 1 - smooth(0.185, 0.20, d);
      const og = clamp(1 - d / 0.2, 0, 1);
      R = mix(R, mix(159, 95, og), orb); G = mix(G, mix(220, 179, og), orb); B = mix(B, mix(192, 145, og), orb);
      // small dusk star
      const ds = Math.sqrt((u - 0.74) ** 2 + (v - 0.26) ** 2);
      const star = 1 - smooth(0.0, 0.02, ds);
      R = mix(R, 111, star); G = mix(G, 159, star); B = mix(B, 201, star);
      const i = (y * S + x) * 4;
      px[i] = clamp(R, 0, 255); px[i + 1] = clamp(G, 0, 255); px[i + 2] = clamp(B, 0, 255); px[i + 3] = alpha * 255;
    }
  }
  return encodePNG(S, S, px);
}

for (const S of [192, 512, 180]) {
  fs.writeFileSync(path.join(OUT, `icon-${S}.png`), draw(S));
  console.log('icon-' + S + '.png');
}