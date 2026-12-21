# 素材与字体说明

本仓库的代码以 [MIT](../LICENSE) 发布。这里列出第三方素材的版权与协议。

## 字体（SIL Open Font License 1.1）

页面用到的字体均为离线内置的 woff2，由 `tools/fontwork/build.mjs` 从上游字体生成：
中文界面按实际用字切成小子集（每个 0.9–1.6KB）；英文界面文案使用系统字体，只有品牌字标
`float` 用 Fraunces Regular 的拉丁字符集（约 18KB）、标语 `sleep well.` 用 Cormorant
Garamond 的斜体子集。

| 文件 | 用途 | 上游字体 | 版权 | 协议 |
| --- | --- | --- | --- | --- |
| `wenkai-*.woff2`（字体族名 `Fuci WenKai`） | 中文界面字标 / 按钮 / 场景名 | 霞鹜文楷 LXGW WenKai | LXGW（落霞孤鹜）· https://github.com/lxgw/LxgwWenKai | SIL OFL 1.1 |
| `cormorant-italic.woff2` | 标语 `sleep well.` | Cormorant Garamond Italic | Copyright 2015 The Cormorant Project Authors · https://github.com/CatharsisFonts/Cormorant | SIL OFL 1.1 |
| `fraunces-latin-400-normal.woff2`（字体族名 `Fuci Fraunces`） | 英文品牌字标 `float` | Fraunces Regular（拉丁字符集） | Copyright 2020 The Fraunces Project Authors · https://github.com/undercasetype/Fraunces | SIL OFL 1.1 |

中文子集的用字由 `tools/fontwork/build.mjs` 按 `index.html` / `style.css` 里页面实际
用到的字符提取，字体族名改为 `Fuci WenKai`，以便不占用上游的保留字体名（Reserved
Font Name）。英文品牌字标的 `Fuci Fraunces` 是 CSS 里给上游字体的别名，字体文件本身未改动。

协议全文见 [OFL-1.1.txt](OFL-1.1.txt)。要点：

- 字体可与本软件一起自由使用、修改、再分发，**但不得单独售卖字体本身**；
- 修改版不得使用上游保留字体名；
- 字体衍生文件必须继续以 OFL 1.1 发布。

## 音频

- `assets/words/`、`assets/serena/`、`assets/preview/` 中的人声由阿里云百炼
  DashScope 的 Qwen3-TTS 合成（音色 Seren / anruorou_v3.1），再由本地脚本做
  尾段软着陆、响度校准。
- `assets/ambient/rain.mp3`、`assets/ambient/ocean.mp3` 由作者本人录制的环境
  录音剪辑而来（等功率交叉淡化做无缝循环）。
- `assets/keepalive.wav` 是程序生成的近静音循环。

音频素材随本仓库以 MIT 一并提供，可自由用于衍生作品。若你打算把合成音频用于
商业产品，建议自行确认所使用 TTS 服务的条款。

## 图标

`icons/` 由 `tools/make-icons.mjs` 纯 JS 生成（无外部素材），随 MIT 发布。
