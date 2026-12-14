// 克隆音色试听预览：8 类各取首词，plain 朗读（节奏与原包一致），
// 尾处理 260ms 静音 + 320ms 软着陆；另对 earth_001 合成第二遍验证音色稳定性。
// 输出 assets/preview/clone/{id}.wav（不进 dist）。密钥仅读 环境变量 / tools/.env。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from "./env.mjs";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnv();
const v = JSON.parse(fs.readFileSync(path.join(__dirname, 'voice-clone-probe/voice.json'), 'utf8'));
const API = 'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer';
const dir = path.resolve(__dirname, '../assets/words');
const outDir = path.resolve(__dirname, '../assets/preview/clone');
fs.mkdirSync(outDir, { recursive: true });
const idx = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
const CATS = ['earth', 'motion', 'object', 'plant', 'sky', 'sound', 'texture', 'water'];
const picks = CATS.map((c) => idx.find((w) => w.id.startsWith(c)));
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
async function synth(text) {
  for (let a = 1; a <= 3; a++) {
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.DASHSCOPE_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: v.usedTarget, input: { text, voice: v.voiceId, format: 'wav', sample_rate: 24000 } }),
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
for (const w of picks) {
  const buf = await synth(w.text);
  const { pcm, ch, rate } = extractPcm(buf);
  const full = treat(pcm, ch, rate);
  fs.writeFileSync(path.join(outDir, w.id + '.wav'), buildWav(full, ch, rate));
  const durSec = Math.round((full.length / (ch * 2)) / rate * 100) / 100;
  report.push({ id: w.id, text: w.text, origDur: w.durSec, cloneDur: durSec });
  console.log(`✓ ${w.id} ${w.text}: 原 ${w.durSec}s → 克隆 ${durSec}s`);
}
// 稳定性：earth_001 第二遍
const w0 = picks[0];
const buf2 = await synth(w0.text);
const p2 = extractPcm(buf2);
const full2 = treat(p2.pcm, p2.ch, p2.rate);
fs.writeFileSync(path.join(outDir, w0.id + '_t2.wav'), buildWav(full2, p2.ch, p2.rate));
console.log(`✓ ${w0.id} 第二遍 ${((full2.length / (p2.ch * 2)) / p2.rate).toFixed(2)}s`);
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log('完成 → assets/preview/clone/');