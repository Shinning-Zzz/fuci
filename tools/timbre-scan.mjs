// 音色扫描与修复：以 intro 前半段（「飘远了」之前）为基准 A，突变后为 B。
// 用法:
//   node timbre-scan.mjs windows            滑窗打印 intro 特征时间线（定位突变点）
//   node timbre-scan.mjs scan <tSec>        以 t 为界取 A/B，全库分类打印 B 倾向排序
//   node timbre-scan.mjs refs <tSec>        仅打印 A/B 参考特征
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/words');

function parse(buf) {
  let off = 12, dO = 0, dL = 0, rate = 24000, ch = 1;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4), s = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') { ch = buf.readUInt16LE(off + 10); rate = buf.readUInt32LE(off + 12); }
    if (id === 'data') { dO = off + 8; dL = Math.min(s, buf.length - dO); break; }
    off += 8 + s + (s & 1);
  }
  const n = Math.floor(dL / (ch * 2));
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = buf.readInt16LE(dO + i * ch * 2) / 32768;
  return { x, rate };
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let curR = 1, curI = 0;
      for (let k = 0; k < len / 2; k++) {
        const uR = re[i + k], uI = im[i + k];
        const vR = re[i + k + len / 2] * curR - im[i + k + len / 2] * curI;
        const vI = re[i + k + len / 2] * curI + im[i + k + len / 2] * curR;
        re[i + k] = uR + vR; im[i + k] = uI + vI;
        re[i + k + len / 2] = uR - vR; im[i + k + len / 2] = uI - vI;
        const nr = curR * wr - curI * wi; curI = curR * wi + curI * wr; curR = nr;
      }
    }
  }
}

function features(x, rate) {
  let sum = 0, n = 0, zc = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    if (a > 0.01) { sum += x[i] * x[i]; n++; }
    if (i > 0 && (x[i] >= 0) !== (x[i - 1] >= 0)) zc++;
  }
  const rms = Math.sqrt(sum / Math.max(1, n));
  const zcr = zc / Math.max(1, x.length);
  const N = 2048, hop = 1024;
  const mag = new Float64Array(N / 2);
  let frames = 0;
  for (let s = 0; s + N <= x.length; s += hop) {
    let e = 0;
    for (let i = 0; i < N; i++) e += x[s + i] * x[s + i];
    if (e / N < 0.0004) continue;
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[s + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
    fft(re, im);
    for (let k = 0; k < N / 2; k++) mag[k] += Math.hypot(re[k], im[k]);
    frames++;
  }
  if (!frames) return null;
  let tot = 0, cent = 0, low = 0, mid = 0, high = 0;
  for (let k = 0; k < N / 2; k++) {
    const f = k * rate / N, m = mag[k];
    tot += m; cent += f * m;
    if (f < 500) low += m; else if (f < 2000) mid += m; else high += m;
  }
  let acc = 0, rolloff = 0;
  for (let k = 0; k < N / 2; k++) { acc += mag[k]; if (acc >= 0.85 * tot) { rolloff = k * rate / N; break; } }
  return { rms, zcr, centroid: cent / tot, rolloff, low: low / tot, mid: mid / tot, high: high / tot };
}

const KEYS = ['centroid', 'rolloff', 'low', 'mid', 'high', 'zcr'];
const vec = (f) => KEYS.map((k) => f[k]);

const mode = process.argv[2];
const intro = parse(fs.readFileSync(path.join(dir, 'intro.wav')));

if (mode === 'windows') {
  const W = Math.round(intro.rate * 1.0), H = Math.round(intro.rate * 0.25);
  for (let s = 0; s + W <= intro.x.length; s += H) {
    const f = features(intro.x.subarray(s, s + W), intro.rate);
    if (!f) { console.log((s / intro.rate).toFixed(2), '(silence)'); continue; }
    console.log((s / intro.rate).toFixed(2),
      'cent=' + Math.round(f.centroid), 'roll=' + Math.round(f.rolloff),
      'low=' + f.low.toFixed(2), 'mid=' + f.mid.toFixed(2), 'high=' + f.high.toFixed(2),
      'zcr=' + f.zcr.toFixed(4), 'rms=' + f.rms.toFixed(4));
  }
  process.exit(0);
}

const t = Number(process.argv[3]);
const cut = Math.round(t * intro.rate);
const A = features(intro.x.subarray(0, cut), intro.rate);
const B = features(intro.x.subarray(cut), intro.rate);
if (mode === 'refs') {
  console.log('A', JSON.stringify(A));
  console.log('B', JSON.stringify(B));
  process.exit(0);
}

const files = fs.readdirSync(dir).filter((f) => f.endsWith('.wav') && f !== 'intro.wav' && f !== 'valve.wav');
const rows = [];
for (const f of files) {
  const { x, rate } = parse(fs.readFileSync(path.join(dir, f)));
  const ft = features(x, rate);
  if (!ft) continue;
  rows.push({ id: f.replace('.wav', ''), f: ft });
}
// z-score per feature across pack, then distance to A / B
const mean = {}, sd = {};
for (const k of KEYS) {
  const vs = rows.map((r) => r.f[k]);
  mean[k] = vs.reduce((a, b) => a + b, 0) / vs.length;
  sd[k] = Math.sqrt(vs.reduce((a, b) => a + (b - mean[k]) ** 2, 0) / vs.length) || 1;
}
const z = (f) => KEYS.map((k) => (f[k] - mean[k]) / sd[k]);
const za = z(A), zb = z(B);
const dist = (u, v) => Math.sqrt(u.reduce((a, b, i) => a + (b - v[i]) ** 2, 0));

if (mode === 'proj') {
  const d = zb.map((v, i) => v - za[i]);
  const len = Math.sqrt(d.reduce((a, b) => a + b * b, 0));
  const u = d.map((v) => v / len);
  console.log('B-A z-delta per key:', KEYS.map((k, i) => `${k}=${d[i].toFixed(2)}`).join(' '), '| len=' + len.toFixed(2));
  const pr = rows.map((r) => {
    const zv = z(r.f);
    const p = zv.reduce((a, v, i) => a + (v - za[i]) * u[i], 0);
    return { id: r.id, p, cent: Math.round(r.f.centroid), high: r.f.high.toFixed(2) };
  }).sort((a, b) => b.p - a.p);
  for (const r of pr) console.log(r.p.toFixed(2).padStart(6), r.id.padEnd(14), 'cent=' + r.cent, 'high=' + r.high);
  process.exit(0);
}
for (const r of rows) {
  const zv = z(r.f);
  r.da = dist(zv, za); r.db = dist(zv, zb);
}
rows.sort((a, b) => (a.db - a.da) - (b.db - b.da));
console.log('A centroid/rolloff:', Math.round(A.centroid), Math.round(A.rolloff), '| B:', Math.round(B.centroid), Math.round(B.rolloff));
for (const r of rows) {
  console.log((r.db < r.da ? 'B?' : '  '), r.id.padEnd(14),
    'dA=' + r.da.toFixed(2), 'dB=' + r.db.toFixed(2), 'm=' + (r.da - r.db).toFixed(2),
    'cent=' + Math.round(r.f.centroid), 'roll=' + Math.round(r.f.rolloff),
    'high=' + r.f.high.toFixed(2), 'zcr=' + r.f.zcr.toFixed(4));
}
console.log('B-like count:', rows.filter((r) => r.db < r.da).length, '/', rows.length);