// Programledarmotorn. Lyssnar på spelet i Firebase, gör om det till enkla händelser
// och låter ett utbytbart programledar-tillägg (js/vardar/<namn>.js) bestämma utseende och repliker.
// Motorn sköter pratbubbla, uppläsning (talsyntes), kö och sänkning av klippens volym.
// Se js/vardar/README.md för hur man skriver ett nytt tillägg.
import { db, ref, onValue, auth, roomFromUrl, serverNow } from "../common.js";
import * as cfg from "../config.js";

const STANDARD = "julvard";                      // tillägget som används om inget annat anges
const params = new URLSearchParams(location.search);
const testMode = params.has("vardtest") || params.has("rolftest");
const code = roomFromUrl();

let plugin = null, figure = null, state = null, players = {}, prevCount = -1, warned = null;
const lastSaid = {};
let lastActivity = Date.now();                 // senaste händelse eller replik (för tillägg som busar när det är tyst)

// ---------- Ladda tillägget ----------
async function loadPlugin(name) {
  const safe = /^[a-z0-9_-]+$/i.test(name || "") ? name : STANDARD;
  try { return (await import(`./${safe}.js?v=${params.get("vv") || 1}`)).default; }
  catch (e) { console.warn("Kunde inte ladda programledaren", safe, e); return safe === STANDARD ? null : loadPlugin(STANDARD); }
}

// ---------- Studio: valfri bakgrundsbild bakom hela TV-bilden ----------
// background: { image: "img/x.webp", dim: 0.45, position: "center" }
// dim (0–1) mörkar ner bilden så att texten ovanpå går att läsa.
function studioCss(bg) {
  if (!bg?.image) return "";
  const d = Math.min(1, Math.max(0, bg.dim ?? 0.45));
  return `body.hasStudio { background: linear-gradient(rgba(6,9,18,${d}), rgba(6,9,18,${Math.min(1, d + 0.15)})),
  url("${bg.image}") ${bg.position || "center"} / cover no-repeat fixed #0b0f1a; }`;
}

// ---------- Scen: figurens plats och pratbubblan ----------
function mountStage(p) {
  const lay = { width: "24vh", right: "1.5vh", bottom: "0", bubbleRight: "25vh", bubbleBottom: "18vh", reserve: "26vh", ...(p.layout || {}) };
  document.head.insertAdjacentHTML("beforeend", `<style>
body.hasHost .tv { padding-right: ${lay.reserve}; }
#vard { position: fixed; right: ${lay.right}; bottom: ${lay.bottom}; width: ${lay.width}; z-index: 5; pointer-events: none; }
#vard.hidden, #vardSay.hidden { display: none; }
#vardSay { position: fixed; right: ${lay.bubbleRight}; bottom: ${lay.bubbleBottom}; max-width: 52vh; z-index: 6; background: #fff; color: #10142a;
  border-radius: 2.4vh; padding: 1.6vh 2.2vh; font-size: 2.6vh; font-weight: 700; line-height: 1.3; box-shadow: 0 1vh 4vh rgba(0,0,0,.4);
  opacity: 0; transform: translateY(1vh); transition: opacity .3s, transform .3s; }
#vardSay.on { opacity: 1; transform: none; }
#vardSay::after { content: ""; position: absolute; right: -1.6vh; bottom: 2.4vh; border: 1vh solid transparent; border-left: 1.8vh solid #fff; }
${studioCss(p.background)}
${p.css || ""}
</style>`);
  document.body.insertAdjacentHTML("beforeend", `<div id="vardSay" class="hidden"></div><div id="vard" class="hidden"></div>`);
  const root = document.getElementById("vard");
  const api = { say: t => say(t), isSpeaking: () => speaking, sinceActivity: () => Date.now() - lastActivity };
  const f = p.mount?.(root, api) || {};
  return { root, bubble: document.getElementById("vardSay"), talk: f.talk || (() => {}), mood: f.mood || (() => {}) };
}

// ---------- Repliker ----------
const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "");
function lineFor(event, data) {
  if (plugin.line) { const t = plugin.line(event, data); if (t !== undefined) return t; } // tillägget kan ta över helt
  const list = plugin.lines?.[event];
  if (!list) return null;
  if (typeof list === "function") return list(data);
  const opts = list.length > 1 ? list.filter(l => l !== lastSaid[event]) : list;
  const l = opts[Math.floor(Math.random() * opts.length)];
  lastSaid[event] = l;
  return fill(l, data);
}
function emit(event, data = {}) {
  if (!plugin || !state?.auto) return;
  lastActivity = Date.now();
  try { plugin.onEvent?.(event, data, figure); } catch (e) { console.warn(e); }
  const t = lineFor(event, data);
  (Array.isArray(t) ? t : [t]).forEach(say);
}

