// 音色统一：以 intro 前半段（「飘远了」之前，0–7.4s）为基准 A。
// 1) 选出明显偏 B（后半段）的词（z 空间 margin = dA-dB >= 0.8），同文本重生成，
//    仅接受比原片更接近 A 的读法（同文本 ⇒ 特征变化即音色变化），保留最优。
// 2) intro 保留前半段原声，在 7.40s 静音缺口处拼接重生成的后半段（同样向 A 收敛）。
// 3) valve 若偏 B 同样处理。
// 全部沿用词库尾处理：补 260ms 静音 + 320ms 软着陆。密钥仅读 环境变量 / tools/.env，不回显。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from "./env.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(__dirname, '../assets/words');
loadEnv();
const API_URL = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';
const TASK_URL = 'https://dashscope.aliyuncs.com/api/v1/tasks/';
const MODEL = process.env.TTS_MODEL || 'qwen3-tts-flash';
const VOICE = 'Seren';
const INSTRUCT = '语速极慢，音调微沉轻柔，带有明显的耳边气声和微弱呼吸感，声音贴近耳畔，语气极致放松、平稳无波澜，如同在耳边轻声催眠。';
const SPEED = 0.8, VOLUME = 40, RATE = 24000;
const FADE_MS = 320, SILENCE_MS = 260;
const KEYS = ['centroid', 'rolloff', 'low', 'mid', 'high', 'zcr'];
const MARGIN = 0.8;
const WORD_TRIES = 3, GUIDE_TRIES = 5;
const HEAD_CUT = 7.40, GAP_MS = 350;
const TAIL_TEXT = '飘远了，就由它飘着——下一个词，会轻轻接住你。';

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

const vec = (f) => KEYS.map((k) => f[k]);
const dist = (u, v) => Math.sqrt(u.reduce((a, b, i) => a + (b - v[i]) ** 2, 0));

// ---- load pack + z-stats (original) ----
const idx = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
const wordFiles = fs.readdirSync(dir).filter((f) => f.endsWith('.wav') && f !== 'intro.wav' && f !== 'valve.wav');
const pack = [];
for (const f of wordFiles) {
  const { pcm, ch, rate } = extractPcm(fs.readFileSync(path.join(dir, f)));
  const ft = features(toSamples(pcm, ch), rate);
  if (ft) pack.push({ id: f.replace('.wav', ''), ft, pcm, ch, rate });
}
const mean = {}, sd = {};
for (const k of KEYS) {
  const vs = pack.map((r) => r.ft[k]);
  mean[k] = vs.reduce((a, b) => a + b, 0) / vs.length;
  sd[k] = Math.sqrt(vs.reduce((a, b) => a + (b - mean[k]) ** 2, 0) / vs.length) || 1;
}
const z = (f) => KEYS.map((k) => (f[k] - mean[k]) / sd[k]);

const introBuf = fs.readFileSync(path.join(dir, 'intro.wav'));
const intro = extractPcm(introBuf);
const introX = toSamples(intro.pcm, intro.ch);
const cutFrame = Math.round(7.4 * intro.rate);
const A = features(introX.subarray(0, cutFrame), intro.rate);
const B = features(introX.subarray(cutFrame), intro.rate);
const za = z(A), zb = z(B);
const dA = (ft) => dist(z(ft), za);
const dB = (ft) => dist(z(ft), zb);

// ---- select B-side words ----
const selected = pack
  .map((r) => ({ ...r, da: dA(r.ft), db: dB(r.ft) }))
  .filter((r) => r.da - r.db >= MARGIN)
  .sort((a, b) => (b.da - b.db) - (a.da - a.db));
console.log(`A cent=${Math.round(A.centroid)} low=${A.low.toFixed(2)} mid=${A.mid.toFixed(2)} | B cent=${Math.round(B.centroid)} low=${B.low.toFixed(2)} mid=${B.mid.toFixed(2)}`);
console.log(`selected ${selected.length} words (margin>=${MARGIN})`);

function treat(pcm, ch, rate) {
  const silence = Buffer.alloc(Math.round(rate * SILENCE_MS / 1000) * ch * 2);
  const full = Buffer.concat([Buffer.from(pcm), silence]);
  softLanding(full, ch, rate);
  return full;
}

async function bestOf(text, origDa, tries) {
  let best = null, bestDa = origDa, lastErr = null;
  for (let i = 0; i < tries; i++) {
    let buf = null;
    for (let a = 1; a <= 3 && !buf; a++) {
      try { buf = await synthesize(text); } catch (e) { lastErr = e; await sleep(1200 * a); }
    }
    if (!buf) continue;
    const { pcm, ch, rate } = extractPcm(buf);
    const ft = features(toSamples(pcm, ch), rate);
    if (!ft) continue;
    const da = dA(ft);
    if (da < bestDa) { bestDa = da; best = { pcm, ch, rate, ft, da }; }
    if (bestDa <= origDa * 0.6) break;
  }
  return { best, bestDa, lastErr };
}

