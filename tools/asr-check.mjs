// 用 DashScope Qwen3-ASR 转写可疑词尾条目，判断是否存在重复尾段
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from "./env.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnv();
const API_URL = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';
const ids = process.argv.slice(2);
const dir = path.resolve(__dirname, '../assets/words');

for (const id of ids) {
  const b64 = fs.readFileSync(path.join(dir, id + '.wav')).toString('base64');
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.DASHSCOPE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'qwen3-asr-flash',
      input: { messages: [{ role: 'user', content: [{ audio: `data:audio/wav;base64,${b64}` }] }] },
      parameters: { result_format: 'message' },
    }),
  });
  const data = await res.json();
  const text = data?.output?.choices?.[0]?.message?.content?.[0]?.text ?? JSON.stringify(data).slice(0, 200);
  console.log(id, '=>', text);
}
