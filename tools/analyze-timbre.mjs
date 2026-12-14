// 音色特征对比（诊断用）：活跃 RMS / 峰值 / 过零率 / 谱质心 / 85%滚降 / 低中高频带能量比。
// 用法: node analyze-timbre.mjs <id...>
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
  let sum = 0, n = 0, peak = 0, zc = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    if (a > peak) peak = a;
    if (a > 0.01) { sum += x[i] * x[i]; n++; }
    if (i > 0 && (x[i] >= 0) !== (x[i - 1] >= 0)) zc++;
  }
  const rms = Math.sqrt(sum / Math.max(1, n));
  const zcr = zc / x.length;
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
  let tot = 0, cent = 0, low = 0, mid = 0, high = 0;
  for (let k = 0; k < N / 2; k++) {
    const f = k * rate / N, m = mag[k];
    tot += m; cent += f * m;
    if (f < 500) low += m; else if (f < 2000) mid += m; else high += m;
  }
  let acc = 0, rolloff = 0;
  for (let k = 0; k < N / 2; k++) { acc += mag[k]; if (acc >= 0.85 * tot) { rolloff = k * rate / N; break; } }
  return {
    dur: (x.length / rate).toFixed(2),
    rms: rms.toFixed(4),
    peak: peak.toFixed(3),
    zcr: zcr.toFixed(4),
    centroid: Math.round(cent / tot),
    rolloff85: Math.round(rolloff),
    low: (low / tot).toFixed(2),
    mid: (mid / tot).toFixed(2),
    high: (high / tot).toFixed(2),
  };
}

for (const id of process.argv.slice(2)) {
  const { x, rate } = parse(fs.readFileSync(path.join(dir, id + '.wav')));
  console.log(id.padEnd(13), JSON.stringify(features(x, rate)));
}