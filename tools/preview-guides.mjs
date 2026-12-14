// 引导语润色预览：去掉「不用管」「就好」等大白话，换成贴合耳语催眠氛围的措辞，功能含义不变。
// 与词库完全相同的管线（flash + Seren，speed 0.8 / volume 40 / 24kHz / 260ms 静音 / 320ms 软着陆）。
// 只生成预览到 assets/preview/guides/，正式版 intro/valve 不动，试听选定后再替换。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from "./env.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../assets/preview/guides');
loadEnv();
const API_URL = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';
const TASK_URL = 'https://dashscope.aliyuncs.com/api/v1/tasks/';
const MODEL = process.env.TTS_MODEL || 'qwen3-tts-flash';
const VOICE = 'Seren';
const INSTRUCT = '语速极慢，音调微沉轻柔，带有明显的耳边气声和微弱呼吸感，声音贴近耳畔，语气极致放松、平稳无波澜，如同在耳边轻声催眠。';
const SPEED = 0.8, VOLUME = 40, RATE = 24000, FADE_MS = 320, SILENCE_MS = 260;

const GUIDES = [
  ['intro_v1', '不必听清每个词，让它化作一幅画面，在黑暗里轻轻浮现。思绪飘远了，就慢慢地，飘回来。'],
  ['intro_v2', '每个词，都会自己浮现成画面。无须追问，不必挽留。飘远了，就轻轻地，回来。'],
  ['valve_v1', '若睡意尚远，起身小坐片刻，也很好。'],
  ['valve_v2', '若清醒仍浓，不妨起身，在夜色里小坐。睡意，会自己回来。'],
  ['intro_v3', '每个词，都会自己浮现成画面。无须追问，不必挽留。飘远了，就由它飘着——下一个词，会轻轻接住你。'],
];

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

fs.mkdirSync(outDir, { recursive: true });
let ok = 0, fail = 0, skip = 0;
for (const [id, text] of GUIDES) {
  if (fs.existsSync(path.join(outDir, id + '.wav'))) { skip++; console.log(`… ${id} 已存在，跳过`); continue; }
  let buf = null, lastErr = null;
  for (let attempt = 1; attempt <= 3 && !buf; attempt++) {
    try { buf = await synthesize(text); } catch (e) { lastErr = e; await sleep(1500 * attempt); }
  }
  if (!buf) { console.error(`✗ ${id}: ${lastErr}`); fail++; continue; }
  const { pcm, ch, rate } = extractPcm(buf);
  const silence = Buffer.alloc(Math.round(rate * SILENCE_MS / 1000) * ch * 2);
  const full = Buffer.concat([Buffer.from(pcm), silence]);
  softLanding(full, ch, rate);
  fs.writeFileSync(path.join(outDir, id + '.wav'), buildWav(full, ch, rate));
  const durSec = Math.round((full.length / (ch * 2)) / rate * 100) / 100;
  ok++;
  console.log(`✓ ${id} (${durSec}s) ${text}`);
}
console.log(`完成: ok=${ok} skip=${skip} fail=${fail}`);
if (fail) process.exit(1);