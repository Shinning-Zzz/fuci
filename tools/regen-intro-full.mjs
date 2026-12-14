// 完整引导语重生成 · 试听候选（不动正式版 intro.wav）。
// 同文本整句单次合成 N 个候选，沿用词库尾处理；按前/后半段音色均匀度排序，供试听选定。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from "./env.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../assets/preview/guides');
const wordsDir = path.resolve(__dirname, '../assets/words');
loadEnv();
const API_URL = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';
const TASK_URL = 'https://dashscope.aliyuncs.com/api/v1/tasks/';
const MODEL = process.env.TTS_MODEL || 'qwen3-tts-flash';
const VOICE = 'Seren';
const INSTRUCT = '语速极慢，音调微沉轻柔，带有明显的耳边气声和微弱呼吸感，声音贴近耳畔，语气极致放松、平稳无波澜，如同在耳边轻声催眠。';
const SPEED = 0.8, VOLUME = 40, RATE = 24000, FADE_MS = 320, SILENCE_MS = 260;
const TEXT = '每个词，都会自己浮现成画面。无须追问，不必挽留。飘远了，就由它飘着——下一个词，会轻轻接住你。';
const N = Number(process.argv[2] || 6);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function synthesize(text) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.DASHSCOPE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      input: { text, voice: VOICE, language_type: 'Chinese', instruct: INSTRUCT },
      parameters: { format: 'wav', sample_rate: RATE, speed: SPEED, volume: VOLUME },
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const audio = data?.output?.audio;
  if (audio) {
    if (typeof audio === 'string') return Buffer.from(audio.startsWith('data:') ? audio.split(',')[1] : audio, 'base64');
    if (audio.url) return Buffer.from(await (await fetch(audio.url)).arrayBuffer());
    if (audio.data) return Buffer.from(audio.data.startsWith('data:') ? audio.data.split(',')[1] : audio.data, 'base64');
  }
  if (data?.output?.task_id) {
    for (let i = 0; i < 60; i++) {
      await sleep(1000);
      const t = await fetch(TASK_URL + data.output.task_id, { headers: { Authorization: `Bearer ${process.env.DASHSCOPE_API_KEY}` } }).then((r) => r.json());
      const st = t?.output?.task_status;
      if (st === 'SUCCEEDED') {
        const url = t?.output?.results?.[0]?.url || t?.output?.audio_url;
        if (url) return Buffer.from(await (await fetch(url)).arrayBuffer());
        throw new Error('任务完成但无音频');
      }
      if (st === 'FAILED') throw new Error('任务失败');
    }
    throw new Error('任务超时');
  }
  throw new Error(`未知响应: ${JSON.stringify(data).slice(0, 200)}`);
}

function extractPcm(buf) {
  let off = 12, dO = -1, dL = 0, ch = 1, rate = RATE;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const s = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') { ch = buf.readUInt16LE(off + 10); rate = buf.readUInt32LE(off + 12); }
    if (id === 'data') { dO = off + 8; dL = Math.min(s, buf.length - dO); break; }
    off += 8 + s + (s & 1);
  }
  if (dO < 0) throw new Error('无 data chunk');
  return { pcm: buf.subarray(dO, dO + dL), ch, rate };
}

function buildWav(pcm, ch, rate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(ch, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * ch * 2, 28); h.writeUInt16LE(ch * 2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

function softLanding(pcm, ch, rate) {
  const frames = Math.floor(pcm.length / (ch * 2));
  const at = (f) => pcm.readInt16LE(f * ch * 2) / 32768;
  let end = frames - 1;
  while (end > 0 && Math.abs(at(end)) < 0.006) end--;
  const F = Math.min(Math.round(rate * FADE_MS / 1000), end);
  const start = end - F;
  for (let f = start; f <= end; f++) {
    const g = 0.5 * (1 + Math.cos(Math.PI * (f - start) / F));
    for (let c = 0; c < ch; c++) {
      const pos = (f * ch + c) * 2;
      pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm.readInt16LE(pos) * g))), pos);
    }
  }
}

