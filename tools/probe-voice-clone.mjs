// 音色复刻可行性探测：
// 1) voice-enrollment 在旧 dashscope 域名是否可用（list_voice）
// 2) 用 intro 前半段（基准 A）创建复刻音色，target_model 依次尝试
// 3) 用复刻音色合成 3 个测试词，存到 tools/voice-clone-probe/ 供试听
// 密钥仅读 环境变量 / tools/.env，不回显。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from "./env.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnv();
const KEY = process.env.DASHSCOPE_API_KEY;
const HEADERS = { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const CUSTOM_URLS = [
  'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/customization',
];
const SYNTH_URLS = [
  'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer',
  'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
];
const TARGETS = ['qwen-audio-3.1-tts-flash', 'qwen-audio-3.0-tts-flash', 'qwen-audio-tts'];
const outDir = path.join(__dirname, 'voice-clone-probe');
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function extractPcm(buf) {
  let off = 12, dO = -1, dL = 0, ch = 1, rate = 24000;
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

async function post(url, body) {
  const res = await fetch(url, { method: 'POST', headers: HEADERS, body: JSON.stringify(body) });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  return { status: res.status, data, text };
}

// ---- 1) list_voice on old endpoint ----
let customUrl = null;
for (const url of CUSTOM_URLS) {
  const r = await post(url, { model: 'voice-enrollment', input: { action: 'list_voice' } });
  console.log(`list_voice @ ${url} → ${r.status}`, (r.text || '').slice(0, 300));
  if (r.status === 200) { customUrl = url; break; }
}
if (!customUrl) {
  console.log('旧域名不支持 voice-enrollment，探测结束。');
  process.exit(0);
}

// ---- 2) reference audio: intro head 0–7.4s ----
const introBuf = fs.readFileSync(path.resolve(__dirname, '../assets/words/intro.wav'));
const intro = extractPcm(introBuf);
const headFrames = Math.round(7.4 * intro.rate);
const headPcm = intro.pcm.subarray(0, headFrames * intro.ch * 2);
const refWav = buildWav(Buffer.from(headPcm), intro.ch, intro.rate);
fs.writeFileSync(path.join(outDir, 'reference-head.wav'), refWav);
const refUri = 'data:audio/wav;base64,' + refWav.toString('base64');
console.log(`参考音频: ${(headFrames / intro.rate).toFixed(2)}s ${intro.rate}Hz ${intro.ch}ch ${refWav.length}B`);

// ---- 3) create_voice per target ----
let voiceId = null, usedTarget = null;
for (const target of TARGETS) {
  const r = await post(customUrl, {
    model: 'voice-enrollment',
    input: {
      action: 'create_voice', target_model: target, prefix: 'fucihead',
      audio: refUri, language_hints: ['zh'], enable_volume_normalization: 'false',
    },
  });
  console.log(`create_voice target=${target} → ${r.status}`, (r.text || '').slice(0, 400));
  const vid = r.data?.output?.voice_id || r.data?.output?.voice;
  if (r.status === 200 && vid) { voiceId = vid; usedTarget = target; break; }
  await sleep(800);
}
if (!voiceId) { console.log('所有 target 创建失败，探测结束。'); process.exit(0); }
console.log(`✓ voice_id=${voiceId} target=${usedTarget}`);
fs.writeFileSync(path.join(outDir, 'voice.json'), JSON.stringify({ voiceId, usedTarget, customUrl }, null, 2));

// ---- 4) synthesize test words with cloned voice ----
const TESTS = ['溪边的石头', '晾衣绳上的白衬衫', '远处寺庙的钟声'];
const INSTRUCT = '语速极慢，音调微沉轻柔，带有明显的耳边气声和微弱呼吸感，声音贴近耳畔，语气极致放松、平稳无波澜，如同在耳边轻声催眠。';
for (const text of TESTS) {
  let saved = false;
  for (const url of SYNTH_URLS) {
    const bodies = [
      { model: usedTarget, input: { text, voice: voiceId, format: 'wav', sample_rate: 24000, instruction: INSTRUCT } },
      { model: usedTarget, input: { text, voice: voiceId, language_type: 'Chinese' }, parameters: { format: 'wav', sample_rate: 24000, speed: 0.8, volume: 40 } },
    ];
    for (const body of bodies) {
      const r = await post(url, body);
      const audio = r.data?.output?.audio;
      let buf = null;
      if (audio?.url) buf = Buffer.from(await (await fetch(audio.url)).arrayBuffer());
      else if (typeof audio === 'string') buf = Buffer.from(audio.startsWith('data:') ? audio.split(',')[1] : audio, 'base64');
      else if (audio?.data) buf = Buffer.from(audio.data.startsWith('data:') ? audio.data.split(',')[1] : audio.data, 'base64');
      if (buf && buf.length > 1000) {
        const name = text.replace(/[<>:"/\\|?*]/g, '');
        fs.writeFileSync(path.join(outDir, `clone_${name}.wav`), buf);
        console.log(`✓ ${text} @ ${url} body#${bodies.indexOf(body)} → ${buf.length}B`);
        saved = true;
        break;
      }
      console.log(`✗ ${text} @ ${url} body#${bodies.indexOf(body)} → ${r.status}`, (r.text || '').slice(0, 250));
      await sleep(500);
    }
    if (saved) break;
  }
}
console.log('探测完成。试听文件在 tools/voice-clone-probe/');