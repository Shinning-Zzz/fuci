import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { createWriteStream } from "node:fs";
import { readFile, access, mkdir } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "assets", "words");
await mkdir(outDir, { recursive: true });

const words = JSON.parse(await readFile(path.join(root, "words.json"), "utf8"));

const VOICE = "zh-CN-XiaoxiaoNeural";
const RATE = "-15%";
const CONCURRENCY = 3;

const jobs = words.map((w, i) => ({
  file: `w${String(i).padStart(3, "0")}.mp3`,
  text: w.text,
}));
jobs.push({
  file: "intro.mp3",
  text: "我会慢慢念一些词。每个词，在脑子里看见它就好。不用记住，走神了，就回来。",
});
jobs.push({
  file: "valve.mp3",
  text: "如果还很清醒，起来坐一会儿，也很好。",
});

async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

const queue = [...jobs];
const retries = new Map();
let done = 0;
let failed = 0;

async function worker() {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  while (queue.length > 0) {
    const job = queue.shift();
    const dest = path.join(outDir, job.file);
    if (await exists(dest)) {
      done += 1;
      continue;
    }
    try {
      const { audioStream } = tts.toStream(job.text, { rate: RATE });
      await pipeline(audioStream, createWriteStream(dest));
      done += 1;
      if (done % 25 === 0) console.log(`progress ${done}/${jobs.length}`);
    } catch (err) {
      const n = (retries.get(job.file) ?? 0) + 1;
      retries.set(job.file, n);
      if (n <= 2) {
        queue.push(job);
        try {
          await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
        } catch {}
      } else {
        failed += 1;
        console.error(`FAIL ${job.file} ${job.text}: ${err.message}`);
      }
    }
  }
  tts.close();
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
console.log(`DONE generated=${done} failed=${failed} total=${jobs.length}`);