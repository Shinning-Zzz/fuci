/* 浮词 · 真实垫音循环素材制作
   源录音 → 选稳定段 → 等功率交叉淡化成环 → 响度归一 → mp3。
   源录音不入库：默认从 tools/ambient-src/ 读取，可用 AMBIENT_SRC_DIR 覆盖。
   用法: node build-ambient-loops.mjs */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ffmpeg = require("ffmpeg-static");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "assets", "ambient");
const TMP = path.join(ROOT, "tools", "clean", "ambient-build");
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(TMP, { recursive: true });

const SR = 44100;
const TARGET_RMS = 0.1;
const LIMIT_T = 0.4, LIMIT_CAP = 0.8;
const SOURCES_DIR = process.env.AMBIENT_SRC_DIR || path.join(ROOT, "tools", "ambient-src");
const SOURCES = [
  { id: "rain", src: path.join(SOURCES_DIR, "42-Rain-10min.mp3"), loopSec: 64, fadeSec: 6 },
  { id: "ocean", src: path.join(SOURCES_DIR, "26-Ocean-10min.mp3"), loopSec: 120, fadeSec: 8 },
];

function run(args) {
  return execFileSync(ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
}

function readWav(file) {
  const b = fs.readFileSync(file);
  let off = 12, data = null;
  while (off + 8 <= b.length) {
    const id = b.toString("ascii", off, off + 4);
    const size = b.readUInt32LE(off + 4);
    if (id === "data") { data = b.subarray(off + 8, off + 8 + size); break; }
    off += 8 + size + (size & 1);
  }
  if (!data) throw new Error("no data chunk: " + file);
  const n = Math.floor(data.length / 4);
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    L[i] = data.readInt16LE(i * 4) / 32768;
    R[i] = data.readInt16LE(i * 4 + 2) / 32768;
  }
  return { L, R, n };
}

function writeWav(file, L, R) {
  const n = L.length;
  const b = Buffer.alloc(44 + n * 4);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 4, 4); b.write("WAVE", 8);
  b.write("fmt ", 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(L[i] * 32768))), 44 + i * 4);
    b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(R[i] * 32768))), 44 + i * 4 + 2);
  }
  fs.writeFileSync(file, b);
}

function stats(L, R) {
  let sum = 0, n = 0, peak = 0;
  for (let i = 0; i < L.length; i++) {
    for (const x of [L[i], R[i]]) {
      const a = Math.abs(x);
      if (a > peak) peak = a;
      if (a > 0.005) { sum += x * x; n++; }
    }
  }
  return { rms: n ? Math.sqrt(sum / n) : 0, peak };
}

// 1s 窗 RMS（单声道混合），用于挑选平稳段
function windowRms(L, R) {
  const out = [];
  for (let s = 0; s + SR <= L.length; s += SR) {
    let sum = 0;
    for (let i = s; i < s + SR; i++) { const x = (L[i] + R[i]) / 2; sum += x * x; }
    out.push(Math.sqrt(sum / SR));
  }
  return out;
}

function pickStart(wr, loopSec) {
  const skip = 20; // 避开头尾淡入淡出
  const med = [...wr].sort((a, b) => a - b)[Math.floor(wr.length / 2)];
  let best = null;
  for (let s = skip; s + loopSec <= wr.length - skip; s += 5) {
    const win = wr.slice(s, s + loopSec);
    const mean = win.reduce((a, b) => a + b, 0) / win.length;
    const sd = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / win.length);
    const score = sd / (mean || 1) + 0.5 * Math.abs(mean - med) / (med || 1);
    if (!best || score < best.score) best = { start: s, score, mean, cv: sd / (mean || 1) };
  }
  return best;
}

// 等功率成环：L[i] = S[i]·sin(θ) + S[M+i]·cos(θ)（i<F），其余 L[i]=S[i]；M=N-F
function makeLoop(S, fadeSec) {
  const N = S.length, F = Math.round(fadeSec * SR), M = N - F;
  const out = new Float32Array(M);
  for (let i = 0; i < M; i++) {
    if (i < F) {
      const th = (i / F) * (Math.PI / 2);
      out[i] = S[i] * Math.sin(th) + S[M + i] * Math.cos(th);
    } else out[i] = S[i];
  }
  return out;
}

// 软限制：T 以上平滑压向 CAP（T 处一阶连续），驯服雨滴类高峰均比素材
function softLimit(x) {
  const a = Math.abs(x);
  if (a <= LIMIT_T) return x;
  const k = LIMIT_CAP - LIMIT_T;
  return Math.sign(x) * (LIMIT_T + k * (1 - Math.exp(-(a - LIMIT_T) / k)));
}

