// 共享的密钥加载器。所有生成脚本都从这里读 DASHSCOPE_API_KEY。
//
// 优先级：
//   1. 已有环境变量（CI / `$env:DASHSCOPE_API_KEY = "..."`）
//   2. DASHSCOPE_ENV_FILE 指向的文件
//   3. tools/.env（与官方示例 .env.example 同格式，逐行 KEY=VALUE）
//
// 密钥只留在内存里，不打印、不写盘。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const ENV_FILE = process.env.DASHSCOPE_ENV_FILE || path.join(HERE, ".env");

let loaded = false;

/** 把 .env 里的键值读进 process.env（不覆盖已存在的变量）。可重复调用。 */
export function loadEnv(file = ENV_FILE) {
  if (loaded) return process.env;
  loaded = true;
  if (!fs.existsSync(file)) return process.env;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith("#")) continue;
    if (!process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return process.env;
}

/** 取 DashScope 密钥；缺失时给出可操作的提示，而不是发一个必然 401 的请求。 */
export function apiKey() {
  loadEnv();
  const key = process.env.DASHSCOPE_API_KEY;
  if (!key) {
    throw new Error(
      `缺少 DASHSCOPE_API_KEY。请复制 tools/.env.example 为 tools/.env 并填入密钥，` +
        `或设置同名环境变量。当前读取位置：${ENV_FILE}`
    );
  }
  return key;
}
