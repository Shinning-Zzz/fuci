// A 档生僻词整体替换：同参数重生成 TTS → 补 260ms 静音 → 320ms 软着陆 → 更新 index.json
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

const REPL = [
  ['plant_003', '瓦片上的青苔', 'w'],
  ['plant_005', '厚厚的落叶', 'h'],
  ['plant_040', '石缝里的小花', 'sh'],
  ['sky_036', '山间的薄雾', 'sh'],
  ['sky_037', '淡淡的雾', 'd'],
  ['sky_038', '飘浮的薄雾', 'p'],
  ['sound_026', '踩在落叶上的声', 'c'],
  ['texture_034', '柔滑的丝巾', 'r'],
  ['motion_007', '轻轻坠下的露珠', 'q'],
  ['motion_006', '慢慢飘动的柳絮', 'm'],
];

const REPL_B = [
  ['earth_018', '山边的碎石', 'sh'],
  ['earth_035', '见底的小河', 'j'],
  ['earth_028', '粗糙的石头', 'c'],
  ['motion_018', '慢慢散开的水波', 'm'],
  ['motion_015', '慢慢散开的光', 'm'],
  ['motion_033', '傍晚斜照的光', 'b'],
  ['motion_035', '静静躺着的石头', 'j'],
  ['sound_029', '低低的风声', 'd'],
  ['sky_010', '开阔的天边', 'k'],
  ['texture_021', '冰凉的瓷碗', 'b'],
  ['plant_010', '老树露出的根', 'l'],
  ['object_014', '朴素的陶杯', 'p'],
  ['plant_033', '柔软的花瓣', 'r'],
];
const LIST = process.argv[2] === 'b' ? REPL_B : REPL;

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

const idx = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
const existing = new Set(idx.map((w) => w.text));
for (const [, text] of LIST) {
  if (existing.has(text)) { console.error('✗ 文本重复: ' + text); process.exit(1); }
}
let ok = 0, fail = 0;
for (const [id, text, initial] of LIST) {
  let buf = null, lastErr = null;
  for (let attempt = 1; attempt <= 3 && !buf; attempt++) {
    try { buf = await synthesize(text); } catch (e) { lastErr = e; await sleep(1500 * attempt); }
  }
  if (!buf) { console.error(`✗ ${id} ${text}: ${lastErr}`); fail++; continue; }
  const { pcm, ch, rate } = extractPcm(buf);
  const silence = Buffer.alloc(Math.round(rate * SILENCE_MS / 1000) * ch * 2);
  const full = Buffer.concat([Buffer.from(pcm), silence]);
  softLanding(full, ch, rate);
  fs.writeFileSync(path.join(dir, id + '.wav'), buildWav(full, ch, rate));
  const durSec = Math.round((full.length / (ch * 2)) / rate * 100) / 100;
  const w = idx.find((x) => x.id === id);
  const old = w.text;
  w.text = text;
  w.chars = text.length;
  w.readMs = Math.floor((250 + text.length * 175) / 50) * 50;
  w.initial = initial;
  w.durSec = durSec;
  ok++;
  console.log(`✓ ${id} ${old} → ${text} (${durSec}s)`);
}
idx.sort((a, b) => a.id.localeCompare(b.id));
fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(idx, null, 2), 'utf8');
console.log(`完成: ok=${ok} fail=${fail}`);
if (fail) process.exit(1);
