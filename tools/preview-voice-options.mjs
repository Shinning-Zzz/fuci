// 音色统一方案小样：原模型已下线，生成候选方案供试听决策。
// A = qwen3-tts-flash + Seren（原音色，无气声指令）
// B = qwen-audio-3.1-tts-flash + anruorou_v3.1（气声知性）+ 催眠指令
// C = qwen-audio-3.1-tts-flash + longwan_v3.1（细腻柔声）+ 催眠指令
// 全部走与正式词库相同的后处理（260ms 静音 + 320ms 软着陆），并离线对齐到原词响度。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from "./env.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORDS_DIR = path.resolve(__dirname, '../assets/words');
const OUT_DIR = path.resolve(__dirname, '../assets/preview/voice');
loadEnv();
const KEY = process.env.DASHSCOPE_API_KEY;
const FLASH_URL = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';
const AUDIO_URL = 'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer';
const INSTRUCT = '语速极慢，音调微沉轻柔，带有明显的耳边气声和微弱呼吸感，声音贴近耳畔，语气极致放松、平稳无波澜，如同在耳边轻声催眠。';
const RATE = 24000, FADE_MS = 320, SILENCE_MS = 260;

const ITEMS = [
  ['earth_001', '河底的鹅卵石'],
  ['water_001', '缓慢流动的溪水'],
  ['sky_001', '黄昏时分的云'],
  ['plant_001', '湿润的苔藓'],
  ['intro', '不用管听到什么，给每个词配个画面就好。走神了，再回来。'],
];
const OPTIONS = [
  ['a', { model: 'qwen3-tts-flash', voice: 'Seren', endpoint: 'flash' }],
  ['b', { model: 'qwen-audio-3.1-tts-flash', voice: 'anruorou_v3.1', endpoint: 'audio' }],
  ['c', { model: 'qwen-audio-3.1-tts-flash', voice: 'longwan_v3.1', endpoint: 'audio' }],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function synthesize(text, opt) {
  const body = opt.endpoint === 'flash'
    ? { model: opt.model, input: { text, voice: opt.voice, language_type: 'Chinese' }, parameters: { format: 'wav', sample_rate: RATE, speed: 0.8, volume: 40 } }
    : { model: opt.model, input: { text, voice: opt.voice, format: 'wav', sample_rate: RATE, instruction: INSTRUCT } };
  const url = opt.endpoint === 'flash' ? FLASH_URL : AUDIO_URL;
  const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const data = await res.json();
  const audio = data?.output?.audio;
  if (typeof audio === 'string' && audio) return Buffer.from(audio.startsWith('data:') ? audio.split(',')[1] : audio, 'base64');
  if (audio?.url) return Buffer.from(await (await fetch(audio.url)).arrayBuffer());
  if (audio?.data) return Buffer.from(audio.data.startsWith('data:') ? audio.data.split(',')[1] : audio.data, 'base64');
  throw new Error('无音频: ' + JSON.stringify(data).slice(0, 160));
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

function measure(pcm, ch) {
  let peak = 0, sum = 0, n = 0;
  const frames = Math.floor(pcm.length / (ch * 2));
  for (let f = 0; f < frames; f++) {
    const x = pcm.readInt16LE(f * ch * 2) / 32768;
    const a = Math.abs(x);
    if (a > peak) peak = a;
    if (a > 0.01) { sum += x * x; n++; }
  }
  return { rms: n ? Math.sqrt(sum / n) : 0, peak };
}

function matchLoudness(pcm, ch, target) {
  const m = measure(pcm, ch);
  if (!m.rms || !target.rms) return;
  let g = Math.min(4, Math.max(0.25, target.rms / m.rms));
  if (m.peak > 0) g = Math.min(g, 0.9 / m.peak);
  const frames = Math.floor(pcm.length / (ch * 2));
  for (let f = 0; f < frames; f++) {
    for (let c = 0; c < ch; c++) {
      const pos = (f * ch + c) * 2;
      pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm.readInt16LE(pos) * g))), pos);
    }
  }
}

fs.mkdirSync(OUT_DIR, { recursive: true });
let ok = 0, fail = 0;
for (const [id, text] of ITEMS) {
  const orig = extractPcm(fs.readFileSync(path.join(WORDS_DIR, id + '.wav')));
  const target = measure(orig.pcm, orig.ch);
  for (const [tag, opt] of OPTIONS) {
    const out = path.join(OUT_DIR, `${id}_${tag}.wav`);
    let buf = null, lastErr = null;
    for (let attempt = 1; attempt <= 3 && !buf; attempt++) {
      try { buf = await synthesize(text, opt); } catch (e) { lastErr = e; await sleep(1500 * attempt); }
    }
    if (!buf) { console.error(`✗ ${id}_${tag}: ${lastErr}`); fail++; continue; }
    const { pcm, ch, rate } = extractPcm(buf);
    const full = Buffer.concat([Buffer.from(pcm), Buffer.alloc(Math.round(rate * SILENCE_MS / 1000) * ch * 2)]);
    softLanding(full, ch, rate);
    matchLoudness(full, ch, target);
    fs.writeFileSync(out, buildWav(full, ch, rate));
    ok++;
    console.log(`✓ ${id}_${tag} ${opt.voice} ${(full.length / (ch * 2) / rate).toFixed(2)}s`);
  }
}
console.log(`完成: ok=${ok} fail=${fail}`);
if (fail) process.exit(1);