function toSamples(pcm, ch) {
  const n = Math.floor(pcm.length / (ch * 2));
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = pcm.readInt16LE(i * ch * 2) / 32768;
  return x;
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

function winFeatures(x, rate, s, W) {
  const N = 2048;
  let sum = 0, n = 0;
  for (let i = s; i < s + W && i < x.length; i++) { const a = Math.abs(x[i]); if (a > 0.01) { sum += x[i] * x[i]; n++; } }
  const rms = Math.sqrt(sum / Math.max(1, n));
  if (n < W * 0.1) return null;
  const re = new Float64Array(N), im = new Float64Array(N);
  const len = Math.min(W, N);
  for (let i = 0; i < len; i++) re[i] = x[s + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / len));
  fft(re, im);
  let tot = 0, cent = 0, low = 0, mid = 0, high = 0;
  for (let k = 0; k < N / 2; k++) {
    const f = k * rate / N, m = Math.hypot(re[k], im[k]);
    tot += m; cent += f * m;
    if (f < 500) low += m; else if (f < 2000) mid += m; else high += m;
  }
  if (!tot) return null;
  return { rms, centroid: cent / tot, low: low / tot, mid: mid / tot, high: high / tot };
}

// 前/后半段均匀度：活跃窗按时间均分两半，比较 low/mid/centroid。
function uniformity(x, rate) {
  const W = Math.round(rate * 0.8), H = Math.round(rate * 0.2);
  const wins = [];
  for (let s = 0; s + W <= x.length; s += H) {
    const f = winFeatures(x, rate, s, W);
    if (f && f.rms > 0.02) wins.push({ t: s / rate, ...f });
  }
  if (wins.length < 4) return null;
  const half = Math.floor(wins.length / 2);
  const avg = (arr) => {
    const o = { low: 0, mid: 0, high: 0, centroid: 0 };
    for (const w of arr) { o.low += w.low; o.mid += w.mid; o.high += w.high; o.centroid += w.centroid; }
    for (const k in o) o[k] /= arr.length;
    return o;
  };
  const front = avg(wins.slice(0, half)), back = avg(wins.slice(half));
  const drift = Math.abs(front.low - back.low) + Math.abs(front.mid - back.mid) + Math.abs(front.centroid - back.centroid) / 3000;
  return { front, back, drift, dur: x.length / rate };
}

fs.mkdirSync(outDir, { recursive: true });
const results = [];
for (let i = 1; i <= N; i++) {
  const id = `intro_full${i}`;
  let buf = null, lastErr = null;
  for (let a = 1; a <= 3 && !buf; a++) {
    try { buf = await synthesize(TEXT); } catch (e) { lastErr = e; await sleep(1200 * a); }
  }
  if (!buf) { console.error(`✗ ${id}: ${lastErr}`); continue; }
  const { pcm, ch, rate } = extractPcm(buf);
  const silence = Buffer.alloc(Math.round(rate * SILENCE_MS / 1000) * ch * 2);
  const full = Buffer.concat([Buffer.from(pcm), silence]);
  softLanding(full, ch, rate);
  fs.writeFileSync(path.join(outDir, id + '.wav'), buildWav(full, ch, rate));
  const u = uniformity(toSamples(full, ch), rate);
  const durSec = Math.round((full.length / (ch * 2)) / rate * 100) / 100;
  results.push({ id, durSec, drift: u ? +u.drift.toFixed(3) : null, front: u ? { low: +u.front.low.toFixed(2), mid: +u.front.mid.toFixed(2), cent: Math.round(u.front.centroid) } : null, back: u ? { low: +u.back.low.toFixed(2), mid: +u.back.mid.toFixed(2), cent: Math.round(u.back.centroid) } : null });
  console.log(`✓ ${id} (${durSec}s) drift=${u ? u.drift.toFixed(3) : '?'} front=${JSON.stringify(results[results.length - 1].front)} back=${JSON.stringify(results[results.length - 1].back)}`);
}
results.sort((a, b) => (a.drift ?? 9) - (b.drift ?? 9));
fs.writeFileSync(path.join(__dirname, 'intro-full-ranking.json'), JSON.stringify(results, null, 2), 'utf8');
console.log('\n按均匀度排序（drift 越小越统一）:');
for (const r of results) console.log(`${r.id}  drift=${r.drift}  ${r.durSec}s  back.low=${r.back ? r.back.low : '?'} back.mid=${r.back ? r.back.mid : '?'}`);