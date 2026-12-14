// 新音色候选试听预览：4 个稳定预置音色 × (3 词 + 完整引导语)，统一指令、统一尾处理。
// 输出 assets/preview/newvoice/{tag}_{id}.wav（不进 dist）。密钥仅读 环境变量 / tools/.env。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from "./env.mjs";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnv();
const API = 'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer';
const MODEL = 'qwen-audio-3.1-tts-flash';
const INSTRUCT = '用轻柔、放松、略带气声的声音朗读，语速偏慢，音调微沉，平稳无波澜，像在耳边低语。';
const dir = path.resolve(__dirname, '../assets/words');
const outDir = path.resolve(__dirname, '../assets/preview/newvoice');
fs.mkdirSync(outDir, { recursive: true });
const idx = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
const VOICES = [
  { voice: 'anruorou_v3.1', tag: 'anruorou', name: '安若柔', desc: '气声 · 知性' },
  { voice: 'longwan_v3.1', tag: 'longwan', name: '龙婉', desc: '细腻 · 柔声' },
  { voice: 'longanlingxin_v3.1', tag: 'lingxin', name: '龙安灵心', desc: '温柔守候 · 旗舰' },
  { voice: 'longyuan_v3.1', tag: 'longyuan', name: '龙媛', desc: '温暖 · 治愈' },
];
const WORD_IDS = ['earth_001', 'water_001', 'sky_001'];
const GUIDE = '每个词，都会自己浮现成画面。无须追问，不必挽留。飘远了，就由它飘着——下一个词，会轻轻接住你。';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function extractPcm(buf) {
  let off = 12, dO = -1, dL = 0, ch = 1, rate = 24000;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4), s = buf.readUInt32LE(off + 4);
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
function treat(pcm, ch, rate) {
  const silence = Buffer.alloc(Math.round(rate * 0.26) * ch * 2);
  const full = Buffer.concat([Buffer.from(pcm), silence]);
  const frames = Math.floor(full.length / (ch * 2));
  const at = (f) => full.readInt16LE(f * ch * 2) / 32768;
  let end = frames - 1;
  while (end > 0 && Math.abs(at(end)) < 0.006) end--;
  const F = Math.min(Math.round(rate * 0.32), end);
  const start = end - F;
  for (let f = start; f <= end; f++) {
    const g = 0.5 * (1 + Math.cos(Math.PI * (f - start) / F));
    for (let c = 0; c < ch; c++) {
      const pos = (f * ch + c) * 2;
      full.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(full.readInt16LE(pos) * g))), pos);
    }
  }
  return full;
}
async function synth(voice, text) {
  for (let a = 1; a <= 3; a++) {
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.DASHSCOPE_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: MODEL, input: { text, voice, format: 'wav', sample_rate: 24000, instruction: INSTRUCT } }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const data = await res.json();
      const url = data?.output?.audio?.url;
      if (url) return Buffer.from(await (await fetch(url)).arrayBuffer());
      const audio = data?.output?.audio;
      if (typeof audio === 'string') return Buffer.from(audio.startsWith('data:') ? audio.split(',')[1] : audio, 'base64');
      throw new Error('无音频: ' + JSON.stringify(data).slice(0, 200));
    } catch (e) {
      if (a === 3) throw e;
      await sleep(1200 * a);
    }
  }
}
const report = [];
for (const v of VOICES) {
  const row = { tag: v.tag, name: v.name, desc: v.desc, voice: v.voice, clips: [] };
  for (const id of WORD_IDS) {
    const w = idx.find((x) => x.id === id);
    const buf = await synth(v.voice, w.text);
    const { pcm, ch, rate } = extractPcm(buf);
    const full = treat(pcm, ch, rate);
    fs.writeFileSync(path.join(outDir, `${v.tag}_${id}.wav`), buildWav(full, ch, rate));
    const durSec = Math.round((full.length / (ch * 2)) / rate * 100) / 100;
    row.clips.push({ id, text: w.text, durSec });
    console.log(`✓ ${v.name} ${id} ${w.text} ${durSec}s`);
  }
  const buf = await synth(v.voice, GUIDE);
  const { pcm, ch, rate } = extractPcm(buf);
  const full = treat(pcm, ch, rate);
  fs.writeFileSync(path.join(outDir, `${v.tag}_intro.wav`), buildWav(full, ch, rate));
  const durSec = Math.round((full.length / (ch * 2)) / rate * 100) / 100;
  row.clips.push({ id: 'intro', text: '引导语', durSec });
  console.log(`✓ ${v.name} 引导语 ${durSec}s`);
  report.push(row);
}
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log('完成 → assets/preview/newvoice/');