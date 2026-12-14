// 新音色候选探测：指令型 qwen-audio 模型，验证音色稳定性 + 校准语速。
// 每个候选音色合成同一词两遍（稳定性），并打印时长/频谱特征。密钥仅读 环境变量 / tools/.env。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from "./env.mjs";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnv();
const API = 'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer';
const outDir = path.join(__dirname, 'newvoice-probe');
fs.mkdirSync(outDir, { recursive: true });
const INSTRUCT = '用轻柔、放松、略带气声的声音朗读，语速偏慢，音调微沉，平稳无波澜，像在耳边低语。';
const TEXT = '河底的鹅卵石';
const MODEL = 'qwen-audio-3.1-tts-flash';
const CANDIDATES = [
  { model: MODEL, voice: 'anruorou_v3.1', tag: 'anruorou' },
  { model: MODEL, voice: 'baianran_v3.1', tag: 'baianran' },
  { model: MODEL, voice: 'longwan_v3.1', tag: 'longwan' },
  { model: MODEL, voice: 'longanlingxin_v3.1', tag: 'lingxin' },
  { model: MODEL, voice: 'longyuan_v3.1', tag: 'longyuan' },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parse(buf) {
  let off = 12, dO = -1, dL = 0, ch = 1, rate = 24000;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4), s = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') { ch = buf.readUInt16LE(off + 10); rate = buf.readUInt32LE(off + 12); }
    if (id === 'data') { dO = off + 8; dL = Math.min(s, buf.length - dO); break; }
    off += 8 + s + (s & 1);
  }
  const n = Math.floor(dL / (ch * 2));
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = buf.readInt16LE(dO + i * ch * 2) / 32768;
  return { x, rate, dur: n / rate };
}
function feats(x, rate) {
  let sum = 0, n = 0, zc = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > 0.01) { sum += x[i] * x[i]; n++; } if (i > 0 && (x[i] >= 0) !== (x[i - 1] >= 0)) zc++; }
  const rms = Math.sqrt(sum / Math.max(1, n)), zcr = zc / Math.max(1, x.length);
  const N = 2048, hop = 1024, mag = new Float64Array(N / 2); let frames = 0;
  function fft(re, im) { const n = re.length; for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } } for (let len = 2; len <= n; len <<= 1) { const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang); for (let i = 0; i < n; i += len) { let cR = 1, cI = 0; for (let k = 0; k < len / 2; k++) { const uR = re[i + k], uI = im[i + k], vR = re[i + k + len / 2] * cR - im[i + k + len / 2] * cI, vI = re[i + k + len / 2] * cI + im[i + k + len / 2] * cR; re[i + k] = uR + vR; im[i + k] = uI + vI; re[i + k + len / 2] = uR - vR; im[i + k + len / 2] = uI - vI; const nr = cR * wr - cI * wi; cI = cR * wi + cI * wr; cR = nr; } } } }
  for (let s = 0; s + N <= x.length; s += hop) { let e = 0; for (let i = 0; i < N; i++) e += x[s + i] * x[s + i]; if (e / N < 0.0004) continue; const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = x[s + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); fft(re, im); for (let k = 0; k < N / 2; k++) mag[k] += Math.hypot(re[k], im[k]); frames++; }
  if (!frames) return null;
  let tot = 0, cent = 0, low = 0, mid = 0, high = 0;
  for (let k = 0; k < N / 2; k++) { const f = k * rate / N, m = mag[k]; tot += m; cent += f * m; if (f < 500) low += m; else if (f < 2000) mid += m; else high += m; }
  return { rms: +rms.toFixed(4), zcr: +zcr.toFixed(4), centroid: Math.round(cent / tot), low: +(low / tot).toFixed(3), high: +(high / tot).toFixed(3) };
}
async function synth(model, voice, text, instruction) {
  const res = await fetch(API, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.DASHSCOPE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, input: { text, voice, format: 'wav', sample_rate: 24000, instruction } }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
  const url = data?.output?.audio?.url;
  if (url) return Buffer.from(await (await fetch(url)).arrayBuffer());
  const audio = data?.output?.audio;
  if (typeof audio === 'string') return Buffer.from(audio.startsWith('data:') ? audio.split(',')[1] : audio, 'base64');
  throw new Error('无音频: ' + JSON.stringify(data).slice(0, 200));
}
for (const c of CANDIDATES) {
  try {
    const b1 = await synth(c.model, c.voice, TEXT, INSTRUCT);
    fs.writeFileSync(path.join(outDir, `${c.tag}_1.wav`), b1);
    const p1 = parse(b1);
    await sleep(600);
    const b2 = await synth(c.model, c.voice, TEXT, INSTRUCT);
    fs.writeFileSync(path.join(outDir, `${c.tag}_2.wav`), b2);
    const p2 = parse(b2);
    const f1 = feats(p1.x, p1.rate), f2 = feats(p2.x, p2.rate);
    console.log(`\n[${c.tag}] ${c.model}/${c.voice}`);
    console.log(`  take1 dur=${p1.dur.toFixed(2)}s`, JSON.stringify(f1));
    console.log(`  take2 dur=${p2.dur.toFixed(2)}s`, JSON.stringify(f2));
    if (f1 && f2) console.log(`  Δcentroid=${Math.abs(f1.centroid - f2.centroid)} Δhigh=${Math.abs(f1.high - f2.high).toFixed(3)} Δzcr=${Math.abs(f1.zcr - f2.zcr).toFixed(4)} (越小越稳定)`);
  } catch (e) {
    console.log(`\n[${c.tag}] FAIL: ${e.message}`);
  }
}
console.log('\n样本在 tools/newvoice-probe/');