const staged = [];
for (const s of SOURCES) {
  const rawWav = path.join(TMP, s.id + "-full.wav");
  console.log(`[${s.id}] decode ${s.src}`);
  run(["-v", "error", "-i", s.src, "-ar", String(SR), "-ac", "2", "-c:a", "pcm_s16le", "-y", rawWav]);
  const { L, R, n } = readWav(rawWav);
  console.log(`[${s.id}] ${(n / SR).toFixed(1)}s total`);

  const wr = windowRms(L, R);
  const pick = pickStart(wr, s.loopSec);
  const a = pick.start * SR, N = s.loopSec * SR;
  console.log(`[${s.id}] window @${pick.start}s cv=${pick.cv.toFixed(3)} mean=${pick.mean.toFixed(4)}`);

  const loopL = makeLoop(L.subarray(a, a + N), s.fadeSec);
  const loopR = makeLoop(R.subarray(a, a + N), s.fadeSec);
  const st = stats(loopL, loopR);
  const pre = TARGET_RMS / (st.rms || 1);
  for (let i = 0; i < loopL.length; i++) {
    loopL[i] = softLimit(loopL[i] * pre);
    loopR[i] = softLimit(loopR[i] * pre);
  }
  // 声道平衡：衰减较响声道对齐较轻声道的 RMS，避免声像偏侧
  const chRms = (d) => {
    let sum = 0, n = 0;
    for (const x of d) if (Math.abs(x) > 0.005) { sum += x * x; n++; }
    return n ? Math.sqrt(sum / n) : 0;
  };
  const rl = chRms(loopL), rr = chRms(loopR);
  if (rl && rr && Math.abs(rl - rr) / Math.max(rl, rr) > 0.05) {
    const g = Math.min(rl, rr) / Math.max(rl, rr);
    const loud = rl > rr ? loopL : loopR;
    for (let i = 0; i < loud.length; i++) loud[i] *= g;
    console.log(`[${s.id}] channel balance: L=${rl.toFixed(4)} R=${rr.toFixed(4)} gain=${g.toFixed(3)}`);
  }
  staged.push({ s, loopL, loopR, st: stats(loopL, loopR) });
}

// 两场景统一到较低者的 RMS，保证同一滑杆位置听感电平一致
const common = Math.min(...staged.map((x) => x.st.rms));
console.log(`common RMS target: ${common.toFixed(4)}`);

const report = [];
for (const { s, loopL, loopR, st } of staged) {
  const trim = common / (st.rms || 1);
  for (let i = 0; i < loopL.length; i++) { loopL[i] *= trim; loopR[i] *= trim; }

  const loopWav = path.join(TMP, s.id + "-loop.wav");
  writeWav(loopWav, loopL, loopR);
  const mp3 = path.join(OUT, s.id + ".mp3");
  run(["-v", "error", "-i", loopWav, "-c:a", "libmp3lame", "-b:a", "128k", "-ar", String(SR), "-ac", "2", "-y", mp3]);

  // 验证：ffmpeg 解码会按 LAME 标签去除编码器延迟/填充
  const checkWav = path.join(TMP, s.id + "-check.wav");
  run(["-v", "error", "-i", mp3, "-ar", String(SR), "-ac", "2", "-c:a", "pcm_s16le", "-y", checkWav]);
  const chk = readWav(checkWav);
  const cs = stats(chk.L, chk.R);
  const seamL = Math.abs(chk.L[chk.n - 1] - chk.L[0]);
  const seamR = Math.abs(chk.R[chk.n - 1] - chk.R[0]);
  let typical = 0;
  for (let i = 1; i < 2000; i++) typical += Math.abs(chk.L[i] - chk.L[i - 1]);
  typical /= 1999;
  const size = fs.statSync(mp3).size;
  report.push({
    id: s.id, loopSec: +(chk.n / SR).toFixed(2), expectedSec: s.loopSec - s.fadeSec,
    rms: +cs.rms.toFixed(4), peak: +cs.peak.toFixed(3),
    seamDelta: +Math.max(seamL, seamR).toFixed(5), typicalDelta: +typical.toFixed(5),
    sizeKB: Math.round(size / 1024),
  });
  console.log(`[${s.id}] done`, JSON.stringify(report[report.length - 1]));
}
console.log("REPORT", JSON.stringify(report, null, 2));