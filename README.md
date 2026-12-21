<div align="center">

# 浮词 · Float

**Audio-first cognitive shuffle sleep aid.**
**音频主导的认知洗牌助眠 PWA。**

**Turn bedtime rumination into a stream of unrelated images.**
**睡前把胡思乱想，换成一阵不相干的画面。**

Near-black screen, whispered words, quiet gaps — slower and softer over thirty minutes, ending in silence.
近黑画面、气声低语、词间留白，三十分钟里越说越慢、越说越轻，最后归于静默。

[![License: MIT](https://img.shields.io/badge/License-MIT-8fb3a8.svg)](LICENSE)
[![Check](https://github.com/Shinning-Zzz/fuci/actions/workflows/ci.yml/badge.svg)](https://github.com/Shinning-Zzz/fuci/actions/workflows/ci.yml)
[![PWA](https://img.shields.io/badge/PWA-离线可用-6b8f83.svg)](manifest.webmanifest)
[![No build](https://img.shields.io/badge/build-none-c9a35c.svg)](#本地运行)
[![在线体验](https://img.shields.io/badge/在线体验-Float-c9a35c.svg)](https://fuci.vercel.app/)

<img src="development-log/screenshots/05-live-v59-hero.png" width="300" alt="浮词待机界面：一轮明月倒影、浮词字标、sleep well. 与开始按钮" />

</div>

---

## 这是什么

躺下之后，脑子开始复盘今天、推演明天——**睡前反刍**（bedtime rumination）是失眠
最顽固的一环。认知洗牌的做法是：给大脑一串互不相关的具体画面，让它忙着「成像」，
从而没法继续沿着语言逻辑往下想。这一步模拟的是入睡前那种零碎的半梦意象
（hypnagogic imagery）。

浮词把它做成了一件**只用耳朵**的事：报出一个词（「河底的鹅卵石」「光线里的
尘埃」），然后留几秒让你真的看见它。

三十分钟里，词与词之间的留白从 8 秒慢慢拉到 18 秒，声音渐弱，最后安静下来。你
不需要做任何决定，也不需要看屏幕。

> 这是放松助眠工具，**不是医疗器械**。长期失眠请找医生，CBT-I（失眠认知行为
> 治疗）是一线方案。

## 在线体验

<https://fuci.vercel.app> —— 手机浏览器打开即可，支持「添加到主屏幕」，
首次加载后完全离线可用。

## 本地运行

不需要构建、不需要 `npm install`、没有任何依赖：

```bash
npm start                 # node tools/server.mjs → http://localhost:5173
# 或者
python -m http.server 5173
```

**不要用 `file://` 直接打开 `index.html`**：Service Worker 和 `fetch` 取音频在这个
协议下都会失败。

### 部署

在线版托管在 [Vercel](https://fuci.vercel.app/)；GitHub 仓库只作源码。
仓库根目录本身就是可发布目录，不需要构建命令——Vercel / Netlify / Cloudflare Pages /
Nginx 直接指向仓库根目录即可（构建命令留空，输出目录填 `/`）。

## 目录结构

```
fuci/
├── index.html             单页外壳：待机 / 播放 / 设置 / 关于 / 首次引导
├── style.css              视觉系统（近黑、暖琥珀、胶片颗粒、宽屏幽灵浮词）
├── app.js                 音频引擎 + 认知洗牌调度 + 全部交互
├── ambient.js             背景垫音（雨声 / 海洋）无缝循环
├── i18n.js                界面文案（中文 / English）与语言应用
├── sw.js                  离线优先的 Service Worker
├── manifest.webmanifest   PWA 清单（中文）
├── manifest.en.webmanifest PWA 清单（English）
├── audition.html          音色试听页（开发用，不参与正式播放流程）
├── icons/                 PWA 图标 180 / 192 / 512
├── assets/
│   ├── words/             228 条意象短语：<id>.wav + index.json
│   ├── serena/            另一套音色的少量样本
│   ├── ambient/           rain.mp3 / ocean.mp3（等功率交叉淡化的无缝循环）
│   ├── preview/           音色、尾段处理、引导语的试听素材
│   ├── brand/             霞鹜文楷 + Cormorant + Fraunces 字体（含 OFL 协议）
│   └── keepalive.wav      近静音循环，维持锁屏媒体会话
├── tools/                 语音 / 垫音 / 字体 / 图标的生成流水线（见 tools/README.md）
├── development-log/       关键节点开发日志与截图
└── package.json           只有两个脚本：start、check
```

站点直接从仓库根目录发布，没有产物目录；`dist/` 是早期手工打包的遗留物，已被
git 忽略。

## 它是怎么工作的

### 会话时间线

- 开场是一段引导语（`intro`），把注意力从「我要睡着」上挪开；
- 之后逐个报词，词间留白 `8s + 10s × 进度 ± 1s`，所以越到后面越稀疏；
- 会话最后 70 秒不再排新词，最后 25 秒主音量线性淡出到静音；
- 中间会插一条**安全阀**（`valve`）：如果还很清醒，起来坐一会儿也很好——
  对应 CBT-I 里的刺激控制，不硬躺。

时长可以选 20 / 30 / 45 分钟，播放中改时长也可以，剩余时间会平滑接上。

### 「不相干」是硬约束

- 228 条短语分属 8 个主题：地质器物、水、天空与光、植物苔藓、日常静物、声音场
  景、触觉材质、慢动作场景。
- 相邻两条必须**不同主题**、**不同声母**，且不在对方的 `excludeIds` 里（用来排掉
  「雪—雪人」这种一看就串戏的组合）。
- 如果挑不出满足全部条件的词，先放宽声母，再放宽主题——保证时间线永远能填满。

### 声音

- **语料**：228 条词 + `intro` + `valve`，24kHz 单声道 wav，语音总长约 7.8 分钟，
  摊在三十分钟里。
- **响度**：每次会话按实际抽到的词条算一次 RMS 中位数作为目标，逐条给 0.25–4×
  增益，并按峰值 0.9 限幅防削顶。单条素材不做统一拉平，避免气声被压掉。
- **垫音**：真实环境录音剪成无缝循环，归一后放在 30% 时比人声低约 17dB，永远退在
  词流后面。
- **锁屏**：用一个近静音的 wav 循环维持媒体会话，配合 Media Session API，锁屏与
  切后台时声音不断。

### 离线与隐私

- Service Worker 安装时预缓存全部词库、垫音与字体，之后 `cache-first`；版本号
  `fuci-v64`。
- 没有服务端、没有账号、没有统计上报。设置存在 `localStorage`，音频全部来自本地。
- 首屏需要下载约 45MB 音频（228 条词占 22MB），之后走缓存。

### 界面语言

左下角月牙的悬浮设置窗里可以切换 **中文 / English**，默认显示中文（不跟随浏览器语言，English 只在手动切换后生效并记住选择）。
英文界面文案使用系统普通字体，英文品牌字标 `Float` 用 Fraunces（`assets/brand/fraunces-latin-400-normal.woff2`），
标语 `sleep well.` 仍用 Cormorant Garamond 斜体（`assets/brand/cormorant-italic.woff2`）；
切语言时 `<html lang>`、页面标题、无障碍标签、PWA manifest 与锁屏媒体信息都会同步。
语音词库本身是中文普通话，朗读内容不随界面语言变化。

## 词库与语音流水线

想换音色、加词、重做垫音，看 [tools/README.md](tools/README.md)。要点：

- 语音用阿里云百炼 DashScope 的 Qwen3-TTS（本文档写作时为 `qwen3-tts-flash` 与
  `qwen-audio-3.1-tts-flash`），密钥从 `tools/.env` 或环境变量读，永不进前端；
- **整包同音色同指令**：逐条随手合成会让相邻词出现可听的音色漂移，所以词库是整包
  重生成 + 统一尾处理（260ms 静音 + 320ms 升余弦软着陆）；
- 生成的 wav 与 `index.json` 一起提交，仓库 clone 下来即可离线运行。

## 检查

```bash
npm run check     # node tools/check-assets.mjs
```

没有打包步骤也就没有编译期兜底，所以用这个脚本兜住最容易犯的错：索引里写了
音频却没有文件、`sw.js` 预缓存路径写错、页面引用了不存在的资源、把本机绝对路径
写进代码。CI（`.github/workflows/ci.yml`）跑同一个脚本，外加一遍脚本语法检查。

## 设计取舍

- **不引入框架和构建**：整个站点就是几个静态文件加一堆 wav，clone 就能跑。睡前应用
  最怕的是某天依赖烂掉、构建跑不起来。
- **音频全部入库**：45MB 的仓库换来「保真 + 可复现 + 离线」。音频是这类产品的核心
  资产，压缩格式会损伤气声细节，分包下载则让第一次打开变成一道门槛。
- **不显示词**：播放时屏幕上不出现文字，只有月亮和倒计时。睡前睁眼看字，本身就是
  新的刺激。
- **设置藏进小月牙**：可拖拽的月牙入口点开才是设置，主屏只留「开始」。
- **不做统计**：助眠工具不该在后台收集行为数据，也不该有「连续打卡」这类造焦虑的
  设计。

## 已知限制

- 朗读词库只有中文普通话；英文界面下语音内容仍是中文。
- iOS 的后台音频策略因系统版本而异，锁屏长时间播放建议用 Safari 加入主屏幕。
- 首屏 45MB 在慢网络下要等一会儿，安装完成后才真正离线。
- 词库、垫音、字体都还是「一版定稿」，没有做参数化配置。

## 参与

欢迎提 issue、补词条、改文案。动手前请看一眼 [CONTRIBUTING.md](CONTRIBUTING.md)
和产品的三条底线。

## 许可与致谢

- 代码与音频：[MIT](LICENSE)。
- 字体：霞鹜文楷（LXGW WenKai）、Cormorant Garamond 与 Fraunces，SIL OFL 1.1，已子集化，
  详见 [assets/brand/NOTICE.md](assets/brand/NOTICE.md)。
- 认知洗牌方法来自 Luc Beaudoin 的 Cognitive Shuffle；本项目只做了声音化的实现，
  与原研究团队无关。
- 界面上的月、海、光尘都是 CSS 画的；字体子集由 `subset-font` 切出。

<br />

---

## English

**Float** (浮词, "floating words") is an audio-first PWA for falling asleep. It reads
out one concrete, unrelated image every few seconds — a word, then a gap long enough
to actually picture it. Over a 20/30/45-minute session the gaps widen from 8s to 18s,
the voice fades, and the app goes quiet. The screen stays nearly black on purpose:
the words are meant for your imagination, not your eyes.

There is no build step and no dependencies — run `npm start` (or any static server)
and open `http://localhost:5173`. Audio assets ship in the repo, so a clone runs
fully offline. The interface defaults to Chinese and can be switched to English inside
the crescent settings window (the choice is remembered). The English
UI uses the system font, with the Float wordmark in Fraunces and the "sleep well."
tagline in Cormorant Garamond italic; the spoken words remain Mandarin Chinese.
Voice lines were synthesised with Qwen3-TTS on Alibaba Cloud
DashScope; the generation pipeline lives in `tools/`.

Licensed under [MIT](LICENSE); bundled fonts are SIL OFL 1.1
(see [assets/brand/NOTICE.md](assets/brand/NOTICE.md)).

> A relaxation aid, not a medical device. For chronic insomnia, please see a
> clinician — CBT-I is the first-line treatment.
