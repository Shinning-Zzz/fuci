/* 浮词 · 背景垫音引擎（真实录音）
   真实环境录音截取的无缝循环段（等功率交叉淡化成环），mp3 预缓存离线可用。
   FuciAmbient.create(ctx, id) → Promise<{ node, stop }>；node 为输出 GainNode。
   解码缓冲全局缓存；运行时修剪 mp3 编码器延迟/填充，保证循环点样本级连续。 */
window.FuciAmbient = (() => {
  const list = [
    { id: "rain", nameKey: "ambient.rain.name", descKey: "ambient.rain.desc", file: "assets/ambient/rain.mp3", trim: 0.4,
      mini: '<span class="mini mini-rain" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>' },
    { id: "ocean", nameKey: "ambient.ocean.name", descKey: "ambient.ocean.desc", file: "assets/ambient/ocean.mp3",
      mini: '<span class="mini mini-ocean" aria-hidden="true"><svg viewBox="0 0 120 30" preserveAspectRatio="none"><path d="M0 12c10-6 20-6 30 0s20 6 30 0 20-6 30 0 20 6 30 0"/><path d="M0 22c10-6 20-6 30 0s20 6 30 0 20-6 30 0 20 6 30 0"/></svg></span>' },
  ];

  const cache = new Map(); // id -> Promise<AudioBuffer>

  // mp3 解码含编码器延迟（头部近静音）与帧填充（尾部近静音），修剪后循环无缝
  function trimEdges(ctx, buf) {
    const CAP = 4096, TH = 2e-4;
    const chans = [];
    let lead = Infinity, trail = Infinity;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      let a = 0;
      while (a < CAP && a < d.length && Math.abs(d[a]) < TH) a++;
      let b = d.length - 1;
      while (b > d.length - 1 - CAP && b >= 0 && Math.abs(d[b]) < TH) b--;
      chans.push(d);
      lead = Math.min(lead, a);
      trail = Math.min(trail, d.length - 1 - b);
    }
    if (!lead && !trail) return buf;
    const len = buf.length - lead - trail;
    if (len <= 0) return buf;
    const out = ctx.createBuffer(buf.numberOfChannels, len, buf.sampleRate);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      out.getChannelData(c).set(chans[c].subarray(lead, lead + len));
    }
    return out;
  }

  function load(ctx, id) {
    if (cache.has(id)) return cache.get(id);
    const item = list.find((a) => a.id === id) || list[0];
    const p = (async () => {
      const res = await fetch(item.file);
      if (!res.ok) throw new Error(`${item.file} ${res.status}`);
      const raw = await ctx.decodeAudioData(await res.arrayBuffer());
      return trimEdges(ctx, raw);
    })();
    cache.set(id, p);
    p.catch(() => cache.delete(id));
    return p;
  }

  async function create(ctx, id) {
    const buf = await load(ctx, id);
    const item = list.find((a) => a.id === id) || list[0];
    const out = ctx.createGain();
    // 雨声高频成分多，等 RMS 下听感偏响，按场景做感知电平修正
    out.gain.value = item.trim ?? 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(out);
    src.start();
    return {
      node: out,
      stop() {
        try { src.stop(); } catch {}
        try { out.disconnect(); } catch {}
      },
    };
  }

  return { list, create, prepare: load };
})();