// ---------- Röst och kö ----------
let voice = null;
function pickVoice() {
  const v = plugin?.voice || {}, vs = window.speechSynthesis?.getVoices?.() || [];
  const lang = v.lang || "sv-SE";
  const sv = vs.filter(x => x.lang.replace("_", "-").toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
  // Bästa röst först: ?rost=Namn i adressen, tilläggets val, Edges naturliga röster (Mattias/Sofie), Googles röst, annars första svenska
  const want = params.get("rost");
  const order = [
    want && (x => x.name.toLowerCase().includes(want.toLowerCase())),
    v.prefer && (x => v.prefer.test(x.name)),
    x => /natural|neural/i.test(x.name) && /mattias/i.test(x.name),
    x => /natural|neural/i.test(x.name),
    x => /online/i.test(x.name),
    x => /google/i.test(x.name),
  ].filter(Boolean);
  voice = null;
  for (const f of order) { voice = sv.find(f); if (voice) break; }
  voice = voice || sv[0] || null;
  if (testMode) showVoice(sv);
}
let lastSv = [];
function showVoice(sv) {
  if (sv) lastSv = sv; else sv = lastSv;
  let el = document.getElementById("vardRost");
  if (!el) { el = document.createElement("div"); el.id = "vardRost"; el.style.cssText = "position:fixed;left:1vh;top:1vh;z-index:99;background:rgba(0,0,0,.75);color:#fff;font:1.8vh system-ui;padding:.8vh 1.2vh;border-radius:1vh;max-width:60vw"; document.body.append(el); }
  const p = provider === "cloud" ? `☁️ OpenAI-röst ${cloudVoice()}: ${cloudState}`
    : piperState === "klar" ? "🧠 Neural röst (Piper) klar" : piperState === "laddar" ? `🧠 Laddar neural röst… ${piperPct}%` : piperState === "fel" ? "🧠 Neural röst gick inte att starta" : "";
  el.textContent = `${p ? p + " · " : ""}🗣️ Reservröst: ${voice ? voice.name : "ingen svensk röst"}`;
}
// ---------- Neural röst (Piper) som körs i webbläsaren ----------
// Laddar en svensk röstmodell (~60 MB, sparas i webbläsaren efter första gången) och läser upp allt,
// även namn och slumpade frågor. Ljudet spelas i sidan, så det följer med när fliken castas.
// ?rost=system använder webbläsarens inbyggda röst i stället.
const PIPER = "sv_SE-nst-medium";
const PIPER_URL = "https://cdn.jsdelivr.net/npm/@mintplex-labs/piper-tts-web@1.0.5/dist/piper-tts-web.js";
let piper = null, piperState = "av", piperPct = 0;
const piperCache = new Map();
let piperChain = Promise.resolve();
function wantPiper() {
  return provider === "piper" && plugin?.voice?.enabled !== false && typeof WebAssembly === "object" && !!navigator.storage?.getDirectory;
}
async function startPiper() {
  if (!wantPiper()) return;
  piperState = "laddar"; if (testMode) showVoice();
  try {
    const tts = await import(PIPER_URL);
    piper = await tts.TtsSession.create({ voiceId: PIPER, progress: p => {
      if (p?.total) { piperPct = Math.round(p.loaded * 100 / p.total); if (testMode) showVoice(); }
    } });
    piperState = "klar";
  } catch (e) { console.warn("Piper kunde inte startas, använder webbläsarens röst", e); piperState = "fel"; piper = null; }
  if (testMode) showVoice();
}
function piperWav(text) {
  if (!piper) return null;
  if (!piperCache.has(text)) {                     // en i taget, så att repliker räknas fram i tur och ordning
    piperChain = piperChain.then(() => piper.predict(text)).catch(e => { console.warn(e); return null; });
    piperCache.set(text, piperChain);
  }
  if (piperCache.size > 40) piperCache.delete(piperCache.keys().next().value);
  return piperCache.get(text);
}
// ---------- Molnröst (OpenAI) via en egen Cloudflare Worker ----------
// Nyckeln ligger bara i workern (se tts-worker/). Adressen anges i js/config.js som TTS_URL,
// eller för test med ?tts=https://... i adressen. ?rost=system = webbläsarens röst, ?rost=piper = Piper.
// ?rostval=cedar väljer en annan OpenAI-röst (marin, cedar, coral, sage, ash, ballad, verse …).
const TTS_URL = (params.get("tts") || cfg.TTS_URL || "").replace(/\/$/, "");
const provider = (() => {
  const r = (params.get("rost") || "").toLowerCase();
  if (r === "system") return "system";
  if (r === "piper") return "piper";
  return TTS_URL ? "cloud" : "system";
})();
let cloudState = "redo", cloudFails = 0;
const cloudCache = new Map();
const cloudVoice = () => params.get("rostval") || plugin?.voice?.cloud || "marin";
function cloudWav(text) {
  if (cloudFails >= 3) return null;                // tjänsten svarar inte – använd reservrösten resten av kvällen
  if (!cloudCache.has(text)) {
    const url = `${TTS_URL}/tts?v=${encodeURIComponent(cloudVoice())}&t=${encodeURIComponent(text)}`;
    const ctrl = new AbortController(), to = setTimeout(() => ctrl.abort(), 25000);
    cloudCache.set(text, fetch(url, { signal: ctrl.signal })
      .then(r => { if (!r.ok) throw new Error("TTS " + r.status); return r.blob(); })
      .then(b => { cloudFails = 0; cloudState = "fungerar"; if (testMode) showVoice(); return b; })
      .catch(e => { console.warn("Molnrösten svarade inte", e); cloudFails++; cloudState = "fel (" + e.message + ")"; cloudCache.delete(text); if (testMode) showVoice(); return null; })
      .finally(() => clearTimeout(to)));
  }
  if (cloudCache.size > 60) cloudCache.delete(cloudCache.keys().next().value);
  return cloudCache.get(text);
}
const neuralWav = text => provider === "cloud" ? cloudWav(text) : provider === "piper" ? piperWav(text) : null;
let piperAudio = null;
function duck(vol) {
  document.querySelectorAll(".ytbox iframe").forEach(f => {
    try { f.contentWindow.postMessage(JSON.stringify({ event: "command", func: "setVolume", args: [vol] }), "*"); } catch { /* */ }
  });
  document.querySelectorAll(".ytbox audio, .ytbox video").forEach(a => { a.volume = vol / 100; });
}
let queue = [], speaking = false, hideT = null;
function say(text) {
  if (!text) return;
  queue.push(String(text));
  neuralWav(String(text));                         // börja ta fram ljudet direkt
  if (!speaking) next();
}
function next() {
  const text = queue.shift();
  if (!text) {
    speaking = false; figure.talk(false); duck(100);
    hideT = setTimeout(() => figure.bubble.classList.remove("on"), 2500); return;
  }
  speaking = true; clearTimeout(hideT); lastActivity = Date.now();
  figure.bubble.textContent = text; figure.bubble.classList.add("on");
  figure.talk(true); duck(25);
  let done = false;
  const finish = () => { if (done) return; done = true; setTimeout(next, 300); };
  const v = plugin.voice || {};
  const est = Math.min(12000, 1200 + text.length * 70);
  const wav = v.enabled !== false ? neuralWav(text) : null;
  if (wav) {
    const fail = setTimeout(finish, est + 8000);       // reserv om något hänger sig
    wav.then(blob => {
      if (done) return;
      if (!blob) { clearTimeout(fail); return speakSystem(text, v, est, finish); }
      const a = piperAudio = new Audio(URL.createObjectURL(blob));
      a.playbackRate = v.rate ?? 1;
      a.onloadedmetadata = () => { try { plugin.onSpeak?.(text, { rate: v.rate ?? 1, ms: (a.duration * 1000) / (v.rate ?? 1) }); } catch (e) { console.warn(e); } };
      a.onended = a.onerror = () => { clearTimeout(fail); URL.revokeObjectURL(a.src); finish(); };
      a.play().catch(() => { clearTimeout(fail); URL.revokeObjectURL(a.src); speakSystem(text, v, est, finish); });
    });
    return;
  }
  speakSystem(text, v, est, finish);
}
function speakSystem(text, v, est, finish) {
  try { plugin.onSpeak?.(text, { rate: v.rate ?? 1, ms: est - 1200 }); } catch (e) { console.warn(e); }
  if (v.enabled !== false && "speechSynthesis" in window) {
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = v.lang || "sv-SE"; if (voice) u.voice = voice;
      u.rate = v.rate ?? 1; u.pitch = v.pitch ?? 1;
      u.onend = finish; u.onerror = finish;
      speechSynthesis.speak(u);
    } catch { /* bara pratbubbla */ }
  }
  setTimeout(finish, est + 1500); // reserv om rösten saknas
}
function shutUp() { queue = []; try { speechSynthesis.cancel(); } catch { /* */ } try { piperAudio?.pause(); piperAudio?.onended?.(); } catch { /* */ } try { plugin?.onStop?.(); } catch { /* */ } }