// ---- 1) words ----
let improved = 0, skipped = 0, failed = 0;
const report = [];
for (const r of selected) {
  const w = idx.find((x) => x.id === r.id);
  if (!w) { skipped++; continue; }
  const { best, bestDa, lastErr } = await bestOf(w.text, r.da, WORD_TRIES);
  if (!best) {
    if (lastErr) { console.error(`✗ ${r.id} ${w.text}: ${lastErr.message}`); failed++; }
    else { console.log(`– ${r.id} ${w.text}: 无更优读法，保留 (dA=${r.da.toFixed(2)})`); skipped++; }
    report.push({ id: r.id, text: w.text, status: lastErr ? 'fail' : 'keep', da0: +r.da.toFixed(2) });
    continue;
  }
  const full = treat(best.pcm, best.ch, best.rate);
  fs.writeFileSync(path.join(dir, r.id + '.wav'), buildWav(full, best.ch, best.rate));
  const durSec = Math.round((full.length / (best.ch * 2)) / best.rate * 100) / 100;
  w.durSec = durSec;
  improved++;
  console.log(`✓ ${r.id} ${w.text}: dA ${r.da.toFixed(2)} → ${bestDa.toFixed(2)} (${durSec}s)`);
  report.push({ id: r.id, text: w.text, status: 'improved', da0: +r.da.toFixed(2), da1: +bestDa.toFixed(2), durSec });
}

// ---- 2) intro: keep head, splice regenerated tail ----
const headFrames = Math.round(HEAD_CUT * intro.rate);
const headPcm = Buffer.from(intro.pcm.subarray(0, headFrames * intro.ch * 2));
const origTailDa = dA(B);
const { best: tailBest, bestDa: tailDa, lastErr: tailErr } = await bestOf(TAIL_TEXT, origTailDa, GUIDE_TRIES);
let introStatus = 'keep';
if (tailBest) {
  const gap = Buffer.alloc(Math.round(intro.rate * GAP_MS / 1000) * intro.ch * 2);
  const joined = Buffer.concat([headPcm, gap, Buffer.from(tailBest.pcm)]);
  const full = treat(joined, intro.ch, intro.rate);
  fs.writeFileSync(path.join(dir, 'intro.wav'), buildWav(full, intro.ch, intro.rate));
  const durSec = Math.round((full.length / (intro.ch * 2)) / intro.rate * 100) / 100;
  introStatus = 'spliced';
  console.log(`✓ intro 尾段 dA ${origTailDa.toFixed(2)} → ${tailDa.toFixed(2)}; 总长 ${durSec}s (head ${HEAD_CUT}s + gap ${GAP_MS}ms + tail)`);
} else {
  console.error(`✗ intro 尾段未获更优读法，保留原文件: ${tailErr ? tailErr.message : 'no improvement'}`);
}

// ---- 3) valve ----
let valveStatus = 'keep';
const valvePath = path.join(dir, 'valve.wav');
if (fs.existsSync(valvePath)) {
  const v = extractPcm(fs.readFileSync(valvePath));
  const vft = features(toSamples(v.pcm, v.ch), v.rate);
  const vda = dA(vft), vdb = dB(vft);
  const vw = idx.find((x) => x.id === 'valve');
  const vtext = vw ? vw.text : '如果还很清醒，起来坐一会儿，也很好。';
  if (vda - vdb >= MARGIN) {
    const { best: vb, bestDa: vbest } = await bestOf(vtext, vda, WORD_TRIES);
    if (vb) {
      const full = treat(vb.pcm, vb.ch, vb.rate);
      fs.writeFileSync(valvePath, buildWav(full, vb.ch, vb.rate));
      const durSec = Math.round((full.length / (vb.ch * 2)) / vb.rate * 100) / 100;
      if (vw) vw.durSec = durSec;
      valveStatus = 'improved';
      console.log(`✓ valve dA ${vda.toFixed(2)} → ${vbest.toFixed(2)} (${durSec}s)`);
    } else { console.log(`– valve 偏B但无更优读法，保留 (dA=${vda.toFixed(2)})`); }
  } else { console.log(`– valve 音色接近A (margin=${(vda - vdb).toFixed(2)})，保留`); }
}

idx.sort((a, b) => a.id.localeCompare(b.id));
fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(idx, null, 2), 'utf8');
fs.writeFileSync(path.join(__dirname, 'fix-timbre-report.json'), JSON.stringify({ selected: selected.length, improved, skipped, failed, introStatus, valveStatus, report }, null, 2), 'utf8');
console.log(`\n完成: 词 improved=${improved} skipped=${skipped} failed=${failed} / ${selected.length}; intro=${introStatus}; valve=${valveStatus}`);