# tools · 素材生成流水线

站点本身没有任何构建步骤，这个目录只负责「生产素材」：合成语音、做垫音循环、
切字体子集、生成图标。日常改界面不需要进这里。

需要 Node 18+。除了 `fontwork/`（字体子集化），其余脚本都用 **原生 Node API**，
不需要 `npm install`。

## 密钥

所有调用语音合成的脚本都从 `DASHSCOPE_API_KEY` 读密钥，来源依次是：

1. 已有的环境变量
2. `DASHSCOPE_ENV_FILE` 指向的文件
3. `tools/.env`（把 [.env.example](.env.example) 复制成 `.env` 填好即可）

加载逻辑集中在 [env.mjs](env.mjs)。密钥不会进前端，也不会被打印。

```bash
cp tools/.env.example tools/.env   # 然后填入 sk-...
node tools/regenerate-pack.mjs
```

## 语音生成规范

整套词库刻意保持**同一音色、同一指令、同一后处理**，否则相邻词之间会有可听出
的音色漂移。

| 项目 | 取值 |
| --- | --- |
| 模型 | `qwen3-tts-flash`（早期）/ `qwen-audio-3.1-tts-flash`（整包重生成，音色 anruorou_v3.1） |
| 音色 | `Seren`（气声低语）/ `anruorou_v3.1`（轻柔、略气声、语速偏慢） |
| 语速 / 音量 | speed `0.8` / volume `40` |
| 采样率 | 24 kHz 单声道 wav |
| 尾处理 | 补 260ms 静音 + 320ms 升余弦软着陆（消掉词尾拖尾与爆音） |
| 响度 | 播放时按本次会话抽到的词条 RMS 中位数做归一，不预先拉平 |

## 脚本一览

### 正式生成

| 脚本 | 作用 |
| --- | --- |
| `regenerate-pack.mjs` | 原有词条整包重生成（`qwen3-tts-flash` + Seren），可断点续跑 |
| `regen-anruorou.mjs` | 整包切到 `anruorou_v3.1` 重生成 228 词 + intro + valve，当前线上音色 |
| `replace-words.mjs` | 单条替换词的批量重生成并回写 `index.json` |
| `generate-guides.mjs` | 补生成开场引导语 `intro` 与安全阀 `valve` |

### 试听与调音（结果落在 `assets/preview/`，不改正式词库）

| 脚本 | 作用 |
| --- | --- |
| `preview-voice-options.mjs` | 多套音色方案小样（A/B/C…）供耳选 |
| `probe-newvoice.mjs` | 候选音色的稳定性与语速探测 |
| `probe-voice-clone.mjs` | 音色复刻可行性探测（enrollment + 合成） |
| `gen-clone-preview.mjs` / `gen-newvoice-preview.mjs` | 生成对应音色的试听片段 |
| `pace-calibrate.mjs` | 同一句在三种指令下的节奏校准 |
| `preview-guides.mjs` / `regen-intro-full.mjs` | 引导语润色版本的多候选试听 |
| `analyze-tails.mjs` / `analyze-timbre.mjs` / `timbre-scan.mjs` / `fix-timbre.mjs` | 分析词尾拖尾与音色漂移，并对偏移条目重新合成 |
| `asr-check.mjs` | 用 Qwen3-ASR 转写可疑条目，确认没有重复尾段 |

### 后处理

| 脚本 | 作用 |
| --- | --- |
| `fix-tails.mjs` | 对有效发声末尾做升余弦淡出（一次性，`.tailfix.json` 防重复处理） |
| `extend-repl-tails.mjs` | 用 SoundTouch 把气声尾巴拉长，只作用于替换词 |

### 素材制作

| 脚本 | 作用 |
| --- | --- |
| `build-ambient-loops.mjs` | 真实环境录音 → 无缝循环 → 响度归一 → mp3。源录音不入库，默认读 `tools/ambient-src/`，可用 `AMBIENT_SRC_DIR` 覆盖 |
| `make-icons.mjs` | 纯 JS 生成 PWA 图标（无外部依赖） |
| `fontwork/build.mjs` | 按页面实际用字切霞鹜文楷子集；Cormorant 只切 `sleep well.` 子集；Fraunces 提供英文品牌字标字库，写 `assets/brand/*.woff2` 与 `faces.css` |
| `fontwork/gen-preview.mjs` | 生成带内嵌字体的静态预览页，便于截图 |

### 基础设施

| 脚本 | 作用 |
| --- | --- |
| `server.mjs` | 零依赖静态服务器（等价于 `npm start`），必须走 http 才能注册 Service Worker |
| `check-assets.mjs` | 词库 / 字体 / 图标 / 预缓存清单 / 页面引用的一致性检查（等价于 `npm run check`） |
| `env.mjs` | 共享密钥加载器 |
| `generate-audio.mjs` / `generate-preview.mjs` / `test-tts.mjs` | 早期用 `msedge-tts` 的试验脚本，仅保留作追溯 |

## 字体子集化需要额外两步

`fontwork/` 依赖 `subset-font`，且需要三份上游字体的 woff2：

```bash
cd tools/fontwork
npm install                 # 安装 subset-font
npm install @fontsource/lxgw-wenkai @fontsource/cormorant-garamond @fontsource/fraunces
# build.mjs 期望它们在 ./package/、./cormorant/package/ 与 ./fraunces/package/
node build.mjs
```

`package/`、`cormorant/`、`fraunces/`、`node_modules/` 都被 git 忽略——字体产物已在
`assets/brand/` 里，只有需要重新切字时才要跑这段。

## 关于 `assets/words/index.json`

每个词条包含 `id / text / cat / theme / sensory / initial / chars / readMs /
durSec / file`。`initial` 是声母（相邻词避嫌用），`durSec` 必须等于音频真实
时长，`excludeIds` 用来硬性排除语义相关的词。改完词库后跑 `npm run check`，
缺文件、id 重复、`durSec` 字段缺失都会被挡下来。
