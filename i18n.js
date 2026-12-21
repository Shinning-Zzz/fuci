/* 浮词 · 界面语言（中文 / English）
   文案集中在这里；HTML 用 data-i18n（文本）、data-i18n-aria（aria-label）、
   data-i18n-content（meta content）标记。英文界面在 CSS 里统一用 Cormorant
   Garamond 斜体，语音词库本身仍是中文普通话（不随界面切换）。 */
window.FuciI18n = (() => {
  const LANGS = ["zh", "en"];

  const DICT = {
    zh: {
      "brand.title": "浮词",
      "meta.title": "浮词 · 认知洗牌助眠",
      "meta.description": "浮词 · 认知洗牌助眠。音频主导，屏幕最低刺激。",
      "start": "开始",
      "playing.paused": "已暂停 · 轻点继续",
      "playing.hint": "轻点暂停 / 继续",
      "playing.end": "结束",
      "settings.open": "设置",
      "settings.title": "设置",
      "settings.close": "关闭",
      "settings.language": "界面语言",
      "settings.duration": "会话时长",
      "duration.value": "{n} 分钟",
      "settings.bed": "背景垫音",
      "settings.scenes": "垫音场景",
      "settings.voice": "语音音量",
      "settings.noise": "垫音音量",
      "settings.about": "关于浮词",
      "summary": "{n} 分钟 · {amb}",
      "summary.silent": "无声",
      "ambient.rain.name": "雨声",
      "ambient.rain.desc": "檐外连雨",
      "ambient.ocean.name": "海洋",
      "ambient.ocean.desc": "远岸潮息",
      "about.title": "关于浮词",
      "about.desc": "认知洗牌（Cognitive Shuffle）助眠工具。",
      "about.how.title": "它如何起作用",
      "about.how.p1":
        "睡前反刍会让大脑保持清醒。认知洗牌通过一连串互不相关的具体画面，占用「语言—想象」通道，模拟入睡前自然的碎片意象（hypnagogic imagery），把注意力从担忧上牵走，向睡眠过渡。",
      "about.how.p2":
        "词与词之间留出数秒空白，让你真的「看见」那个画面；越接近结束，间隔越慢、声音越轻，最后归于静默。",
      "about.sound.title": "声音",
      "about.sound.p1":
        "预生成人声词库：千问 Qwen3-TTS · Seren 气声低语（soft breathy voice），24kHz。228 条意象短语，八个主题，相邻词自动避嫌（不同主题 / 不同声母 / 排除关联词）。",
      "about.sound.p2":
        "背景垫音为真实环境录音（雨声 / 海洋），截取平稳段做等功率交叉淡化无缝循环，响度始终退在人声之后。",
      "about.sound.note": "朗读内容为中文普通话。",
      "about.tag.audio": "音频主导",
      "about.tag.screen": "屏幕最低刺激",
      "about.tag.offline": "离线可用",
      "about.tips.title": "使用建议",
      "about.tips.p1":
        "躺好、关灯、闭眼。把手机放在一边，声音会陪你。若约二十分钟仍清醒，起来坐一会儿再回来（刺激控制），不必硬躺。",
      "about.tips.p2": "本工具用于放松助眠，不替代医疗。长期失眠请咨询专业医生（CBT-I 为一线方案）。",
      "about.close": "收起",
      "intro.aria": "浮词简介",
      "intro.title": "浮词 · 认知洗牌",
      "intro.p1":
        "认知洗牌：用互不相关的具体意象占用「语言—想象」通道，把注意力从睡前反刍上牵走，模拟入睡前的自然碎片画面。",
      "intro.p2": "气声逐词低语，词间留白、渐慢渐弱归于静默。躺好、关灯、闭眼，手机放一边。",
      "intro.p3": "垫音与音量已有合适默认；左下角小月牙随时可调。",
      "intro.never": "不再显示",
      "intro.ok": "知道了",
      "toast.preparing": "准备声音…",
      "toast.failed": "音频初始化失败，请重试",
      "toast.ended": "已结束",
      "media.title": "浮词 · 认知洗牌",
      "media.artist": "气声低语 · Seren",
      "media.album": "睡前引导",
      "ghost.1": "松风",
      "ghost.2": "舟",
      "ghost.3": "雨滴",
      "ghost.4": "书页",
      "ghost.5": "星屑",
    },
    en: {
      "brand.title": "Float",
      "meta.title": "Float · Cognitive Shuffle for Sleep",
      "meta.description": "Float · a cognitive shuffle sleep aid. Audio-first, minimal screen stimulation.",
      "start": "Start",
      "playing.paused": "Paused · tap to resume",
      "playing.hint": "Tap to pause / resume",
      "playing.end": "End",
      "settings.open": "Settings",
      "settings.title": "Settings",
      "settings.close": "Close",
      "settings.language": "Language",
      "settings.duration": "Session length",
      "duration.value": "{n} min",
      "settings.bed": "Background sound",
      "settings.scenes": "Sound scenes",
      "settings.voice": "Voice volume",
      "settings.noise": "Background volume",
      "settings.about": "About Float",
      "summary": "{n} min · {amb}",
      "summary.silent": "No sound",
      "ambient.rain.name": "Rain",
      "ambient.rain.desc": "Rain beyond the eaves",
      "ambient.ocean.name": "Ocean",
      "ambient.ocean.desc": "Distant tide",
      "about.title": "About Float",
      "about.desc": "A cognitive shuffle tool for sleep.",
      "about.how.title": "How it works",
      "about.how.p1":
        "Bedtime rumination keeps the mind awake. Cognitive shuffle draws attention away from worry with a string of unrelated, concrete images, occupying the language–imagination channel and mimicking the fragmented hypnagogic imagery of falling asleep.",
      "about.how.p2":
        "A few seconds of quiet follow each word, so you can really see it. Toward the end, the pauses grow longer and the voice grows softer, until it settles into silence.",
      "about.sound.title": "Sound",
      "about.sound.p1":
        "A pre-generated voice library made with Qwen3-TTS (Seren, a soft breathy voice, 24 kHz): 228 image phrases across eight themes. Consecutive words avoid the same theme and initial sound, and exclude related terms.",
      "about.sound.p2":
        "Background beds are real recordings (rain and ocean), cut into seamless equal-power crossfaded loops and kept behind the voice in level.",
      "about.sound.note": "Spoken words are in Mandarin Chinese.",
      "about.tag.audio": "Audio-first",
      "about.tag.screen": "Minimal screen",
      "about.tag.offline": "Works offline",
      "about.tips.title": "Tips",
      "about.tips.p1":
        "Lie down, turn off the lights, close your eyes. Set the phone aside; let the sound keep you company. If you are still awake after about twenty minutes, get up for a while and come back later (stimulus control) instead of forcing it.",
      "about.tips.p2":
        "This is a relaxation aid, not medical care. For chronic insomnia, consult a clinician; CBT-I is the first-line treatment.",
      "about.close": "Close",
      "intro.aria": "About Float",
      "intro.title": "Float · Cognitive Shuffle",
      "intro.p1":
        "Cognitive shuffle occupies the language–imagination channel with unrelated, concrete images, drawing attention away from bedtime rumination and echoing the fragmented pictures that come naturally as you drift off.",
      "intro.p2":
        "Words are whispered softly, with quiet between them, slowing and fading into stillness. Lie down, dim the lights, close your eyes, and set the phone aside.",
      "intro.p3":
        "Sound and volume are set to a gentle default; the crescent at the lower left opens the settings. Spoken prompts are in Mandarin Chinese.",
      "intro.never": "Don't show again",
      "intro.ok": "Got it",
      "toast.preparing": "Preparing sound…",
      "toast.failed": "Audio failed to start — please try again.",
      "toast.ended": "Ended",
      "media.title": "Float · Cognitive Shuffle",
      "media.artist": "Whispered · Seren",
      "media.album": "Bedtime guide",
      "ghost.1": "pine wind",
      "ghost.2": "boat",
      "ghost.3": "rain",
      "ghost.4": "page",
      "ghost.5": "stardust",
    },
  };

  let current = "zh";

  function format(str, vars) {
    if (!vars) return str;
    for (const k in vars) str = str.split(`{${k}}`).join(String(vars[k]));
    return str;
  }

  /** 取文案；缺失时回退中文，再回退 key 本身。 */
  function t(key, vars) {
    const table = DICT[current] || DICT.zh;
    const str = table[key] ?? DICT.zh[key] ?? key;
    return format(str, vars);
  }

  /** 按导航器语言给初始值：中文环境用中文，其余用英文。 */
  function defaultLang() {
    const nav = (navigator.languages && navigator.languages[0]) || navigator.language || "zh";
    return /^zh(?:-|$)/i.test(nav) ? "zh" : "en";
  }

  /** 应用语言：设置属性、文本、无障碍标签、meta 与 manifest。 */
  function apply(lang) {
    current = LANGS.includes(lang) ? lang : "zh";
    document.documentElement.lang = current === "en" ? "en" : "zh-CN";
    document.title = t("meta.title");

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
      el.setAttribute("aria-label", t(el.dataset.i18nAria));
    });
    document.querySelectorAll("[data-i18n-content]").forEach((el) => {
      el.setAttribute("content", t(el.dataset.i18nContent));
    });

    const link = document.querySelector('link[rel="manifest"]');
    if (link) link.setAttribute("href", current === "en" ? "manifest.en.webmanifest" : "manifest.webmanifest");
  }

  const ambientName = (id) => t(`ambient.${id}.name`);
  const ambientDesc = (id) => t(`ambient.${id}.desc`);

  return { LANGS, t, apply, ambientName, ambientDesc, defaultLang, get lang() { return current; } };
})();
