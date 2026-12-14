import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(__dirname, "..", "assets", "preview");
await mkdir(out, { recursive: true });

const text = "我会慢慢念一些词。每个词，在脑子里看见它就好。不用记住，走神了，就回来。";
const voices = [
  ["xiaoxiao", "zh-CN-XiaoxiaoNeural"],
  ["yunjian", "zh-CN-YunjianNeural"],
  ["xiaoyi", "zh-CN-XiaoyiNeural"],
];

for (const [name, voice] of voices) {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(text, { rate: "-15%" });
  await pipeline(audioStream, createWriteStream(path.join(out, `${name}.mp3`)));
  tts.close();
  console.log("preview", name);
}
console.log("DONE");