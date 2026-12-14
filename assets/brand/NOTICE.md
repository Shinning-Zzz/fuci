# 素材与字体说明

本仓库的代码以 [MIT](../LICENSE) 发布。这里列出第三方素材的版权与协议。

## 字体（SIL Open Font License 1.1）

页面用到的两类字体都是**子集化后的 woff2**，只包含界面实际出现过的字符
（每个文件 0.9–1.6KB），由 `tools/fontwork/build.mjs` 从上游字体切出。

| 文件 | 上游字体 | 版权 | 协议 |
| --- | --- | --- | --- |
| `wenkai-*.woff2`（字体族名 `Fuci WenKai`） | 霞鹜文楷 LXGW WenKai | LXGW（落霞孤鹜）· https://github.com/lxgw/LxgwWenKai | SIL OFL 1.1 |
| `cormorant-italic.woff2` | Cormorant Garamond Italic | Copyright 2015 The Cormorant Project Authors · https://github.com/CatharsisFonts/Cormorant | SIL OFL 1.1 |

子集化文本由 `tools/fontwork/build.mjs` 从 `index.html` / `style.css` 里提取，
字体族名改为 `Fuci WenKai`，以便不占用上游的保留字体名（Reserved Font Name）。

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
