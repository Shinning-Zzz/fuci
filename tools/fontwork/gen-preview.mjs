import fs from "node:fs";
import path from "node:path";

const brand = path.resolve(import.meta.dirname, "../../assets/brand");
// 生成一个自带字体子集的独立 HTML 便于截图，默认写到 tools/fontwork/preview-out/
const out = path.resolve(import.meta.dirname, "preview-out", "fuci-wenkai-idle.html");
fs.mkdirSync(path.dirname(out), { recursive: true });
const ranges = {
  109: "U+4E32",
  110: "U+775B",
  111: "U+6D6E",
  115: "U+8BCD, U+5E72, U+753B, U+8111, U+773C",
  116: "U+628A, U+50CF",
  117: "U+4EA4, U+7ED9, U+53EA",
  118: "U+6CE8, U+610F, U+529B, U+4E0D, U+76F8, U+9762, U+7528, U+6765, U+5728, U+6210, U+770B",
  119: "U+FF0C, U+4E00, U+7684, U+3002, U+4E2D",
};
// 只使用 assets/brand/ 里实际存在的子集
const ids = Object.keys(ranges)
  .map(Number)
  .filter((n) => fs.existsSync(path.join(brand, `wenkai-${n}.woff2`)));
const faces = ids
  .map((n) => {
    const b64 = fs.readFileSync(path.join(brand, `wenkai-${n}.woff2`)).toString("base64");
    return `@font-face{font-family:"Fuci WenKai";font-style:normal;font-weight:400;font-display:swap;src:url(data:font/woff2;base64,${b64}) format("woff2");unicode-range:${ranges[n]};}`;
  })
  .join("\n");