// ---------- Från speltillstånd till händelser ----------
const plist = () => Object.values(players).filter(p => p && p.name);
function show(on) {
  document.body.classList.toggle("hasHost", on);
  document.body.classList.toggle("hasStudio", on && !!plugin.background?.image);
  figure.root.classList.toggle("hidden", !on);
  figure.bubble.classList.toggle("hidden", !on);
}
function onState(prev, st) {
  show(!!st.auto);
  if (!st.auto) { shutUp(); figure.bubble.classList.remove("on"); return; }
  const ph = st.phase, newQ = !prev || prev.qKey !== st.qKey, newPh = !prev || prev.phase !== ph;
  const tl = st.mode === "timeline", turn = tl && st.variant === "turn";
  const n = (st.qIndex ?? 0) + 1, total = st.total ?? st.count ?? null;
  if (ph === "lobby") return;
  if ((ph === "media" || ph === "question") && (newQ || newPh) && st.step !== "steal") {
    if (!newQ && prev?.phase === "media") return;          // samma fråga, bara svarsdelen startar
    if (prev?.phase === "lobby") emit("start", { players: plist().map(p => p.name) });
    if (tl) {
      emit("card", { n, total, clue: st.question?.text || "" });
      if (turn) emit("turn", { active: st.activeName });
    } else emit("question", { n, total, text: st.question?.text || "", options: st.question?.options || [] });
    return;
  }
  if (ph === "question" && st.step === "steal" && prev?.step !== "steal")
    return emit("steal", { stealer: st.stealerName, active: st.activeName });
  if (ph === "reveal" && newPh) {
    const r = st.reveal || {};
    if (turn) {
      emit(r.how === "steal" ? "turnSteal" : r.how === "active" ? "turnActive" : "turnNone", { year: r.year, got: r.got, active: st.activeName });
    } else if (tl) {
      const ok = st.okCount ?? 0, all = plist().length;
      emit(ok === 0 ? "tlNoneRight" : ok >= all ? "tlAllRight" : "tlSomeRight", { year: r.year, ok, all });
    } else {
      emit("qReveal", { answer: st.question?.options?.[st.correct] ?? "", lead: st.leaderboard?.[0]?.name || "ingen" });
    }
    if (st.winner) emit("winner", { name: st.winner });
    return;
  }
  if (ph === "final" && newPh) {
    const w = st.leaderboard?.[0]?.name;
    if (w && !prev?.winner) emit("winner", { name: w });
    emit("final", { winner: w || "", leaderboard: st.leaderboard || [] });
  }
}
function onPlayers() {
  const list = plist();
  if (state?.auto && state.phase === "lobby" && list.length > prevCount && prevCount >= 0)
    emit("hello", { name: list[list.length - 1].name, count: list.length });
  prevCount = list.length;
}

