// 安若柔整包重生成：228 词 + intro + valve → qwen-audio-3.1-tts-flash / anruorou_v3.1 + 轻柔气声指令。
// 该模型预置音色合成确定性（无漂移），整包同一音色同一指令 → 音色统一。
// 尾处理沿用词库管线：补 260ms 静音 + 320ms 软着陆。备份已在 backup/pre-anruorou-2026-11-30/（MD5 校验）。
// 进度写入 .anruorou-progress.json，可中断续跑；密钥仅从 环境变量 / tools/.env 读取，不回显。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from "./env.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(__dirname, '../assets/words');
loadEnv();
const API_URL = 'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer';
const MODEL = 'qwen-audio-3.1-tts-flash';
const VOICE = 'anruorou_v3.1';
const INSTRUCT = '用轻柔、放松、略带气声的声音朗读，语速偏慢，音调微沉，平稳无波澜，像在耳边低语。';
const RATE = 24000;
const FADE_MS = 320, SILENCE_MS = 260;
const CONCURRENCY = 3;
const INTRO_TEXT = '每个词，都会自己浮现成画面。无须追问，不必挽留。飘远了，就由它飘着——下一个词，会轻轻接住你。';
const VALVE_TEXT = '如果还很清醒，起来坐一会儿，也很好。';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function synthesize(text) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.DASHSCOPE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, input: { text, voice: VOICE, format: 'wav', sample_rate: RATE, instruction: INSTRUCT } }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const audio = data?.output?.audio;
  if (audio?.url) return Buffer.from(await (await fetch(audio.url)).arrayBuffer());
  if (typeof audio === 'string') return Buffer.from(audio.startsWith('data:') ? audio.split(',')[1] : audio, 'base64');
  if (audio?.data) return Buffer.from(audio.data.startsWith('data:') ? audio.data.split(',')[1] : audio.data, 'base64');
  throw new Error(`无音频: ${JSON.stringify(data).slice(0, 200)}`);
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
const targets = idx.map((w) => ({ id: w.id, text: w.text }));
targets.push({ id: 'intro', text: INTRO_TEXT });
targets.push({ id: 'valve', text: VALVE_TEXT });

const stampFile = path.join(dir, '.anruorou-progress.json');
const progress = fs.existsSync(stampFile) ? JSON.parse(fs.readFileSync(stampFile, 'utf8')) : {};
const saveProgress = () => fs.writeFileSync(stampFile, JSON.stringify(progress, null, 2));

const queue = targets.filter((w) => !progress[w.id]);
console.log(`目标 ${targets.length} 条（228 词 + intro + valve），已完成 ${Object.keys(progress).length}，本次待做 ${queue.length}；并发 ${CONCURRENCY}`);

let done = Object.keys(progress).length, fail = 0, cursor = 0;
const failed = [];

async function worker(wid) {
  while (cursor < queue.length) {
    const w = queue[cursor++];
    let buf = null, lastErr = null;
    for (let attempt = 1; attempt <= 3 && !buf; attempt++) {
      try { buf = await synthesize(w.text); } catch (e) { lastErr = e; await sleep(1500 * attempt); }
    }
    if (!buf) {
      fail++; failed.push(w.id);
      console.error(`✗ [w${wid}] ${w.id} ${w.text}: ${lastErr}`);
      continue;
    }
    try {
      const { pcm, ch, rate } = extractPcm(buf);
      const silence = Buffer.alloc(Math.round(rate * SILENCE_MS / 1000) * ch * 2);
      const full = Buffer.concat([Buffer.from(pcm), silence]);
      softLanding(full, ch, rate);
      fs.writeFileSync(path.join(dir, w.id + '.wav'), buildWav(full, ch, rate));
      const durSec = Math.round((full.length / (ch * 2)) / rate * 100) / 100;
      progress[w.id] = durSec;
      saveProgress();
      done++;
      console.log(`✓ [w${wid}] ${done}/${targets.length} ${w.id} ${w.text} (${durSec}s)`);
    } catch (e) {
      fail++; failed.push(w.id);
      console.error(`✗ [w${wid}] ${w.id} 后处理失败: ${e.message}`);
    }
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => worker(i + 1)));

for (const w of idx) {
  if (progress[w.id] != null) w.durSec = progress[w.id];
}
idx.sort((a, b) => a.id.localeCompare(b.id));
fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(idx, null, 2), 'utf8');
console.log(`完成: ok=${done} fail=${fail}${failed.length ? ' 失败: ' + failed.join(', ') : ''}`);
console.log(`intro=${progress.intro}s valve=${progress.valve}s`);
if (fail) process.exit(1);