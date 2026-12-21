// 静态资源一致性检查：词库、字体、图标、Service Worker 预缓存清单、页面引用。
//
// 这个项目没有打包步骤，也没有单元测试，所以「少一个 wav 或写错一个路径」
// 是最容易漏进仓库的错误。跑 `npm run check`（CI 同样会跑）能把它挡住。
//
// 只用 Node 内置模块，不需要 npm install。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];
const notices = [];

const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");
const exists = (p) => fs.existsSync(path.join(ROOT, p));
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const fail = (msg) => errors.push(msg);

/* ---------- 1. 词库索引 ↔ 音频文件 ---------- */
const wordsDir = "assets/words";
let words = [];
try {
  words = JSON.parse(read(`${wordsDir}/index.json`));
  if (!Array.isArray(words) || words.length === 0) fail("assets/words/index.json 不是非空数组");
} catch (e) {
  fail(`assets/words/index.json 解析失败：${e.message}`);
}

const seenIds = new Set();
for (const w of words) {
  for (const field of ["id", "text", "cat", "file", "durSec"]) {
    if (w[field] === undefined || w[field] === "") fail(`词条 ${w.id || "(无 id)"} 缺少字段 ${field}`);
  }
  if (seenIds.has(w.id)) fail(`词条 id 重复：${w.id}`);
  seenIds.add(w.id);
  if (!w.file) continue;
  if (!w.file.startsWith(`${wordsDir}/`)) fail(`词条 ${w.id} 的 file 不在 ${wordsDir}/ 下：${w.file}`);
  if (!exists(w.file)) fail(`词条 ${w.id} 的音频缺失：${w.file}`);
}

if (words.length) {
  const onDisk = fs
    .readdirSync(path.join(ROOT, wordsDir))
    .filter((f) => f.endsWith(".wav"))
    .map((f) => f.replace(/\.wav$/, ""));
  const allowed = new Set([...seenIds, "intro", "valve"]);
  for (const id of onDisk) {
    if (!allowed.has(id)) notices.push(`未被索引引用的多余音频：${wordsDir}/${id}.wav`);
  }
  for (const id of allowed) {
    if (!onDisk.includes(id)) fail(`索引声明了 ${id}，但缺少 ${wordsDir}/${id}.wav`);
  }
  const cats = new Set(words.map((w) => w.cat));
  console.log(
    `词库  ${words.length} 条 / ${cats.size} 个主题 / ${onDisk.length} 个 wav / 语音总长 ${(
      words.reduce((a, w) => a + (Number(w.durSec) || 0), 0) / 60
    ).toFixed(1)} 分钟`
  );
}

/* ---------- 2. 第二套音色样本 ---------- */
for (const pack of ["assets/serena"]) {
  const index = `${pack}/index.json`;
  if (!exists(index)) continue;
  try {
    const list = JSON.parse(read(index));
    for (const w of list) if (!exists(w.file)) fail(`${index} 引用的文件缺失：${w.file}`);
  } catch (e) {
    fail(`${index} 解析失败：${e.message}`);
  }
}

/* ---------- 3. manifest 与图标 ---------- */
for (const file of ["manifest.webmanifest", "manifest.en.webmanifest"]) {
  if (!exists(file)) {
    if (file === "manifest.webmanifest") fail("缺少 manifest.webmanifest");
    continue;
  }
  try {
    const manifest = JSON.parse(read(file));
    for (const key of ["name", "short_name", "start_url", "display", "icons"]) {
      if (!manifest[key]) fail(`${file} 缺少 ${key}`);
    }
    for (const icon of manifest.icons || []) {
      if (!exists(icon.src)) fail(`${file} 图标缺失：${icon.src}`);
    }
  } catch (e) {
    fail(`${file} 解析失败：${e.message}`);
  }
}

