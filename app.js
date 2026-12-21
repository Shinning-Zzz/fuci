/* 浮词 · 音频引擎 + 交互
   音频主导：WebAudio 预调度逐词播放，词间留白渐慢，结尾渐弱归于静默。 */
(() => {
  const $ = (s) => document.querySelector(s);
  const idle = $("#idle"), playing = $("#playing");
  const pTime = $("#pTime"), toastEl = $("#toast");
  const bridge = $("#bridge");
  const t = (key, vars) => FuciI18n.t(key, vars);

  const SETTINGS_KEY = "fuci.settings";
  const MASTER = 0.9; // 固定主增益：响度校准基准，不再暴露 UI
  const defaultLang = FuciI18n.defaultLang();
  const settings = Object.assign(
    { min: 30, noise: true, voice: 1, noiseLevel: 0.3, ambient: "rain", lang: defaultLang },
    readSettings()
  );
  delete settings.vol;
  if (!FuciI18n.LANGS.includes(settings.lang)) settings.lang = defaultLang;
  if (!FuciAmbient.list.some((a) => a.id === settings.ambient)) settings.ambient = "rain";
  FuciI18n.apply(settings.lang);
  function readSettings() {
    try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; }
  }
  function saveSettings() { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }

  let words = [];           // metadata index
  const buffers = new Map(); // id -> AudioBuffer
  const loudness = new Map(); // id -> { rms, peak }（有效发声段响度）
  let normTarget = 0;
  let ctx = null, master = null, voiceGain = null, noiseGain = null;
  let sources = [], ambientHandle = null;
  let plan = [], valvePlaced = false, sessionToken = 0;
  let t0 = 0, total = 0, tick = null, state = "idle"; // idle | playing | paused
  // 试听（idle 独立上下文）
  let pCtx = null, pHandle = null, pGain = null, pTimer = null, pToken = 0, pId = null;
  // 语音试听（与垫音试听各自独立上下文，互不打断）
  let vCtx = null, vSrc = null, vGain = null, vTimer = null, vToken = 0, vId = null;

  /* ---------- UI helpers ---------- */
  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("on"), 2200);
  }
  function fmt(sec) {
    sec = Math.max(0, Math.round(sec));
    return `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
  }
  function syncSeg(seg, isOn) {
    if (!seg) return;
    seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", isOn(b)));
    const ind = seg.querySelector(".seg-ind"), act = seg.querySelector("button.on");
    if (ind && act && act.offsetWidth) {
      ind.style.width = `${act.offsetWidth}px`;
      ind.style.transform = `translateX(${act.offsetLeft}px)`;
    }
  }
  function syncControls() {
    const durOn = (b) => Number(b.dataset.min) === settings.min;
    for (const seg of [$("#durSeg"), $("#durSeg2")]) syncSeg(seg, durOn);
    syncSeg($("#langSeg"), (b) => b.dataset.lang === settings.lang);
    $("#durOut").textContent = t("duration.value", { n: settings.min });
    for (const sw of [$("#noiseSwitch"), $("#noiseSwitch2")]) {
      if (!sw) continue;
      sw.classList.toggle("on", settings.noise);
      sw.setAttribute("aria-checked", String(settings.noise));
    }
    const vl = Math.round(settings.voice * 100);
    for (const [r, o] of [[$("#voiceRange"), $("#voiceOut")], [$("#voiceRangeIdle"), $("#voiceOutIdle")]]) {
      if (r) { r.value = vl; r.style.setProperty("--p", `${vl}%`); }
      if (o) o.textContent = `${vl}%`;
    }
    const nl = Math.round(settings.noiseLevel * 100);
    for (const [r, o] of [[$("#noiseRange"), $("#noiseOut")], [$("#noiseRange2"), $("#noiseOut2")]]) {
      if (r) { r.value = nl; r.style.setProperty("--p", `${nl}%`); }
      if (o) o.textContent = `${nl}%`;
    }
    for (const p of [$("#ambientPicker"), $("#ambientPicker2")]) if (p) p.hidden = !settings.noise;
    for (const b of [$("#bedRowIdle"), $("#bedRowSheet")]) if (b) b.hidden = !settings.noise;
    for (const g of [$("#ambientGrid"), $("#ambientGrid2")]) {
      if (!g) continue;
      g.querySelectorAll(".amb-chip").forEach((c) => {
        const on = c.dataset.amb === settings.ambient;
        c.classList.toggle("on", on);
        c.setAttribute("aria-checked", String(on));
      });
    }
    const sumEl = $("#meSum");
    if (sumEl) {
      const amb = FuciAmbient.list.find((a) => a.id === settings.ambient);
      const ambLabel = settings.noise && amb ? t(amb.nameKey) : t("summary.silent");
      sumEl.textContent = t("summary", { n: settings.min, amb: ambLabel });
    }
    if (state === "idle") pTime.textContent = fmt(settings.min * 60);
  }
  /* ---------- 界面语言切换（月牙弹窗内） ---------- */
  function applyLanguage() {
    FuciI18n.apply(settings.lang);
    renderAmbientChips(); // 场景名与描述由 JS 生成，需要按新语言重绘
    syncControls();
    if (state !== "idle") setupMediaSession(); // 同步锁屏元数据
  }
  function setScreen(name) {
    idle.classList.toggle("on", name === "idle");
    playing.classList.toggle("on", name !== "idle");
    document.body.classList.toggle("is-playing", name !== "idle");
  }
  function openSheet(id) { $(id).classList.add("on"); }
  function closeSheets() { document.querySelectorAll(".sheet").forEach((s) => s.classList.remove("on")); stopPreview(); stopVoicePreview(); }

  /* ---------- controls wiring ---------- */
  for (const seg of [$("#durSeg"), $("#durSeg2")]) {
    if (!seg) continue;
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-min]");
      if (!b) return;
      const min = Number(b.dataset.min);
      const delta = (min - settings.min) * 60;
      settings.min = min;
      saveSettings(); syncControls();
      if (state !== "idle" && delta) adjustDuration(delta);
    });
  }
  const langSeg = $("#langSeg");
  if (langSeg) {
    langSeg.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-lang]");
      if (!b || b.dataset.lang === settings.lang) return;
      settings.lang = b.dataset.lang;
      saveSettings();
      applyLanguage();
    });
  }
  for (const sw of [$("#noiseSwitch"), $("#noiseSwitch2")]) {
    if (!sw) continue;
    sw.addEventListener("click", () => {
      settings.noise = !settings.noise;
      saveSettings(); syncControls();
      if (noiseGain) noiseGain.gain.setTargetAtTime(noiseGainTarget(), ctx.currentTime, 0.4);
      if (state !== "idle") {
        if (settings.noise) setAmbientLive();
        else if (ambientHandle) { ambientHandle.stop(); ambientHandle = null; }
      }
      if (settings.noise) startPreview(); else stopPreview();
    });
  }
  for (const r of [$("#voiceRange"), $("#voiceRangeIdle")]) {
    if (!r) continue;
    r.addEventListener("input", (e) => {
      settings.voice = Number(e.target.value) / 100;
      saveSettings(); syncControls();
      if (voiceGain && state !== "idle") voiceGain.gain.setTargetAtTime(settings.voice, ctx.currentTime, 0.1);
      startVoicePreview();
    });
  }
  for (const r of [$("#noiseRange"), $("#noiseRange2")]) {
    if (!r) continue;
    r.addEventListener("input", (e) => {
      settings.noiseLevel = Number(e.target.value) / 100;
      saveSettings(); syncControls();
      if (noiseGain) noiseGain.gain.setTargetAtTime(noiseGainTarget(), ctx.currentTime, 0.2);
      startPreview();
    });
  }

  /* ---------- 垫音选项 + 自动试听 ---------- */
  function renderAmbientChips() {
    for (const g of [$("#ambientGrid"), $("#ambientGrid2")]) {
      if (!g) continue;
      g.innerHTML = "";
      for (const a of FuciAmbient.list) {
        const b = document.createElement("button");
        b.className = "amb-chip";
        b.type = "button";
        b.dataset.amb = a.id;
        b.setAttribute("role", "radio");
        b.setAttribute("aria-checked", "false");
        b.innerHTML = `${a.mini}<span class="amb-name">${t(a.nameKey)}</span><span class="amb-desc">${t(a.descKey)}</span>`;
        b.addEventListener("click", () => selectAmbient(a.id));
        g.appendChild(b);
      }
    }
  }
  function selectAmbient(id) {
    settings.ambient = id;
    saveSettings(); syncControls();
    setAmbientLive();
    startPreview();
  }
  async function setAmbientLive() {
    if (state === "idle" || !ctx || !noiseGain) return;
    const c = ctx;
    if (ambientHandle) { ambientHandle.stop(); ambientHandle = null; }
    try {
      const h = await FuciAmbient.create(c, settings.ambient);
      if (c !== ctx) { h.stop(); return; }
      ambientHandle = h;
      h.node.connect(noiseGain);
    } catch {}
  }
  async function startPreview() {
    if (state !== "idle" || !settings.noise) return;
    if (!pCtx) pCtx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "playback" });
    pCtx.resume().catch(() => {});
    const token = ++pToken;
    clearTimeout(pTimer);
    // 试听与会话底噪同响度，所听即所得
    const level = Math.max(0.0001, noiseGainTarget() * MASTER);
    if (pHandle && pId === settings.ambient) {
      pGain.gain.setTargetAtTime(level, pCtx.currentTime, 0.08);
    } else {
      if (pHandle) { pHandle.stop(); pHandle = null; }
      const c = pCtx;
      let h;
      try { h = await FuciAmbient.create(c, settings.ambient); }
      catch { return; }
      if (token !== pToken || c !== pCtx) { h.stop(); return; }
      pHandle = h;
      pId = settings.ambient;
      pGain = c.createGain();
      pGain.gain.value = level;
      h.node.connect(pGain);
      pGain.connect(c.destination);
    }
    pTimer = setTimeout(() => { if (token === pToken) stopPreview(); }, 1500);
  }
  function stopPreview() {
    pToken++;
    clearTimeout(pTimer);
    if (!pCtx) return;
    const c = pCtx, h = pHandle, g = pGain;
    pCtx = null; pHandle = null; pGain = null; pId = null;
    if (g) g.gain.setTargetAtTime(0.0001, c.currentTime, 0.1);
    setTimeout(() => { if (h) h.stop(); c.close().catch(() => {}); }, 420);
  }
  async function startVoicePreview() {
    if (state !== "idle") return;
    if (!vCtx) vCtx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "playback" });
    vCtx.resume().catch(() => {});
    const token = ++vToken;
    clearTimeout(vTimer);
    // 与会话同链路：语音音量 × 固定主增益 × 逐词归一，所听即所得
    const level = () => Math.max(0.0001, settings.voice * MASTER * (vId ? normGain(vId) : 1));
    if (vSrc && vGain) {
      vGain.gain.setTargetAtTime(level(), vCtx.currentTime, 0.08);
    } else {
      const c = vCtx;
      try {
        await loadIndex();
        const w = words[Math.floor(Math.random() * words.length)];
        const res = await fetch(`assets/words/${w.id}.wav`);
        if (!res.ok) throw new Error(res.status);
        const buf = await c.decodeAudioData(await res.arrayBuffer());
        if (token !== vToken || c !== vCtx) return;
        loudness.set(w.id, measureLoudness(buf));
        normTarget = 0.127; // 安若柔词包有效发声段响度中位数，与会话归一同一基准
        vId = w.id;
        vSrc = c.createBufferSource();
        vSrc.buffer = buf;
        vGain = c.createGain();
        vGain.gain.value = level();
        vSrc.connect(vGain);
        vGain.connect(c.destination);
        vSrc.start();
      } catch { return; }
    }
    vTimer = setTimeout(() => { if (token === vToken) stopVoicePreview(); }, 1500);
  }
  function stopVoicePreview() {
    vToken++;
    clearTimeout(vTimer);
    if (!vCtx) return;
    const c = vCtx, s = vSrc, g = vGain;
    vCtx = null; vSrc = null; vGain = null; vId = null;
    if (g) g.gain.setTargetAtTime(0.0001, c.currentTime, 0.1);
    setTimeout(() => { try { if (s) s.stop(); } catch {} c.close().catch(() => {}); }, 420);
  }
  renderAmbientChips();

  $("#openAbout").addEventListener("click", () => { closePop(); openSheet("#aboutSheet"); });
  document.querySelectorAll(".sheet").forEach((s) => {
    s.addEventListener("click", (e) => { if (e.target === s || e.target.closest("[data-close]")) closeSheets(); });
  });

  /* ---------- 暖琥珀小月牙：可拖拽设置入口 + 原位毛玻璃弹窗 ---------- */
  const entry = $("#moonEntry"), pop = $("#settingsPop");
  const EW = 48, EH = 48;
  let M = 28, MB = 28;
  function syncMargins() {
    const mob = innerWidth < 768;
    const sab = mob ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sab")) || 0 : 0;
    M = mob ? 20 : 28;
    MB = M + sab;
  }
  syncMargins();
  let ex = M, ey = innerHeight - MB - EH;
  let dragging = false, moved = 0, dx0 = 0, dy0 = 0, px0 = 0, py0 = 0;

  function place(anim) {
    entry.style.transition = anim ? "transform .48s cubic-bezier(.22,1,.36,1)" : "none";
    entry.style.transform = `translate3d(${ex}px, ${ey}px, 0)`;
    entry.classList.toggle("left", ex + EW / 2 < innerWidth / 2);
  }
  function clampPos() {
    ex = Math.min(Math.max(ex, 8), innerWidth - EW - 8);
    ey = Math.min(Math.max(ey, M), innerHeight - MB - EH);
  }
  function dock() {
    ex = ex + EW / 2 >= innerWidth / 2 ? innerWidth - M - EW : M;
    clampPos();
    place(true);
  }
  entry.addEventListener("pointerdown", (e) => {
    dragging = true; moved = 0;
    dx0 = ex; dy0 = ey; px0 = e.clientX; py0 = e.clientY;
    entry.setPointerCapture(e.pointerId);
    entry.classList.add("drag");
    entry.style.transition = "none";
  });
  entry.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const mx = e.clientX - px0, my = e.clientY - py0;
    moved = Math.hypot(mx, my);
    if (moved >= 5 && popOpen()) closePop();
    ex = dx0 + mx; ey = dy0 + my;
    clampPos();
    entry.style.transform = `translate3d(${ex}px, ${ey}px, 0)`;
    entry.classList.toggle("left", ex + EW / 2 < innerWidth / 2);
  });
  function endDrag() {
    if (!dragging) return;
    dragging = false;
    entry.classList.remove("drag");
    if (moved < 5) { place(false); togglePop(); }
    else dock();
  }
  entry.addEventListener("pointerup", endDrag);
  entry.addEventListener("pointercancel", endDrag);

  function popOpen() { return pop.classList.contains("on"); }
  function togglePop() { if (popOpen()) closePop(); else openPop(); }
  function openPop() {
    entry.classList.add("open");
    pop.classList.add("on");
    syncControls(); // 可见后才能量到 seg 指示条宽度
    const pw = pop.offsetWidth || 310, ph = pop.offsetHeight;
    const cx = ex + EW / 2, cy = ey + EH / 2;
    const right = cx >= innerWidth / 2, bottom = cy >= innerHeight / 2;
    let left = right ? ex + EW - pw : ex;
    let top = bottom ? ey - ph - 12 : ey + EH + 12;
    if (left < 12) left = ex + EW + 12;
    left = Math.min(Math.max(left, 12), Math.max(12, innerWidth - pw - 12));
    if (innerWidth < 768) left = Math.max(16, (innerWidth - pw) / 2);
    if (bottom && top < 12) top = ey + EH + 12;
    if (!bottom && top + ph > innerHeight - 12) top = ey - ph - 12;
    top = Math.min(Math.max(top, 12), Math.max(12, innerHeight - ph - 12));
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    pop.style.transformOrigin = `${bottom ? "bottom" : "top"} ${right ? "right" : "left"}`;
  }
  function closePop() {
    entry.classList.remove("open");
    pop.classList.remove("on");
    stopPreview(); stopVoicePreview();
  }
  $("#popClose").addEventListener("click", closePop);
  document.addEventListener("pointerdown", (e) => {
    if (popOpen() && !pop.contains(e.target) && !entry.contains(e.target)) closePop();
  });
  window.addEventListener("resize", () => {
    syncMargins();
    clampPos(); place(false);
    if (popOpen()) openPop();
  });
  place(false);

  /* ---------- cognitive shuffle ordering (avoidance) ---------- */
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function buildOrder(n) {
    const pool = shuffle(words.slice());
    const out = [];
    let prev = null;
    while (out.length < n && pool.length) {
      let idx = pool.findIndex((w) =>
        !prev ||
        (w.cat !== prev.cat && w.initial !== prev.initial &&
          !(prev.excludeIds || []).includes(w.id) && !(w.excludeIds || []).includes(prev.id)));
      if (idx < 0) idx = pool.findIndex((w) => !prev || w.cat !== prev.cat);
      if (idx < 0) idx = 0;
      prev = pool.splice(idx, 1)[0];
      out.push(prev);
    }
    return out;
  }

  /* ---------- timeline ---------- */
  function buildPlan(order) {
    const ev = [];
    let t = 0.6;
    const intro = buffers.get("intro");
    if (intro) { ev.push({ id: "intro", t, dur: intro.duration }); t += intro.duration + 4; }
    else t += 3;
    const wordEnd = total - 70;
    const valveAt = total >= 1500 ? 1200 : Math.floor(total * 0.6);
    const valve = buffers.get("valve");
    valvePlaced = !valve;
    for (const w of order) {
      if (t >= wordEnd) break;
      if (!valvePlaced && t >= valveAt) {
        ev.push({ id: "valve", t, dur: valve.duration });
        t += valve.duration + 6;
        valvePlaced = true;
        if (t >= wordEnd) break;
      }
      const progress = t / total;
      const gap = 8 + progress * 10 + (Math.random() * 2 - 1);
      ev.push({ id: w.id, t, dur: w.durSec });
      t += w.durSec + gap;
    }
    return ev;
  }

  /* ---------- audio graph ---------- */
  function noiseGainTarget() {
    // 循环素材已归一到 RMS≈0.06；30% 时垫音约低于人声 17dB，始终退在词流之后
    return settings.noise ? settings.noiseLevel * 0.5 : 0.0001;
  }
  function buildGraph() {
    master = ctx.createGain();
    master.gain.value = MASTER;
    // 可听路径直出：不经 MediaStream 桥接，避免移动端流缓冲欠载卡顿
    master.connect(ctx.destination);
    // 近静音 WAV 循环保活：维持锁屏媒体会话与后台音频会话（比 MediaStream 桥接更兼容移动端）
    bridge.loop = true;
    bridge.src = "assets/keepalive.wav";
    bridge.play().catch(() => {});
    noiseGain = ctx.createGain();
    noiseGain.gain.value = noiseGainTarget();
    noiseGain.connect(master);
    voiceGain = ctx.createGain();
    voiceGain.gain.value = settings.voice;
    voiceGain.connect(master);
  }
  async function schedule(ev) {
    sources = [];
    plan = ev;
    for (const e of ev) {
      const buf = buffers.get(e.id);
      if (!buf) continue;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = normGain(e.id);
      src.connect(g);
      g.connect(voiceGain);
      src.start(t0 + e.t);
      e.src = src;
      sources.push(src);
    }
    try {
      ambientHandle = await FuciAmbient.create(ctx, settings.ambient);
      ambientHandle.node.connect(noiseGain);
      // 垫音随开场缓缓浮现
      noiseGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      noiseGain.gain.linearRampToValueAtTime(noiseGainTarget(), ctx.currentTime + 3);
    } catch { ambientHandle = null; }
    // gentle fade over the last 25s
    const g = master.gain;
    g.setValueAtTime(MASTER, t0);
    g.setValueAtTime(MASTER, t0 + Math.max(0, total - 25));
    g.linearRampToValueAtTime(0.0001, t0 + total);
  }
  function teardown() {
    clearInterval(tick); tick = null;
    sessionToken++;
    for (const s of sources) { try { s.stop(); } catch {} }
    sources = [];
    plan = []; valvePlaced = false;
    if (ambientHandle) { ambientHandle.stop(); ambientHandle = null; }
    if (ctx) { ctx.close().catch(() => {}); ctx = null; }
    master = null; voiceGain = null; noiseGain = null;
    bridge.pause();
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "none";
  }

  /* ---------- 播放中增减时长：剩余时间 ± 差值 ---------- */
  function buildTail(fromT) {
    const ev = [];
    let t = fromT;
    const wordEnd = total - 70;
    const valveAt = total >= 1500 ? 1200 : Math.floor(total * 0.6);
    const valve = buffers.get("valve");
    if (!valvePlaced && valve && t >= valveAt && t < wordEnd) {
      ev.push({ id: "valve", t, dur: valve.duration });
      t += valve.duration + 6;
      valvePlaced = true;
    }
    const order = buildOrder(Math.ceil(Math.max(0, wordEnd - t) / 12) + 4);
    for (const w of order) {
      if (t >= wordEnd) break;
      const progress = t / total;
      const gap = 8 + progress * 10 + (Math.random() * 2 - 1);
      ev.push({ id: w.id, t, dur: w.durSec });
      t += w.durSec + gap;
    }
    return ev;
  }
  async function adjustDuration(delta) {
    if (!ctx || state === "idle" || !master) return;
    const elapsed = ctx.currentTime - t0;
    const newTotal = total + delta;
    if (newTotal - elapsed <= 10) { finish(false); return; }
    total = newTotal;
    const now = ctx.currentTime;
    const g = master.gain;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(now);
    else { const v = g.value; g.cancelScheduledValues(now); g.setValueAtTime(v, now); }
    g.linearRampToValueAtTime(MASTER, now + 2);
    const fadeStart = Math.max(now + 2, t0 + total - 25);
    g.setValueAtTime(MASTER, fadeStart);
    g.linearRampToValueAtTime(0.0001, t0 + total);
    if (delta > 0) {
      const last = plan[plan.length - 1];
      const fromT = Math.max(elapsed + 2, (last ? last.t + last.dur : elapsed) + 8);
      if (fromT < total - 70) {
        const tail = buildTail(fromT);
        const token = sessionToken;
        await ensureBuffers(tail.map((e) => e.id));
        if (token !== sessionToken || !ctx || state === "idle") return;
        for (const e of tail) {
          const buf = buffers.get(e.id);
          if (!buf) continue;
          const src = ctx.createBufferSource();
          src.buffer = buf;
          const gn = ctx.createGain();
          gn.gain.value = normGain(e.id);
          src.connect(gn);
          gn.connect(voiceGain);
          src.start(t0 + e.t);
          e.src = src;
          sources.push(src);
          plan.push(e);
        }
      }
    } else {
      const cut = total - 70;
      for (const e of plan) if (e.t >= cut && e.src) { try { e.src.stop(); } catch {} }
      plan = plan.filter((e) => e.t < cut);
    }
    pTime.textContent = fmt(total - elapsed);
  }

  /* ---------- asset loading ---------- */
  async function loadIndex() {
    if (words.length) return;
    words = await (await fetch("assets/words/index.json")).json();
  }
  async function decode(id) {
    if (buffers.has(id)) return buffers.get(id);
    try {
      const res = await fetch(`assets/words/${id}.wav`);
      if (!res.ok) throw new Error(res.status);
      const buf = await ctx.decodeAudioData(await res.arrayBuffer());
      buffers.set(id, buf);
      loudness.set(id, measureLoudness(buf));
      return buf;
    } catch {
      buffers.set(id, null);
      return null;
    }
  }
  async function ensureBuffers(ids) {
    const queue = ids.slice();
    const workers = Array.from({ length: Math.min(10, queue.length) }, async () => {
      while (queue.length) await decode(queue.shift());
    });
    await Promise.all(workers);
  }
  // 只统计有效发声段，避免词尾静音拉低响度估计
  function measureLoudness(buf) {
    let sum = 0, n = 0, peak = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) {
        const x = d[i], a = Math.abs(x);
        if (a > peak) peak = a;
        if (a > 0.01) { sum += x * x; n++; }
      }
    }
    return { rms: n ? Math.sqrt(sum / n) : 0, peak };
  }
  function computeNormTarget(plan) {
    const rs = plan
      .filter((e) => e.id !== "intro" && e.id !== "valve")
      .map((e) => (loudness.get(e.id) || {}).rms || 0)
      .filter((r) => r > 0)
      .sort((a, b) => a - b);
    normTarget = rs.length ? rs[Math.floor(rs.length / 2)] : 0;
  }
  function normGain(id) {
    const m = loudness.get(id);
    if (!m || !m.rms || !normTarget) return 1;
    let g = Math.min(4, Math.max(0.25, normTarget / m.rms));
    if (m.peak > 0) g = Math.min(g, 0.9 / m.peak); // 防削顶
    return g;
  }

  /* ---------- session lifecycle ---------- */
  async function start() {
    if (state !== "idle") return;
    closeSheets();
    closePop();
    toast(t("toast.preparing"));
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "playback" });
      sessionToken++;
      await ctx.resume();
      await loadIndex();
      total = settings.min * 60;
      // guides first (optional)
      await ensureBuffers(["intro", "valve"]);
      const order = buildOrder(Math.ceil(total / 12) + 8);
      const plan = buildPlan(order);
      await ensureBuffers(plan.map((e) => e.id));
      computeNormTarget(plan);
      if (settings.noise) await FuciAmbient.prepare(ctx, settings.ambient).catch(() => {});
      buildGraph();
      t0 = ctx.currentTime + 0.15;
      await schedule(plan);
      state = "playing";
      playing.classList.remove("paused");
      setScreen("playing");
      pTime.textContent = fmt(total);
      setupMediaSession();
      tick = setInterval(() => {
        const remain = total - (ctx.currentTime - t0);
        pTime.textContent = fmt(remain);
        if (remain <= 0) finish(false);
      }, 500);
    } catch (e) {
      teardown();
      state = "idle";
      setScreen("idle");
      toast(t("toast.failed"));
    }
  }
  function togglePause() {
    if (state === "playing") {
      ctx.suspend();
      state = "paused";
      playing.classList.add("paused");
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
    } else if (state === "paused") {
      ctx.resume();
      if (bridge.paused) bridge.play().catch(() => {});
      state = "playing";
      playing.classList.remove("paused");
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
    }
  }
  function finish(manual) {
    if (state === "idle") return;
    teardown();
    state = "idle";
    playing.classList.remove("paused");
    setScreen("idle");
    syncControls();
    if (manual) toast(t("toast.ended"));
  }
  function setupMediaSession() {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t("media.title"),
      artist: t("media.artist"),
      album: t("media.album"),
      artwork: [{ src: "icons/icon-512.png", sizes: "512x512", type: "image/png" }],
    });
    navigator.mediaSession.playbackState = "playing";
    navigator.mediaSession.setActionHandler("play", () => { if (state === "paused") togglePause(); });
    navigator.mediaSession.setActionHandler("pause", () => { if (state === "playing") togglePause(); });
    navigator.mediaSession.setActionHandler("stop", () => finish(true));
  }

  $("#startBtn").addEventListener("click", start);
  playing.addEventListener("click", (e) => {
    if (e.target.closest("#endBtn")) return;
    togglePause();
  });
  $("#endBtn").addEventListener("click", (e) => { e.stopPropagation(); finish(true); });

  /* ---------- 首次打开 · 简要说明 ---------- */
  const intro = $("#intro");
  if (!localStorage.getItem("fuci.intro")) intro.classList.add("on");
  function dismissIntro() {
    if ($("#introNever").checked) localStorage.setItem("fuci.intro", "1");
    intro.classList.remove("on");
  }
  $("#introOk").addEventListener("click", dismissIntro);
  intro.addEventListener("click", (e) => { if (e.target === intro) dismissIntro(); });

  syncControls();
  window.addEventListener("resize", syncControls);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();