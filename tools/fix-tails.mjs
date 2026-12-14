// 词尾软着陆：对有效发声末尾做升余弦淡出，让上扬/flare/气声尾调统一沉入静默。
// 不改变时长与音色；一次性运行（.tailfix.json 标记防重复淡出）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(__dirname, '../assets/words');
const previewDir = path.resolve(__dirname, '../assets/preview/tails');
const stampFile = path.join(dir, '.tailfix.json');
const fadeMs = Number(process.env.TAIL_FADE_MS || 320);

if (fs.existsSync(stampFile)) {
  console.error('已处理过（.tailfix.json 存在），拒绝重复淡出。');
  process.exit(1);
}

const AB_IDS = ['texture_017', 'sky_022', 'motion_020', 'motion_027', 'water_001', 'earth_001'];
fs.mkdirSync(previewDir, { recursive: true });
for (const id of AB_IDS) {
  const dst = path.join(previewDir, id + '.wav');
  if (!fs.existsSync(dst)) fs.copyFileSync(path.join(dir, id + '.wav'), dst);
}

function parse(buf) {
  let off = 12, dO = 0, dL = 0, rate = 24000, ch = 1;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const s = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') { ch = buf.readUInt16LE(off + 10); rate = buf.readUInt32LE(off + 12); }
    if (id === 'data') { dO = off + 8; dL = Math.min(s, buf.length - dO); break; }
    off += 8 + s + (s & 1);
  }
  return { dO, dL, rate, ch };
}

const idx = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
const ids = idx.map((w) => w.id).concat(['intro', 'valve']);
let done = 0;
for (const id of ids) {
  const file = path.join(dir, id + '.wav');
  const buf = fs.readFileSync(file);
  const { dO, dL, rate, ch } = parse(buf);
  const frames = Math.floor(dL / (ch * 2));
  const at = (f) => buf.readInt16LE(dO + f * ch * 2) / 32768;
  let end = frames - 1;
  while (end > 0 && Math.abs(at(end)) < 0.006) end--;
  const F = Math.min(Math.round(rate * fadeMs / 1000), end);
  const start = end - F;
  for (let f = start; f <= end; f++) {
    const g = 0.5 * (1 + Math.cos(Math.PI * (f - start) / F));
    for (let c = 0; c < ch; c++) {
      const pos = dO + (f * ch + c) * 2;
      const v = Math.round(buf.readInt16LE(pos) * g);
      buf.writeInt16LE(Math.max(-32768, Math.min(32767, v)), pos);
    }
  }
  fs.writeFileSync(file, buf);
  done++;
}
fs.writeFileSync(stampFile, JSON.stringify({ fadeMs, at: new Date().toISOString(), clips: done }, null, 2));
console.log(`软着陆完成：${done} 条，淡出 ${fadeMs}ms；A/B 原版备份在 assets/preview/tails/`);
