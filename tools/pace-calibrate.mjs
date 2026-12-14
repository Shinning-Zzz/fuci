// 克隆音色节奏校准：同一词三种 instruction 变体，比较时长（原包 ~2s）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from "./env.mjs";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnv();
const v = JSON.parse(fs.readFileSync(path.join(__dirname, 'voice-clone-probe/voice.json'), 'utf8'));
const API = 'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer';
const variants = {
  v1: '语速缓慢，音调微沉轻柔，带有耳边气声和微弱呼吸感，语气放松、平稳无波澜。',
  v2: '轻柔缓慢地朗读，音调微沉，带一点气声，语气放松平稳。',
  v3: '用轻柔、放松、略带气声的声音朗读，语速偏慢，平稳无波澜。',
};
function dur(buf) {
  let off = 12, dO = -1, dL = 0, ch = 1, rate = 24000;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4), s = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') { ch = buf.readUInt16LE(off + 10); rate = buf.readUInt32LE(off + 12); }
    if (id === 'data') { dO = off + 8; dL = Math.min(s, buf.length - dO); break; }
    off += 8 + s + (s & 1);
  }
  return (dL / (ch * 2)) / rate;
}
for (const [k, instruction] of Object.entries(variants)) {
  const res = await fetch(API, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.DASHSCOPE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: v.usedTarget, input: { text: '河底的鹅卵石', voice: v.voiceId, format: 'wav', sample_rate: 24000, instruction } }),
  });
  const data = await res.json();
  const url = data?.output?.audio?.url;
  if (!url) { console.log(k, 'FAIL', res.status, JSON.stringify(data).slice(0, 200)); continue; }
  const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
  fs.writeFileSync(path.join(__dirname, `voice-clone-probe/pace_${k}.wav`), buf);
  console.log(k, 'dur=' + dur(buf).toFixed(2) + 's bytes=' + buf.length);
}