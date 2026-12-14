// 补生成引导语 / 安全阀，使用与词库完全相同的 Seren 参数。
// 密钥从环境变量或 tools/.env 读取，不回显。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './env.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const API_URL = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';
const TASK_URL = 'https://dashscope.aliyuncs.com/api/v1/tasks/';
const MODEL = process.env.TTS_MODEL || 'qwen3-tts-flash';
const VOICE = 'Seren';
const INSTRUCT = '语速极慢，音调微沉轻柔，带有明显的耳边气声和微弱呼吸感，声音贴近耳畔，语气极致放松、平稳无波澜，如同在耳边轻声催眠。';
const SPEED = 0.8;
const VOLUME = 40;

const GUIDES = [
  { id: 'intro', text: '每个词，都会自己浮现成画面。无须追问，不必挽留。飘远了，就由它飘着——下一个词，会轻轻接住你。' },
  { id: 'valve', text: '如果还很清醒，起来坐一会儿，也很好。' },
];

function loadKey() {
  loadEnv();
  return process.env.DASHSCOPE_API_KEY || null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function body(text) {
  return {
    model: MODEL,
    input: { text, voice: VOICE, language_type: 'Chinese', instruct: INSTRUCT },
    parameters: { format: 'wav', sample_rate: 24000, speed: SPEED, volume: VOLUME },
  };
}

async function synthesize(text, key) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body(text)),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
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
      const t = await fetch(TASK_URL + data.output.task_id, { headers: { Authorization: `Bearer ${key}` } }).then((r) => r.json());
      const st = t?.output?.task_status;
      if (st === 'SUCCEEDED') {
        const url = t?.output?.results?.[0]?.url || t?.output?.audio_url;
        if (url) return Buffer.from(await (await fetch(url)).arrayBuffer());
        const b64 = t?.output?.results?.[0]?.audio || t?.output?.audio;
        if (b64) return Buffer.from(b64.startsWith('data:') ? b64.split(',')[1] : b64, 'base64');
        throw new Error('task succeeded but no audio');
      }
      if (st === 'FAILED') throw new Error('task failed');
    }
    throw new Error('task timeout');
  }
  throw new Error(`unknown response: ${JSON.stringify(data).slice(0, 200)}`);
}

function wavSec(buf) {
  const ch = buf.readUInt16LE(22), sr = buf.readUInt32LE(24), bits = buf.readUInt16LE(34);
  let off = 12, ds = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const sz = buf.readUInt32LE(off + 4);
    if (id === 'data') { ds = sz; break; }
    off += 8 + sz + (sz % 2);
  }
  return +(ds / (sr * ch * bits / 8)).toFixed(2);
}

const key = loadKey();
if (!key) { console.error('NO_KEY'); process.exit(2); }
const outDir = path.join(ROOT, 'assets', 'words');
fs.mkdirSync(outDir, { recursive: true });
for (const g of GUIDES) {
  const dst = path.join(outDir, `${g.id}.wav`);
  if (fs.existsSync(dst) && fs.statSync(dst).size > 0) { console.log(`skip ${g.id} (exists)`); continue; }
  try {
    const buf = await synthesize(g.text, key);
    fs.writeFileSync(dst, buf);
    console.log(`ok ${g.id} ${wavSec(buf)}s ${buf.length}B`);
  } catch (e) {
    console.error(`fail ${g.id}: ${e.message}`);
  }
}