/* ---------- 4. index.html / audition.html 的本地引用 ---------- */
for (const page of ["index.html", "audition.html"]) {
  if (!exists(page)) continue;
  const html = read(page);
  const refs = [...html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]);
  for (const ref of refs) {
    if (/^(?:https?:|data:|#|mailto:|\/\/)/.test(ref)) continue;
    if (ref.includes("${")) continue;
    if (!exists(ref)) fail(`${page} 引用了不存在的本地文件：${ref}`);
  }
}

/* ---------- 5. Service Worker 预缓存清单 ---------- */
try {
  const sw = read("sw.js");
  const runtimeDirs = new Set();
  for (const m of sw.matchAll(/["'`](assets\/[^"'`\s]+)["'`]/g)) {
    const p = m[1];
    if (p.includes("${")) {
      // 动态拼接：只校验目录存在且非空
      const dir = p.slice(0, p.lastIndexOf("/"));
      if (dir.includes("${")) continue;
      runtimeDirs.add(dir);
      continue;
    }
    if (!exists(p)) fail(`sw.js 预缓存的文件不存在：${p}`);
  }
  for (const dir of runtimeDirs) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs) || fs.readdirSync(abs).length === 0) {
      fail(`sw.js 用到的目录不存在或为空：${dir}/`);
    }
  }
  const version = sw.match(/const VERSION = "([^"]+)"/);
  console.log(`Service Worker 版本  ${version ? version[1] : "(未找到 VERSION)"}`);
} catch (e) {
  fail(`sw.js 读取失败：${e.message}`);
}

/* ---------- 6. 不该出现的本机绝对路径 ---------- */
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "backup",
  "_cacache",
  "_npx",
  "clean",
  ".git",
  "newvoice-probe",
  "voice-clone-probe",
  "fontwork",
]);
const CODE_EXT = new Set([".js", ".mjs", ".cjs", ".css", ".html", ".json", ".webmanifest", ".yml", ".md"]);
// 只匹配「盘符 + 冒号 + 斜杠 + 一级目录」这种 Windows 绝对路径，不误伤 https:// 与正则里的转义
const WIN_PATH = /[A-Za-z]:[\\/][A-Za-z0-9_.-]+[\\/]/;
for (const file of walk(ROOT)) {
  if (!CODE_EXT.has(path.extname(file))) continue;
  const hit = fs.readFileSync(file, "utf8").match(WIN_PATH);
  if (hit) fail(`${rel(file)} 含本机绝对路径：${hit[0]}`);
}

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

/* ---------- 7. 界面文案（i18n）key 完整性 ---------- */
try {
  const src = read("i18n.js");
  const fakeDoc = {
    documentElement: { lang: "" },
    title: "",
    querySelectorAll: () => [],
    querySelector: () => null,
  };
  const I18n = new Function("window", "document", src + "\nreturn window.FuciI18n;")({}, fakeDoc);
  const html = read("index.html");
  const app = read("app.js");
  const ambient = read("ambient.js");
  const keys = new Set([
    ...[...html.matchAll(/data-i18n(?:-aria|-content)?="([^"]+)"/g)].map((m) => m[1]),
    ...[...app.matchAll(/\bt\(\s*["']([^"']+)["']/g)].map((m) => m[1]),
    ...[...ambient.matchAll(/(?:name|desc)Key:\s*["']([^"']+)["']/g)].map((m) => m[1]),
  ]);
  for (const lang of I18n.LANGS) {
    I18n.apply(lang);
    for (const k of keys) {
      const v = I18n.t(k);
      if (!v || v === k) fail(`[${lang}] 缺少界面文案：${k}`);
    }
  }
  console.log(`界面语言  ${I18n.LANGS.join(" / ")} · ${keys.size} 个文案 key`);
} catch (e) {
  fail(`i18n 校验失败：${e.message}`);
}

/* ---------- 汇总 ---------- */
for (const n of notices) console.log(`提示  ${n}`);
if (errors.length) {
  console.error(`\n✗ 发现 ${errors.length} 个问题：`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log("\n✓ 资源一致性检查通过");
