// 词尾轮廓分析：找出尾音上扬 / 拖腔 / 词后多余气声尾巴的条目
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(__dirname, '../assets/words');

function parse(buf) {
  let off = 12, dO = 0, dL = 0, rate = 24000, ch = 1;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const s = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') { ch = buf.readUInt16LE(off + 10); rate = buf.readUInt32LE(off + 12); }
    if (id === 'data') { dO = off + 8; dL = Math.min(s, buf.length - dO); break; }
    off += 8 + s + (s & 1);
  }
  const x = new Float32Array(Math.floor(dL / (ch * 2)));
  for (let i = 0; i < x.length; i++) x[i] = buf.readInt16LE(dO + i * ch * 2) / 32768;
  return { x, rate };
}

function segments(x, rate) {
  const segs = [];
  let start = -1, gap = 0;
  const gapMax = Math.round(rate * 0.06);
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]) > 0.01) {
      if (start < 0) start = i;
      gap = 0;
    } else if (start >= 0) {
      if (++gap > gapMax) { segs.push([start, i - gap]); start = -1; }
    }
  }
  if (start >= 0) segs.push([start, x.length - 1]);
  return segs.filter(([a, b]) => b - a > rate * 0.04);
}

function f0(x, rate, a, b) {
  const n = b - a;
  if (n < rate * 0.03) return 0;
  let energy = 0;
  for (let i = a; i < b; i++) energy += x[i] * x[i];
  if (energy / n < 0.0004) return 0;
  const minLag = Math.floor(rate / 400), maxLag = Math.min(Math.floor(rate / 70), n - 1);
  let best = 0, bestLag = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0, e1 = 0, e2 = 0;
    for (let i = a; i + lag < b; i++) { sum += x[i] * x[i + lag]; e1 += x[i] * x[i]; e2 += x[i + lag] * x[i + lag]; }
    const r = sum / Math.sqrt(e1 * e2 + 1e-9);
    if (r > best) { best = r; bestLag = lag; }
  }
  return best > 0.5 ? rate / bestLag : 0;
}

const idx = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
const rows = [];
for (const w of idx) {
  const { x, rate } = parse(fs.readFileSync(path.join(dir, w.id + '.wav')));
  const segs = segments(x, rate);
  if (!segs.length) continue;
  const main = segs.reduce((p, c) => (c[1] - c[0] > p[1] - p[0] ? c : p));
  const mainMs = (main[1] - main[0]) / rate * 1000;
  const after = segs.filter(s => s[0] > main[1]);
  const sighMs = after.reduce((t, s) => t + (s[1] - s[0]) / rate * 1000, 0);
  // 尾段 350ms 的 F0 走势（每 50ms 窗）
  const tailA = Math.max(main[0], main[1] - Math.round(rate * 0.35));
  const f0s = [];
  for (let a = tailA; a + rate * 0.05 < main[1]; a += Math.round(rate * 0.05)) {
    const f = f0(x, rate, a, Math.min(a + Math.round(rate * 0.05), main[1]));
    if (f) f0s.push(f);
  }
  let rise = 0;
  if (f0s.length >= 3) {
    const head = f0s.slice(0, 2).reduce((a, b) => a + b, 0) / 2;
    const tail = f0s.slice(-2).reduce((a, b) => a + b, 0) / 2;
    rise = 12 * Math.log2(tail / head);
  }
  // 尾段能量是否不降反升
  const midA = main[0] + Math.round((main[1] - main[0]) * 0.4);
  const rms = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
  const tailRms = rms(Math.max(main[0], main[1] - Math.round(rate * 0.15)), main[1]);
  const midRms = rms(midA, midA + Math.round(rate * 0.15));
  rows.push({ id: w.id, text: w.text, chars: w.chars, mainMs: Math.round(mainMs), sighMs: Math.round(sighMs), rise: +rise.toFixed(1), tailOverMid: +(tailRms / (midRms + 1e-9)).toFixed(2), f0s: f0s.map(f => Math.round(f)) });
}

const rising = rows.filter(r => r.rise >= 3).sort((a, b) => b.rise - a.rise);
const sighs = rows.filter(r => r.sighMs >= 150).sort((a, b) => b.sighMs - a.sighMs);
const longTail = rows.filter(r => r.mainMs > r.chars * 450 + 350).sort((a, b) => b.mainMs - a.mainMs);
const plateau = rows.filter(r => r.tailOverMid >= 0.9).sort((a, b) => b.tailOverMid - a.tailOverMid);

console.log('total', rows.length);
console.log('rising(>=+3st):', rising.length, rising.slice(0, 15).map(r => `${r.id} ${r.text} +${r.rise}st f0=${r.f0s.join(',')}`));
console.log('trailing sigh(>=150ms):', sighs.length, sighs.slice(0, 15).map(r => `${r.id} ${r.text} ${r.sighMs}ms`));
console.log('overlong main:', longTail.length, longTail.slice(0, 10).map(r => `${r.id} ${r.text} ${r.mainMs}ms/${r.chars}字`));
console.log('tail energy plateau:', plateau.length, plateau.slice(0, 10).map(r => `${r.id} ${r.text} x${r.tailOverMid}`));
const mainDist = rows.map(r => r.mainMs).sort((a, b) => a - b);
console.log('mainMs p50/p90/max:', mainDist[Math.floor(rows.length * 0.5)], mainDist[Math.floor(rows.length * 0.9)], mainDist[rows.length - 1]);
