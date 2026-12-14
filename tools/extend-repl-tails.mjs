// 替换词尾音延长：对发声末尾的衰减段做保音调时间拉伸（SoundTouch），让气声尾巴拖得更长。
// 只处理 23 条替换词，输出到 assets/preview/repl-longtail/，不改动正式词库。
// 环境变量：TAIL_T_MS（拉伸的尾部时长，默认 450）、TAIL_STRETCH（拉伸倍数，默认 1.4）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SoundTouch, SimpleFilter } from 'soundtouchjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORDS = path.resolve(__dirname, '../assets/words');
const OUT = path.resolve(__dirname, '../assets/preview/repl-longtail');
const T_MS = Number(process.env.TAIL_T_MS || 450);
const STRETCH = Number(process.env.TAIL_STRETCH || 1.4);
const XFADE_MS = 40;

const REPL = ['plant_003','plant_005','plant_040','sky_036','sky_037','sky_038','sound_026','texture_034','motion_007','motion_006','earth_018','earth_035','earth_028','motion_018','motion_015','motion_033','motion_035','sound_029','sky_010','texture_021','plant_010','object_014','plant_033'];

function parse(buf) {
  let off = 12, dO = 0, dL = 0, rate = 24000, ch = 1;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const s = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') { ch = buf.readUInt16LE(off + 10); rate = buf.readUInt32LE(off + 12); }
    if (id === 'data') { dO = off + 8; dL = Math.min(s, buf.length - dO); break; }
    off += 8 + s + (s & 1);
  }
  return { dO, dL, rate, ch };
}
function toFloat(buf, dO, dL, ch) {
  const frames = Math.floor(dL / (ch * 2));
  const f = new Float32Array(frames);
  for (let i = 0; i < frames; i++) f[i] = buf.readInt16LE(dO + i * ch * 2) / 32768;
  return f;
}
function voicedEnd(f, thr = 0.006) {
  let e = f.length - 1;
  while (e > 0 && Math.abs(f[e]) < thr) e--;
  return e;
}
function stretch(samples, rate, factor) {
  const st = new SoundTouch();
  st.stretch.setParameters(rate, 0, 0, 0);
  st.tempo = 1 / factor;
  // 补静音到超过 SimpleFilter 的 16384 帧输入阈值，保证短尾音段能被处理
  const pad = Math.max(0, 16384 + 4096 - samples.length);
  const padded = new Float32Array(samples.length + pad);
  padded.set(samples);
  const source = {
    extract(target, numFrames, position) {
      let i = 0;
      for (; i < numFrames && position + i < padded.length; i++) {
        target[i * 2] = padded[position + i];
        target[i * 2 + 1] = padded[position + i];
      }
      return i;
    },
  };
  const filter = new SimpleFilter(source, st);
  const chunks = [];
  const chunk = new Float32Array(8192 * 2);
  for (;;) {
    const got = filter.extract(chunk, 8192);
    if (got === 0) break;
    chunks.push(Float32Array.from(chunk.subarray(0, got * 2)));
  }
  const total = chunks.reduce((s, c) => s + c.length / 2, 0);
  const out = new Float32Array(total);
  let o = 0;
  for (const c of chunks) { for (let i = 0; i < c.length / 2; i++) out[o++] = c[i * 2]; }
  return out;
}
function buildWav(f, rate) {
  const pcm = Buffer.alloc(f.length * 2);
  for (let i = 0; i < f.length; i++) pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(f[i] * 32767))), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

fs.mkdirSync(OUT, { recursive: true });
const report = [];
for (const id of REPL) {
  const buf = fs.readFileSync(path.join(WORDS, id + '.wav'));
  const { dO, dL, rate, ch } = parse(buf);
  const f = toFloat(buf, dO, dL, ch);
  const ve = voicedEnd(f);
  const T = Math.min(Math.round(rate * T_MS / 1000), Math.round(ve * 0.5));
  const tailStart = ve - T;
  const head = f.subarray(0, tailStart);
  const tail = f.subarray(tailStart, ve + 1);
  const trailing = f.subarray(ve + 1);
  const stretched = stretch(tail, rate, STRETCH);
  const sve = voicedEnd(stretched);
  const newTail = stretched.subarray(0, sve + 1);
  // 头尾衔接处做等功率交叉淡化，避免拉伸延迟造成的小断点
  const X = Math.min(Math.round(rate * XFADE_MS / 1000), head.length, newTail.length);
  const merged = new Float32Array(head.length + newTail.length - X);
  merged.set(head);
  for (let i = 0; i < X; i++) {
    const g = i / X;
    const a = Math.cos(g * Math.PI / 2), b = Math.sin(g * Math.PI / 2);
    merged[head.length - X + i] = head[head.length - X + i] * a + newTail[i] * b;
  }
  merged.set(newTail.subarray(X), head.length);
  const result = new Float32Array(merged.length + trailing.length);
  result.set(merged);
  result.set(trailing, merged.length);
  fs.writeFileSync(path.join(OUT, id + '.wav'), buildWav(result, rate));
  report.push({ id, before: (f.length / rate).toFixed(2), after: (result.length / rate).toFixed(2), tailBefore: (T / rate).toFixed(2), tailAfter: (newTail.length / rate).toFixed(2) });
}
console.log('id | 原总s | 新总s | 尾段原s | 尾段新s');
for (const r of report) console.log(Object.values(r).join(' | '));
console.log(`\n完成 ${report.length} 条 → ${OUT}（T=${T_MS}ms, 拉伸 ${STRETCH}x）`);