// ---------- Start ----------
(async () => {
  plugin = await loadPlugin(params.get("vard") || STANDARD);
  if (!plugin) return;
  figure = mountStage(plugin);
  if ("speechSynthesis" in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  startPiper();

  setInterval(() => {                                   // "fem sekunder kvar"
    if (!state?.auto || state.phase !== "question" || !state.startAt || warned === state.qKey) return;
    const left = state.startAt + state.duration * 1000 - serverNow();
    if (left < 5500 && left > 3000) { warned = state.qKey; emit("hurry", { seconds: 5 }); }
  }, 500);

  if (testMode) {                                       // tv.html?vardtest – klicka för att gå igenom alla händelser
    state = { auto: true }; show(true);
    const demo = [["start", {}], ["hello", { name: "Anna", count: 2 }], ["card", { n: 1, clue: "Första mobilen med kamera" }],
      ["turn", { active: "Anna" }], ["hurry", { seconds: 5 }], ["steal", { stealer: "Erik", active: "Anna" }],
      ["turnSteal", { year: 2000, got: "Erik", active: "Anna" }], ["tlSomeRight", { year: 1985, ok: 2, all: 4 }],
      ["question", { n: 3, text: "Vilken planet är störst?" }], ["qReveal", { answer: "Jupiter", lead: "Lisa" }],
      ["winner", { name: "Lisa" }], ["final", { winner: "Lisa" }]];
    Object.keys(plugin.gags || {}).forEach(g => demo.push(["gag", g]));   // tilläggets hyss kommer sist i demon
    let i = 0;
    document.addEventListener("pointerdown", () => {
      const [e, d] = demo[i++ % demo.length]; shutUp();
      if (e === "gag") { lastActivity = Date.now(); plugin.gags[d](); } else emit(e, d);
    });
    return;
  }
  if (!code) return;
  await auth.authStateReady();
  while (!auth.currentUser) await new Promise(r => setTimeout(r, 200));
  onValue(ref(db, `rooms/${code}/players`), s => { players = s.val() || {}; onPlayers(); });
  onValue(ref(db, `rooms/${code}/state`), s => { const prev = state; state = s.val(); if (state) onState(prev, state); });
})();
