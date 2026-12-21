/* 浮词 Service Worker · 离线优先 */
const VERSION = "fuci-v60";
const SHELL = [
  "./",
  "index.html",
  "style.css",
  "i18n.js",
  "ambient.js",
  "app.js",
  "manifest.webmanifest",
  "manifest.en.webmanifest",
  "audition.html",
  "assets/words/index.json",
  "assets/serena/index.json",
  "assets/ambient/rain.mp3",
  "assets/ambient/ocean.mp3",
  "assets/keepalive.wav",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-180.png",
  "assets/brand/wenkai-62.woff2",
  "assets/brand/wenkai-110.woff2",
  "assets/brand/wenkai-111.woff2",
  "assets/brand/wenkai-113.woff2",
  "assets/brand/wenkai-115.woff2",
  "assets/brand/wenkai-116.woff2",
  "assets/brand/wenkai-117.woff2",
  "assets/brand/wenkai-118.woff2",
  "assets/brand/cormorant-italic.woff2",
  "assets/brand/cormorant-latin-500-italic.woff2",
];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(SHELL);
    // precache the full voice pack so sessions work fully offline
    try {
      const idx = await (await fetch("assets/words/index.json")).json();
      const files = idx.map((w) => w.file).concat(["assets/words/intro.wav", "assets/words/valve.wav"]);
      for (let i = 0; i < files.length; i += 40) {
        await cache.addAll(files.slice(i, i + 40));
      }
      const ser = await (await fetch("assets/serena/index.json")).json();
      await cache.addAll(ser.map((w) => w.file));
      await cache.addAll(["texture_017", "sky_022", "motion_020", "motion_027", "water_001", "earth_001"].map((id) => `assets/preview/tails/${id}.wav`));
      const voiceIds = ["earth_001", "water_001", "sky_001", "plant_001", "intro"];
      await cache.addAll(voiceIds.flatMap((id) => ["a", "b", "c"].map((v) => `assets/preview/voice/${id}_${v}.wav`)));
      const replIds = ["plant_005","plant_040","sky_036","sky_037","sound_026","texture_034","motion_007","motion_006","earth_018","earth_035","earth_028","motion_033","motion_035","sky_010","texture_021","plant_010","object_014","plant_033"];
      await cache.addAll(replIds.map((id) => `assets/preview/repl-longtail/${id}.wav`));
      await cache.addAll(["intro_v1", "intro_v2", "intro_v3", "valve_v1", "valve_v2"].map((id) => `assets/preview/guides/${id}.wav`));
      await cache.addAll([1, 2, 3, 4, 5, 6].map((i) => `assets/preview/guides/intro_full${i}.wav`));
    } catch {}
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== VERSION) await caches.delete(key);
    }
    self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      if (req.mode === "navigate") return (await cache.match("index.html")) || Response.error();
      return Response.error();
    }
  })());
});