const html = `<div id="fuci-wenkai-idle">
<style>
${faces}
#fuci-wenkai-idle { --bg:#070d0c; --bg-deep:#040807; --surface:#0d1615; --surface-2:#122019;
  --line:rgba(127,203,168,.14); --line-strong:rgba(127,203,168,.30); --text:#dcefe6; --muted:#7e948c;
  --jade:#7fcba8; --jade-deep:#2f7a63; --moon:#e8f4ec; --paper:#f0ecdf; --sand:#dcbd8b; --breath:8s;
  --font:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
  display:flex; flex-direction:column; align-items:center; gap:14px; padding:8px 0 4px;
  font-family:var(--font); color:var(--text); }
#fuci-wenkai-idle .cap { font-size:12px; letter-spacing:1px; color:var(--host-muted, #8a9490); text-align:center; line-height:1.8; }
#fuci-wenkai-idle .phone { position:relative; width:340px; height:700px; border-radius:28px; overflow:hidden;
  background:var(--bg); border:1px solid var(--host-line, rgba(127,203,168,.14));
  box-shadow:0 18px 50px rgba(0,0,0,.45); }
#fuci-wenkai-idle .scroll { position:absolute; inset:0; overflow-y:auto; padding:20px 22px 24px;
  display:flex; flex-direction:column; scrollbar-width:thin; }
#fuci-wenkai-idle .ambient { position:absolute; inset:0; pointer-events:none; overflow:hidden; }
#fuci-wenkai-idle .glow { position:absolute; border-radius:50%; filter:blur(60px); opacity:.5; }
#fuci-wenkai-idle .g1 { width:60vmax; height:60vmax; left:-22vmax; top:-28vmax;
  background:radial-gradient(circle at 40% 40%, rgba(62,112,74,.32), rgba(62,112,74,0) 65%);
  animation:wk-drift1 26s ease-in-out infinite alternate; }
#fuci-wenkai-idle .g2 { width:52vmax; height:52vmax; right:-20vmax; bottom:-26vmax;
  background:radial-gradient(circle at 60% 60%, rgba(58,96,66,.20), rgba(58,96,66,0) 65%);
  animation:wk-drift2 32s ease-in-out infinite alternate; }
#fuci-wenkai-idle .canopy { position:absolute; inset:0; opacity:.6; filter:blur(1px);
  background:
    linear-gradient(112deg, rgba(240,236,223,0) 44%, rgba(240,236,223,.05) 50%, rgba(240,236,223,0) 58%),
    linear-gradient(112deg, rgba(240,236,223,0) 66%, rgba(240,236,223,.032) 71%, rgba(240,236,223,0) 78%),
    radial-gradient(circle at 30% 30%, rgba(140,180,120,.12) 0 1.5px, rgba(140,180,120,0) 2.5px),
    radial-gradient(circle at 70% 60%, rgba(140,180,120,.09) 0 1px, rgba(140,180,120,0) 2px);
  background-size:auto, auto, 260px 220px, 340px 300px; }
#fuci-wenkai-idle .grain { position:absolute; inset:0; opacity:.05; mix-blend-mode:overlay;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)'/%3E%3C/svg%3E"); }
#fuci-wenkai-idle .vignette { position:absolute; inset:0;
  background:radial-gradient(125% 85% at 50% 38%, rgba(2,5,4,0) 42%, rgba(2,5,4,.6) 100%); }
@keyframes wk-drift1 { from{transform:translate3d(0,0,0) scale(1);} to{transform:translate3d(6vmax,4vmax,0) scale(1.12);} }
@keyframes wk-drift2 { from{transform:translate3d(0,0,0) scale(1.08);} to{transform:translate3d(-5vmax,-3vmax,0) scale(1);} }
@keyframes wk-breathe { 0%,100%{transform:scale(.94);opacity:.82;} 50%{transform:scale(1.05);opacity:1;} }
@keyframes wk-pulse { 0%,100%{opacity:.5;} 50%{opacity:1;} }
@keyframes wk-shimmer { 0%,100%{opacity:.45;} 50%{opacity:.9;} }
#fuci-wenkai-idle .topbar { display:flex; align-items:center; justify-content:space-between; flex:none; position:relative; }
#fuci-wenkai-idle .brand { display:flex; align-items:center; gap:10px; font-family:"Fuci WenKai",var(--font);
  font-size:15px; letter-spacing:5px; color:var(--muted); }
#fuci-wenkai-idle .dot { width:8px; height:8px; border-radius:50%; background:var(--jade);
  box-shadow:0 0 12px rgba(127,203,168,.7); animation:wk-pulse var(--breath) ease-in-out infinite; }
#fuci-wenkai-idle .acts { display:flex; gap:6px; color:var(--muted); font-size:15px; }
#fuci-wenkai-idle .core { flex:1 0 auto; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; text-align:center; position:relative; }
#fuci-wenkai-idle .orb { position:relative; width:150px; height:150px; }
#fuci-wenkai-idle .halo { position:absolute; inset:-20px; border-radius:50%;
  background:radial-gradient(circle, rgba(127,203,168,.11), rgba(127,203,168,0) 62%); animation:wk-breathe 12s ease-in-out infinite; }
#fuci-wenkai-idle .ring { position:absolute; inset:0; border-radius:50%; border:1px solid var(--line-strong); animation:wk-breathe var(--breath) ease-in-out infinite; }
#fuci-wenkai-idle .ring.r2 { inset:16px; border-color:var(--line); animation-delay:.4s; }
#fuci-wenkai-idle .moon { position:absolute; inset:40px; border-radius:50%;
  background:
    radial-gradient(circle at 63% 68%, rgba(4,10,8,.18) 0 6%, rgba(4,10,8,0) 17%),
    radial-gradient(circle at 40% 63%, rgba(4,10,8,.14) 0 4%, rgba(4,10,8,0) 13%),
    radial-gradient(circle at 38% 34%, #cdeade, #7cc0a0 58%, #4f9a7c);
  box-shadow:0 0 44px rgba(127,203,168,.28), inset 0 -9px 24px rgba(4,8,7,.42);
  animation:wk-breathe var(--breath) ease-in-out infinite; }
#fuci-wenkai-idle .sea { position:relative; width:230px; height:54px; margin:2px 0 8px; }
#fuci-wenkai-idle .hline { position:absolute; top:0; left:0; right:0; height:1px;
  background:linear-gradient(90deg, rgba(127,203,168,0), rgba(127,203,168,.30), rgba(127,203,168,0)); }
#fuci-wenkai-idle .reflect { position:absolute; top:1px; left:50%; margin-left:-33px; width:66px; height:52px;
  background:linear-gradient(180deg, rgba(127,203,168,.22), rgba(127,203,168,0));
  -webkit-mask-image:repeating-linear-gradient(180deg,#000 0 2px,transparent 2px 7px);
  mask-image:repeating-linear-gradient(180deg,#000 0 2px,transparent 2px 7px);
  animation:wk-shimmer 12s ease-in-out infinite; }
#fuci-wenkai-idle h1 { font-family:"Fuci WenKai",var(--font); font-size:44px; font-weight:400;
  letter-spacing:16px; text-indent:16px; color:var(--paper); line-height:1.7; }
#fuci-wenkai-idle h1 span { color:var(--sand); }
#fuci-wenkai-idle .tagline { font-family:"Fuci WenKai",var(--font); color:var(--muted); font-size:14px;
  letter-spacing:1.5px; line-height:1.9; max-width:290px; }
#fuci-wenkai-idle .controls { width:100%; display:flex; flex-direction:column; gap:12px; margin-top:26px; }
#fuci-wenkai-idle .seg { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; background:var(--surface);
  border:1px solid var(--line); border-radius:16px; padding:6px; }
#fuci-wenkai-idle .seg i { font-style:normal; padding:10px 0; border-radius:11px; font-size:13px; letter-spacing:1px; color:var(--muted); text-align:center; }
#fuci-wenkai-idle .seg i.on { background:var(--jade-deep); color:var(--moon); }
#fuci-wenkai-idle .rowline { display:flex; align-items:center; justify-content:space-between; background:var(--surface);
  border:1px solid var(--line); border-radius:16px; padding:13px 16px; font-size:13px; color:var(--muted); letter-spacing:1px; }
#fuci-wenkai-idle .sw { width:46px; height:26px; border-radius:999px; background:var(--surface-2); border:1px solid var(--line); position:relative; }
#fuci-wenkai-idle .sw::after { content:""; position:absolute; top:3px; left:3px; width:18px; height:18px; border-radius:50%; background:var(--muted); }
#fuci-wenkai-idle .vol-card { background:var(--surface); border:1px solid var(--line); border-radius:16px; padding:13px 16px; }
#fuci-wenkai-idle .flab { display:flex; justify-content:space-between; font-size:12px; color:var(--muted); margin-bottom:10px; letter-spacing:1px; }
#fuci-wenkai-idle .track { height:4px; border-radius:4px; background:var(--surface-2); position:relative; }
#fuci-wenkai-idle .track::after { content:""; position:absolute; left:0; top:0; bottom:0; width:100%; border-radius:4px; background:var(--jade-deep); }
#fuci-wenkai-idle .cta { margin-top:2px; padding:15px 0; border-radius:16px; font-size:15px; letter-spacing:8px; text-indent:8px;
  color:#06110c; font-weight:600; text-align:center;
  background:linear-gradient(135deg,#8fd0b2,#5fae8c 55%,#479073); border:1px solid rgba(127,203,168,.22);
  box-shadow:0 6px 30px rgba(47,122,99,.34), inset 0 1px 0 rgba(255,255,255,.28); }
#fuci-wenkai-idle .seal { position:absolute; right:16px; bottom:16px; width:24px; height:24px; border-radius:5px;
  border:1px solid rgba(220,189,139,.40); color:rgba(220,189,139,.78);
  font-family:"Fuci WenKai",var(--font); font-size:13px; line-height:22px; text-align:center; }
@media (prefers-reduced-motion: reduce) {
  #fuci-wenkai-idle .g1, #fuci-wenkai-idle .g2, #fuci-wenkai-idle .halo, #fuci-wenkai-idle .ring,
  #fuci-wenkai-idle .moon, #fuci-wenkai-idle .reflect, #fuci-wenkai-idle .dot { animation:none; }
}
</style>
<div class="cap">已实施 · idle 屏（localhost:5173 实机同款）<br>霞鹜文楷离线子集 11.5KB · 浮奶白 / 词暖沙 · 苔绿底 + 叶隙光 · 印章暖沙</div>
<div class="phone">
  <div class="ambient"><div class="glow g1"></div><div class="glow g2"></div><div class="canopy"></div><div class="grain"></div><div class="vignette"></div></div>
  <div class="scroll">
    <div class="topbar"><div class="brand"><span class="dot"></span>浮词</div><div class="acts">⚙︎ ⓘ</div></div>
    <div class="core">
      <div class="orb"><div class="halo"></div><div class="ring"></div><div class="ring r2"></div><div class="moon"></div></div>
      <div class="sea"><div class="hline"></div><div class="reflect"></div></div>
      <h1>浮<span>词</span></h1>
      <p class="tagline">把注意力，交给一串不相干的画面。词只用来在脑中成像，不用眼睛看。</p>
      <div class="controls">
        <div class="seg"><i>20 分钟</i><i class="on">30 分钟</i><i>45 分钟</i></div>
        <div class="rowline"><span>背景垫音</span><span class="sw"></span></div>
        <div class="vol-card"><div class="flab"><span>语音音量</span><span>100%</span></div><div class="track"></div></div>
        <div class="cta">开始</div>
      </div>
    </div>
  </div>
  <div class="seal">浮</div>
</div>
<div class="cap">手机内可上下滚动 · 播放屏保持近黑不受影响</div>
</div>`;
fs.writeFileSync(out, html);
console.log("written", out, html.length);