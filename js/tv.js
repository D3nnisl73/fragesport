import { db, ref, onValue, signIn, serverNow, $, esc, roomFromUrl, joinUrl, qrSvg, COLORS, SHAPES } from "./common.js";
import { TTS_URL } from "./config.js?v=2";
import { FRASER, GAME_KEY, introText, introPoints } from "./fraser.js?v=1";
const gen = n => /[sxz]$/i.test(n || "") ? (n || "") : (n || "") + "s";   // genitiv: Dennis tur, Annas tur

// ---------- Uppläsning ----------
// Molnrösten (Microsoft Azure via egen Cloudflare Worker, se tts-worker/) används om TTS_URL är satt.
// Annars, eller om molnet inte svarar, används webbläsarens inbyggda svenska röst.
// iPad/iPhone kräver att ljudet startas av ett tryck på sidan första gången: det görs i lobbyn.
const CLOUD = (TTS_URL || "").replace(/\/$/, "");
const CLOUD_VOICES = { sofie: "Sofie", mattias: "Mattias", hillevi: "Hillevi" };
const cloudVoice = (() => { const v = (new URLSearchParams(location.search).get("rost") || "hillevi").toLowerCase(); return CLOUD_VOICES[v] ? v : "hillevi"; })();
const cloudHd = new URLSearchParams(location.search).get("hd") !== "0";   // HD-rösten (med känsla) om den finns, annars vanliga
// Röstläge per typ av fras: stämning (för HD-rösten) samt tonhöjd/tempo i procent (för vanliga rösten)
const MOOD = {
  welcome: ["happy", 4, 4], intro: ["encouraging", 2, 0], lead: ["curious", 2, 2], half: ["confident", 3, 2],
  blitz: ["excited", 7, 8], last: ["urgent", 5, 6], allRight: ["impressed", 6, 4], noneRight: ["surprised", 2, -3],
  fastest: ["amazed", 6, 6], newLeader: ["excited", 7, 6], climb: ["excited", 5, 5], tight: ["excited", 4, 5],
  okAll: ["impressed", 6, 4], okSome: ["happy", 5, 4], miss: ["disappointed", -5, -7], extra: ["excited", 6, 6],
  oneLeft: ["urgent", 4, 5], winner: ["ecstatic", 8, 4], turn: ["encouraging", 3, 2], round: ["happy", 4, 3]
};
let curKind = null;
const jit = () => Math.round(Math.random() * 4 - 2);
let cloudOk = !!CLOUD && new URLSearchParams(location.search).get("rost") !== "system", cloudFails = 0, cloudEl = null;
function cloudAudio() { if (!cloudEl) { cloudEl = new Audio(); cloudEl.preload = "auto"; } return cloudEl; }
function cloudSpeak(text, fallback) {
  const a = cloudAudio();
  let failed = false;
  const fail = () => { if (failed) return; failed = true; if (++cloudFails >= 2) { cloudOk = false; ttsNote = "Molnrösten svarar inte, använder iPadens röst"; } fallback(); };
  a.onerror = fail;
  a.onended = null;
  const md = MOOD[curKind] || ["", 0, 0]; curKind = null;
  a.src = `${CLOUD}/tts?v=${cloudVoice}&t=${encodeURIComponent(text)}${cloudHd ? "&hd=1" : ""}${md[0] ? "&m=" + md[0] : ""}&p=${md[1] + jit()}&r=${md[2] + jit()}`;
  const p = a.play(); if (p) p.then(() => { cloudFails = 0; }).catch(fail);
}
const TTS = "speechSynthesis" in window || !!CLOUD;
let ttsVoice = null, ttsPrimed = false, spokenKey = null, ttsNote = "", leaderId = null;
function pickTtsVoice() {
  const vs = TTS ? speechSynthesis.getVoices() : [];
  const sv = vs.filter(v => /^sv/i.test(v.lang));
  ttsVoice = sv.find(v => /alva|klara|premium|enhanced|natural/i.test(v.name)) || sv[0] || null;
}
if ("speechSynthesis" in window) { pickTtsVoice(); speechSynthesis.onvoiceschanged = pickTtsVoice; }
function utter(text, vol = 1) {
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "sv-SE"; if (ttsVoice) u.voice = ttsVoice; u.rate = 1; u.pitch = 1; u.volume = vol;
  return u;
}
// Måste köras direkt i ett tryck: ett riktigt (tyst) ord låser upp rösten på iPad/iPhone
function primeTts() {
  if (!TTS || ttsPrimed) return;
  ttsPrimed = true;
  try { if (!ttsVoice) pickTtsVoice(); speechSynthesis.resume(); speechSynthesis.speak(utter("hej", 0.01)); } catch { /* ignorera */ }
  try { if (CLOUD) { const a = cloudAudio(); a.src = SILENT; a.play().catch(() => {}); } } catch { /* ignorera */ }
  audioCtx();
  if (state?.phase === "lobby" && state.tts) { setTimeout(render, 50); greetAll(); }
}
let speakT = null;
function speak(text) {
  if (!TTS || !text) return;
  duck(text);
  if (cloudOk) { hush(); return cloudSpeak(text, () => sysSpeak(text)); }
  sysSpeak(text);
}
function sysSpeak(text) {
  if (!("speechSynthesis" in window)) return;
  try {
    clearTimeout(speakT);
    // Safari tappar ofta en mening som startas direkt efter cancel(): vänta en kort stund
    const busy = speechSynthesis.speaking || speechSynthesis.pending;
    if (busy) speechSynthesis.cancel();
    speakT = setTimeout(() => { try { if (!ttsVoice) pickTtsVoice(); speechSynthesis.resume(); speechSynthesis.speak(utter(text)); } catch { /* ignorera */ } }, busy ? 250 : 0);
  } catch { /* ignorera */ }
}
// Välkomstjingel (spelas med webbläsarens ljudmotor, ingen fil behövs)
let jctx = null;
function audioCtx() {
  try { jctx = jctx || new (window.AudioContext || window.webkitAudioContext)(); jctx.resume(); } catch { /* ignorera */ }
  return jctx;
}
function jingle() {
  const c = audioCtx(); if (!c) return;
  const t0 = c.currentTime + 0.05;
  [[523.25, 0], [659.25, .14], [783.99, .28], [1046.5, .42], [783.99, .62], [1046.5, .76]].forEach(([f, d], k) => {
    const o = c.createOscillator(), g = c.createGain();
    o.type = k > 3 ? "sine" : "triangle"; o.frequency.value = f;
    const len = k === 5 ? .6 : .22;
    g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.22, t0 + d + .02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + len);
    o.connect(g).connect(c.destination); o.start(t0 + d); o.stop(t0 + d + len + .05);
  });
}
// Roliga välkomstfraser ({n} = namnet). Slumpas, och samma fras kommer inte två gånger i rad.
const ONE = [
  "Välkommen {n}! Nu blir det tuffare för alla andra.",
  "Där kom {n}! Hoppas du har pluggat.",
  "{n} är på plats. Lycka till, du kommer att behöva det!",
  "Varmt välkommen {n}. Det är bara på skoj. Nästan.",
  "Ett stort välkommen till {n}! Ryktet säger att du är svår att slå.",
  "{n} har anslutit. Nu börjar det likna något!",
  "Välkommen {n}! Ta en tugga pepparkaka och håll i dig.",
  "Applåder för {n}! Kvällens mörka häst, kanske?",
  "Hej {n}! Snabba fingrar vinner, kom ihåg det."
];
const MANY = [
  "Välkomna {n}! Nu blir det trångt i toppen.",
  "Där kom {n}! Fler som vill förlora?",
  "Hej och välkomna {n}. Det här kommer att bli jämnt!"
];
let lastLine = "";
function pickLine(list, n) {
  let l; do { l = list[Math.floor(Math.random() * list.length)]; } while (list.length > 1 && l === lastLine);
  lastLine = l;
  return l.replace("{n}", n);
}
function welcomeAll(n) {
  const lead = leaderId && players[leaderId]?.name;
  return `Välkomna till kvällens spel! Ikväll spelar ${andList(n)}.` +
    (lead ? ` Kvällens spelledare är ${lead}, så var snälla mot ${lead}.` : "") +
    (n.length > 1 ? " Må den snabbaste vinna!" : " Fler får gärna ansluta!");
}
// Hälsar spelarna välkomna med jingel och namn (bara i lobbyn och när uppläsning är på)
const welcomed = new Set();
let greetQ = [], greetT = null, greetAllFlag = false;
function greet(names, all = false) {
  if (!TTS || !state?.tts || !ttsPrimed || !names.length) return;
  greetQ = [...new Set([...greetQ, ...names])];
  greetAllFlag = greetAllFlag || all;
  clearTimeout(greetT);
  greetT = setTimeout(() => {              // samla ihop spelare som går med nästan samtidigt
    const n = greetQ; greetQ = []; all = greetAllFlag; greetAllFlag = false;
    jingle();
    const txt = all ? welcomeAll(n) : n.length === 1 ? pickLine(FRASER[gk()]?.welcome || ONE, n[0]) : pickLine(MANY, andList(n));
    setTimeout(() => { curKind = all ? "intro" : "welcome"; speak(txt); }, 1300);
  }, all ? 0 : 700);
}
function greetAll() {
  const ents = Object.entries(players).filter(([, p]) => p && p.name);
  ents.forEach(([id]) => welcomed.add(id));
  greet(ents.map(([, p]) => p.name), true);
}
function testVoice() {
  if (!TTS) return;
  ttsPrimed = true;
  audioCtx();
  try { new Audio(SILENT).play().catch(() => {}); } catch { /* ignorera */ }
  const hello = "Hej! Så här låter frågorna i kväll.";
  if (cloudOk) {
    const a = cloudAudio(); a.src = SILENT; a.play().catch(() => {});   // låser upp ljudspelaren i trycket
    setTimeout(() => speak(hello), 150);
    ttsNote = `Röst: ${CLOUD_VOICES[cloudVoice]}${cloudHd ? " HD" : ""} (molnet)`;
  } else {
    try { if (!ttsVoice) pickTtsVoice(); speechSynthesis.cancel(); speechSynthesis.resume(); speechSynthesis.speak(utter(hello)); } catch { /* ignorera */ }
    ttsNote = ttsVoice ? `Röst: ${ttsVoice.name}` : `Ingen svensk röst hittades (${speechSynthesis.getVoices().length} röster totalt)`;
  }
  if (state?.phase === "lobby" && Object.values(players).some(p => p?.name)) setTimeout(greetAll, 3500);
  Object.keys(players).forEach(id => welcomed.add(id));   // hälsas samlat strax efter testmeningen
  setSound(true);
  const i = document.getElementById("ttsInfo"); if (i) i.textContent = ttsNote;
}
// Sänk musiken medan rösten pratar
let duckT = null;
function setYtVol(v) { try { yt.p?.setVolume?.(v); } catch { /* ignorera */ } try { media.yt?.setVolume?.(v); } catch { /* ignorera */ } }
function duck(text) {
  clearTimeout(duckT); setYtVol(25);
  duckT = setTimeout(() => setYtVol(100), 1500 + text.length * 75);
}
function hush() {
  clearTimeout(speakT);
  if (cloudEl && !cloudEl.paused) try { cloudEl.pause(); } catch { /* ignorera */ }
  if ("speechSynthesis" in window && (speechSynthesis.speaking || speechSynthesis.pending)) try { speechSynthesis.cancel(); } catch { /* ignorera */ }
}
// ---------- Fraser under spelet ----------
const gk = () => GAME_KEY[state?.game] || (isTL() ? "handelser" : "quiz");
const lastPicked = {};
function line(kind, vars = {}) {
  const list = FRASER[gk()]?.[kind] || FRASER.quiz[kind];
  if (!list?.length) return "";
  let l; do { l = list[Math.floor(Math.random() * list.length)]; } while (list.length > 1 && l === lastPicked[kind]);
  lastPicked[kind] = l; curKind = kind;
  return l.replace(/\{n\}/g, vars.n ?? "").replace(/\{t\}/g, vars.t ?? "").replace(/\{m\}/g, vars.m ?? "");
}
let saidKey = null;
function sayOnce(key, text) { if (!state?.tts || !text || saidKey === key) return; saidKey = key; speak(text); }
const secs = ms => (ms / 1000).toFixed(1).replace(".", ",");
const oneLeftSaid = new Set();
// Kommentar efter svar, på topplistan och i slutet
function commentate(ph) {
  if (!state?.tts) return;
  const k = `${ph}:${state.qKey || ""}:${state.step || ""}`;
  const lb = state.leaderboard || [];
  if (ph === "final") {
    curKind = "round";
    if (state.night && state.nightBoard && !state.nightFinal) return sayOnce(k, `${state.night.name} är klar. Rundan vann ${lb[0]?.name || ""}.` + (state.night.next ? ` Nästa runda: ${state.night.next}!` : ""));
    curKind = "winner";
    if (lb[0]) sayOnce(k, state.nightFinal ? `Och kvällens stora vinnare är ${lb[0].name}! Grattis, och tack alla för en rolig spelkväll!` : line("winner", { n: lb[0].name }));
    return;
  }
  if (!isTL()) {
    if (ph === "reveal") {
      const counts = state.counts || [], right = counts[state.correct] || 0, all = counts.reduce((a, b) => a + (b || 0), 0);
      const nP = Object.values(players).filter(p => p?.name).length;
      if (all >= 2 && right === all && all >= nP) return sayOnce(k, line("allRight"));
      if (all >= 1 && right === 0) return sayOnce(k, line("noneRight"));
      const f = Object.values(players).find(p => p?.last?.q === state.qKey && p.last.fastest && p.last.correct);
      if (f && Math.random() < .5) return sayOnce(k, line("fastest", { n: f.name, t: secs(f.last.ms) }));
      return;
    }
    if (ph === "leaderboard" && lb.length > 1) {
      const top = lb[0];
      if (top.prev && top.prev !== 1 && top.rank === 1) return sayOnce(k, line("newLeader", { n: top.name }));
      const c = lb.find(r => r.prev && r.prev - r.rank >= 2);
      if (c) return sayOnce(k, line("climb", { n: c.name, m: c.prev - c.rank }));
      if (lb[1] && top.score - lb[1].score < 300 && Math.random() < .6) return sayOnce(k, line("tight"));
    }
    return;
  }
  if (ph === "reveal" && !state.step && !state.winner) {
    const r = state.reveal || {};
    let txt;
    if (isTurn()) txt = r.extra && gk() === "ljud" ? line("extra", { n: r.got || state.activeName }) : r.gotId ? line("okSome") : line("miss");
    else txt = state.answered >= 2 && state.okCount === state.answered ? line("okAll") : state.okCount > 0 ? line("okSome") : line("miss");
    const near = lb.find(p => p.score === (state.target || 0) - 1 && !oneLeftSaid.has(p.id || p.name));
    if (near) { oneLeftSaid.add(near.id || near.name); txt += " " + line("oneLeft", { n: near.name }); }
    sayOnce(k, txt);
  }
}
const andList = a => a.length < 2 ? (a[0] || "") : a.slice(0, -1).join(", ") + " och " + a[a.length - 1];
const orList = a => a.length < 2 ? (a[0] || "") : a.slice(0, -1).join(", ") + " eller " + a[a.length - 1];
function readQuestion() {
  if (!state?.tts || !state.question || state.step) return;
  const k = `${state.qKey}:${state.replay || 0}`;
  if (spokenKey === k) return;
  spokenKey = k;
  const q = state.question;
  if (isTL()) {
    const turn = isTurn() && state.activeName ? line("turn", { n: state.activeName }) + " " : "";
    if (!q.media && q.text) speak(turn + (turn || Math.random() < .35 ? "" : line("lead") + " ") + q.text);   // Händelser: läs händelsen
    else if (turn) speak(turn.trim());                                                                     // låtar/ljud: bara vems tur
    return;
  }
  curKind = null;
  const i = state.qIndex ?? 0, n = state.total || 0;
  const pre = i === n - 1 && n > 1 ? line("last") : state.blitz && i === n - 3 ? line("blitz")
    : n >= 6 && i === Math.floor(n / 2) ? line("half") : i > 0 && Math.random() < .3 ? line("lead") : "";
  const t = String(q.text).trim();
  speak((pre ? pre + " " : "") + t + (q.options?.length ? (/[?.!]$/.test(t) ? " " : ". ") + orList(q.options) + "?" : ""));
}

const main = $("#main");
let code = roomFromUrl(), state = null, players = {}, answered = 0, ansIds = new Set(), tick = null, ansUnsub = null;
// Varje spelare får en fast färg utifrån sitt id, samma på TV:n, värdsidan och mobilen
const PCOL = ["#f5b301", "#22d3ee", "#f472b6", "#4ade80", "#a78bfa", "#fb923c", "#60a5fa", "#f87171"];
const pcol = id => players?.[id]?.c != null ? PCOL[players[id].c % PCOL.length] : (() => { let h = 2166136261; for (const c of String(id || "")) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return PCOL[((h >>> 0) >>> 7) % PCOL.length]; })();
const av = (id, name, cls = "pav") => `<i class="${cls}" style="--pc:${pcol(id)}">${esc((name || "?").trim().slice(0, 1).toUpperCase())}</i>`;
let media = { key: null, el: null, yt: null, av: null, replayAtQ: 0 };

// ---------- Ljudspärr (webbläsare kräver ett klick för ljud) ----------
let gateResolve = null;
// viaYt: ljudet sitter i YouTube-spelaren. På iPad/iPhone räknas bara ett tryck direkt i spelaren,
// så då visas spelaren i rutan (med låtens bild och titel dold) och man trycker på ▶ i den.
let gateWatch = null;
function needSound(retry, viaYt = false) {
  soundOk = false;
  clearTimeout(gateWatch);
  // Hörs låten fortfarande inte efter en stund: prova reservklippet, annars be värden hoppa över
  if (viaYt) gateWatch = setTimeout(() => {
    const g = $("#soundGate");
    if (g.classList.contains("hidden") || !g.classList.contains("ytgate") || !yt.key || media.key !== yt.key) return;
    if (yt.idx < yt.ids.length - 1) { yt.idx++; ytLoad(); return needSound(retry, true); }
    g.classList.add("hidden"); g.classList.remove("ytgate"); gateResolve = null; placeYt();
    ytError({ data: -1 });
  }, 15000);
  const g = $("#soundGate");
  g.classList.toggle("ytgate", viaYt);
  g.classList.remove("hidden");
  gateResolve = retry;
  placeYt();
}
function closeGate() {
  clearTimeout(gateWatch);
  const g = $("#soundGate");
  if (g.classList.contains("hidden")) return;
  g.classList.add("hidden"); g.classList.remove("ytgate");
  gateResolve = null;
  setSound(true);
  placeYt();
}
$("#soundBtn").onclick = () => unlockSound();

// Ljudkontroll: provar tyst ljud direkt. Är ljud spärrat visas en tydlig uppmaning redan i lobbyn,
// och ett klick eller en knapptryckning (även fjärrkontrollens OK) var som helst låser upp det.
function silentUrl() {
  const n = 800, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
  const w = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, "data"); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}
const SILENT = silentUrl();
let soundOk = null, actx = null;
function beep() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    actx.resume();
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = 660; g.gain.setValueAtTime(0.25, actx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 0.6);
    o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.6);
  } catch { /* ignorera */ }
}
function setSound(ok) {
  if (soundOk === ok) return;
  soundOk = ok;
  if (code && state?.phase === "lobby") render();
}
function probeSound() {
  try { const a = new Audio(SILENT); a.play().then(() => setSound(true), () => setSound(false)); } catch { setSound(false); }
}
function unlockSound(e) {
  if (e?.target?.id === "ttsBtn") return;
  primeTts();
  if (e?.target?.id === "beepBtn") return;
  const wasOff = soundOk !== true;
  if ($("#soundGate").classList.contains("ytgate")) {        // gäller YouTube: försök, men stäng först när låten hörs
    try { new Audio(SILENT).play().catch(() => {}); } catch { /* ignorera */ }
    const r = gateResolve; r && r();
    return;
  }
  try { new Audio(SILENT).play().catch(() => {}); } catch { /* ignorera */ }
  if (wasOff && e) beep();
  $("#soundGate").classList.add("hidden");
  const r = gateResolve; gateResolve = null; r && r();
  try { media.yt?.unMute?.(); media.yt?.setVolume?.(100); } catch { /* ignorera */ }
  setSound(true);
}
document.addEventListener("pointerdown", unlockSound, true);
document.addEventListener("keydown", unlockSound, true);
probeSound();
function soundBox() {
  if (soundOk === false) return `<div class="soundwarn">🔈 <b>Slå på ljudet</b> – tryck en gång var som helst på TV-bilden (eller OK på fjärrkontrollen).</div>`;
  if (soundOk === true) return `<div class="soundon">🔊 Ljudet är på <button class="ghost" id="beepBtn" style="font-size:2vh;padding:.6vh 1.6vh">Testa ljudet</button></div>`;
  return "";
}

// ---------- YouTube ----------
let ytReady;
function loadYT() {
  if (!ytReady) ytReady = new Promise(res => {
    window.onYouTubeIframeAPIReady = res;
    const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; document.head.append(s);
  });
  return ytReady;
}

// En enda YouTube-spelare för hela spelet. Den skapas en gång och byter bara klipp mellan korten,
// så att webbläsaren inte stänger av ljudet för varje ny fråga (nya spelare startar ofta tysta).
// Spelaren ligger i en egen ruta över sidan: nästan osynlig i ett hörn, eller över mediarutan när videon ska synas.
const yt = { p: null, ready: null, key: null, m: null, ids: [], idx: 0 };
// Klipp som inte gått att spela på den här TV:n sparas, så att reservklippet provas direkt nästa gång
const badYt = (() => { try { return new Set(JSON.parse(localStorage.getItem("quiz.badyt") || "[]")); } catch { return new Set(); } })();
function markBad(id) { if (!id || badYt.has(id)) return; badYt.add(id); try { localStorage.setItem("quiz.badyt", JSON.stringify([...badYt].slice(-300))); } catch { /* ignorera */ } }
function nextAlt(key) {   // byt till nästa klipp; false om inga finns kvar
  if (!yt.key || yt.key !== key || yt.idx >= yt.ids.length - 1) return false;
  markBad(yt.ids[yt.idx]); yt.idx++; ytLoad();
  setTimeout(() => checkYtPlaying(key), 1500);
  return true;
}
// Ljudstart i lobbyn: en testfilm (Big Buck Bunny) som man trycker igång en gång. Efter det får
// samma YouTube-spelare spela alla låtar med ljud, även på iPad.
const TESTCLIP = "aqz-KE-bpKQ";
let ytOk = false, testCued = false;
const lobbySoundStep = () => state?.phase === "lobby" && state.yt && !ytOk;
function ytUnlocked() {
  if (ytOk) return;
  ytOk = true; setSound(true);
  if (state?.phase === "lobby") { setTimeout(() => { try { yt.p.stopVideo(); } catch { /* ignorera */ } }, 2500); render(); }
}
function ytPlayer() {
  if (yt.ready) return yt.ready;
  const host = document.createElement("div");
  host.id = "ythost"; host.className = "parked"; host.innerHTML = '<div id="ytframe"></div>';
  document.body.append(host);
  yt.ready = loadYT().then(() => new Promise(res => {
    yt.p = new YT.Player("ytframe", {
      width: "100%", height: "100%",
      playerVars: { autoplay: 1, controls: 1, rel: 0, playsinline: 1, modestbranding: 1, iv_load_policy: 3, disablekb: 1 },
      events: {
        onReady: () => { res(yt.p); cueTest(); }, onError: ytError,
        // Spelar låten med ljud efter ett tryck i spelaren: stäng ljudrutan
        onStateChange: e => { if (e.data === 1) { try { if (!yt.p.isMuted()) { ytUnlocked(); closeGate(); } else { yt.p.unMute(); yt.p.setVolume(100); setTimeout(() => { try { if (!yt.p.isMuted()) { ytUnlocked(); closeGate(); } } catch { /* ignorera */ } }, 300); } } catch { /* ignorera */ } } }
      }
    });
  }));
  return yt.ready;
}
function cueTest() {
  if (!yt.p || testCued || !lobbySoundStep()) return;
  testCued = true;
  try { yt.p.cueVideoById({ videoId: TESTCLIP, startSeconds: 30 }); } catch { /* ignorera */ }
  placeYt();
}
function ytLoad() {
  const m = yt.m;
  try {
    yt.p.loadVideoById({ videoId: yt.ids[yt.idx], startSeconds: m.start || 0, endSeconds: m.end || undefined });
    yt.p.unMute(); yt.p.setVolume(100);
  } catch { /* ignorera */ }
}
function ytError(e) {
  if (!yt.key || media.key !== yt.key) return;
  // alt = reservklipp: spärrar YouTube inbäddning (fel 101/150) eller saknas klippet provas nästa
  if ([2, 5, 100, 101, 150].includes(e.data)) { markBad(yt.ids[yt.idx]); if (yt.idx < yt.ids.length - 1) { yt.idx++; ytLoad(); setTimeout(() => checkYtPlaying(yt.key), 1500); return; } }
  const note = document.createElement("div");
  note.className = "ytblocked";
  note.innerHTML = `🚫 YouTube låter inte låten spelas här<br><small>Tryck "Hoppa över låten ⏭" på värdsidan</small>`;
  document.querySelectorAll(".ytblocked").forEach(n => n.remove());
  document.body.append(note);
}
function placeYt() {
  const host = document.getElementById("ythost"); if (!host) return;
  const g = document.getElementById("soundGate"), gs = document.getElementById("gateSlot");
  let mask = document.getElementById("gateMask");
  if (g && gs && !g.classList.contains("hidden") && g.classList.contains("ytgate")) {
    const r = gs.getBoundingClientRect(), box = { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" };
    host.className = "gate";
    Object.assign(host.style, box);
    if (!mask) { mask = document.createElement("div"); mask.id = "gateMask"; document.body.append(mask); }
    Object.assign(mask.style, box, { display: "block" });
    return;
  }
  if (mask) mask.style.display = "none";
  const ls = lobbySoundStep() ? document.getElementById("lobbySlot") : null;
  if (ls) {
    const r = ls.getBoundingClientRect();
    host.className = "gate";
    Object.assign(host.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    return;
  }
  const slot = media.ytShow && yt.key && media.key === yt.key ? media.el?.querySelector(".ytslot") : null;
  const r = slot && slot.isConnected && !ms.classList.contains("away") && !qv.classList.contains("hidden") ? slot.getBoundingClientRect() : null;
  if (r && r.width > 10 && r.height > 10) {
    host.className = "shown";
    Object.assign(host.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
  } else if (host.className !== "parked") {
    host.className = "parked"; host.removeAttribute("style");
  }
}
window.addEventListener("resize", placeYt);
setInterval(placeYt, 500);

function destroyMedia() {
  try { if (yt.key) yt.p?.stopVideo(); } catch { /* ignorera */ }
  yt.key = null;
  try { media.av?.pause(); } catch { /* ignorera */ }
  media.el?.remove();
  document.querySelectorAll(".ytblocked").forEach(n => n.remove());
  media = { key: null, el: null, yt: null, av: null, replayAtQ: media.replayAtQ };
  placeYt();
}

// Skapar (eller behåller) mediarutan för aktuell fråga
function ensureMedia(m, key) {
  if (media.key === key && media.el) return media.el;
  destroyMedia();
  media.key = key;
  const box = document.createElement("div");
  box.className = "mediawrap";
  if (m.type === "image") {
    box.innerHTML = `<img src="${esc(m.src)}" alt="">`;
  } else if (m.type === "youtube") {
    box.innerHTML = `<div class="ytbox"><div class="ytslot"></div>${m.hide ? '<div class="cover"><span>🎵</span></div>' : ""}</div>`;
    media.ytShow = !m.hide;
    ytPlayer().then(p => {
      if (media.key !== key) return;
      const all = [].concat(m.id || [], m.alt || []);
      yt.key = key; yt.m = m; yt.ids = [...all.filter(i => !badYt.has(i)), ...all.filter(i => badYt.has(i))]; yt.idx = 0;
      media.yt = p;
      ytLoad(); placeYt();
      setTimeout(() => checkYtPlaying(key), 1500);
    });
  } else if (m.type === "audio" || m.type === "video") {
    const tag = m.type === "audio" ? "audio" : "video";
    box.innerHTML = `<div class="ytbox" style="background:#000"><${tag} playsinline preload="auto" src="${esc(m.src)}${m.start || m.end ? `#t=${m.start || 0}${m.end ? "," + m.end : ""}` : ""}" style="width:100%;height:100%;object-fit:contain"></${tag}>${m.hide || m.type === "audio" ? '<div class="cover"><span>🎵</span></div>' : ""}</div>`;
    media.av = box.querySelector(tag);
    playAv();
  }
  media.el = box;
  return box;
}
// Kontrollerar att låten verkligen hörs. Klippet får några sekunder på sig att buffra, och spelaren
// försöker själv slå på ljudet och starta om. Först om inget av det hjälper visas "Klicka för att aktivera ljud".
function checkYtPlaying(key, n = 0, lastT = -1, still = 0) {
  if (media.key !== key || !media.yt?.getPlayerState) return;
  const p = media.yt;
  let st = -1, muted = false, t = 0;
  try { st = p.getPlayerState(); muted = p.isMuted(); t = p.getCurrentTime() || 0; } catch { /* ignorera */ }
  if (st === 0 || document.querySelector(".ytblocked")) return;      // slut eller spärrat klipp
  if (st === 1 && !muted) {                                           // spelar med ljud: kolla att tiden går framåt
    still = Math.abs(t - lastT) < 0.05 ? still + 1 : 0;
    if (still >= 4 && nextAlt(key)) return;                           // står still i 4 s: prova reservklippet
    if (n < 12) setTimeout(() => checkYtPlaying(key, n + 1, t, still), 1000);
    return;
  }
  // Ljudet är redan upplåst i kvällens spel men klippet kommer inte igång: troligen ett trasigt klipp, byt direkt
  if (ytOk && !muted && n >= 6 && st !== 3 && nextAlt(key)) return;
  if (ytOk && !muted && n >= 10 && nextAlt(key)) return;
  try {
    if (muted) { p.unMute(); p.setVolume(100); }
    if (st !== 1 && st !== 3 && n % 2 === 1) p.playVideo();           // varken spelar eller buffrar
  } catch { /* ignorera */ }
  if (n < 10) return setTimeout(() => checkYtPlaying(key, n + 1, t, 0), 800);
  needSound(() => { try { p.unMute(); p.setVolume(100); p.playVideo(); } catch { /* ignorera */ } }, true);
}
function playAv() {
  const m = state?.question?.media; const av = media.av; if (!av) return;
  av.currentTime = m?.start || 0;
  av.play().catch(() => needSound(() => av.play()));
  if (m?.end) {
    const stop = () => { if (av.currentTime >= m.end) { av.pause(); av.removeEventListener("timeupdate", stop); } };
    av.addEventListener("timeupdate", stop);
  }
}
function replayMedia() {
  const m = state?.question?.media; if (!m) return;
  if (media.yt?.seekTo) { media.yt.seekTo(m.start || 0, true); media.yt.playVideo(); }
  else if (media.av) playAv();
}

// ---------- Start ----------
(async () => {
  await signIn();
  if (!code) {
    useQ(false); ov.innerHTML = `<div class="center"><div class="panel stack" style="max-width:600px;margin:0 auto">
      <h2>Ange spelkoden</h2><input id="c" maxlength="4" style="text-align:center;font-size:5vh;text-transform:uppercase">
      <button id="go">Visa spelet</button></div></div>`;
    $("#go").onclick = () => { location.search = "?r=" + $("#c").value.toUpperCase(); };
    return;
  }
  onValue(ref(db, `rooms/${code}/meta`), s => {
    if (!s.exists()) { destroyMedia(); useQ(false); ov.innerHTML = `<div class="center"><div class="huge">🏁</div><div class="big">Spelet ${esc(code)} finns inte (längre).</div></div>`; return; }
    $("#title").textContent = "· " + (s.val().title || "");
  });
  onValue(ref(db, `rooms/${code}/leader`), s => { leaderId = s.val(); });
  onValue(ref(db, `rooms/${code}/players`), s => { players = s.val() || {}; if (!state || state.phase === "lobby") render(); else { updateCounts(); refreshBoard(); } });
  let lastReplay = 0;
  onValue(ref(db, `rooms/${code}/state`), s => {
    const prev = state; state = s.val();
    if (!state) return;
    const sameQ = prev && prev.qKey === state.qKey;
    if (sameQ && (state.replay || 0) > lastReplay) { lastReplay = state.replay; if (media.el) replayMedia(); }
    if (!sameQ) { lastReplay = state.replay || 0; media.replayAtQ = lastReplay; }
    if (prev && prev.phase === state.phase && sameQ && state.phase !== "question" && !!prev.intro === !!state.intro) return;
    render();
  });
})().catch(e => { useQ(false); ov.innerHTML = `<div class="center"><div class="big">⚠️ Kunde inte ansluta</div><p class="muted">${esc(e.message)}</p></div>`; });

const isTL = () => state?.mode === "timeline";
const yr = c => c.a ? `${Math.floor(c.y / 10) * 10}-talet` : String(c.y);
const ryr = r => r.year == null ? "" : r.approx ? `${Math.floor(r.year / 10) * 10}-talet` : String(r.year);
const CATC = ["#e5484d", "#f5b301", "#e05fae", "#3e7bfa", "#2fb36b", "#7c5cff"];
// Tidslinje: TV:n visar en sammanställning (spelare och årtal) i stället för bild/video
document.head.insertAdjacentHTML("beforeend", `<style>
#ms.away { position: fixed !important; right: 0; bottom: 0; width: 220px; height: 220px; opacity: .01; pointer-events: none; overflow: hidden; }
#ythost { position: fixed; z-index: 3; pointer-events: none; overflow: hidden; background: #000; border-radius: 1.6vh; }
#ythost.gate { z-index: 11; pointer-events: auto; border-radius: 1.6vh; box-shadow: 0 0 0 .4vh #fff; }
#soundGate:not(.ytgate) #ytgateBox, #soundGate.ytgate #soundBtn, #soundGate.ytgate .gatehint { display: none; }
#gateSlot { width: 48vh; height: 27vh; margin: 2vh auto; position: relative; }
#gateMask { position: fixed; z-index: 12; pointer-events: none; border-radius: 1.6vh; background: radial-gradient(circle at 50% 50%, transparent 0 9vh, #0b0f1a 9.3vh); }
.soundstep { margin-top: 3vh; padding: 2vh; border-radius: 2vh; background: rgba(124,92,255,.18); border: .3vh solid #7c5cff; display: flex; flex-direction: column; gap: 1vh; align-items: center; }
#lobbySlot { width: 48vh; height: 27vh; border-radius: 1.6vh; background: #000; }
.soundok { margin-top: 3vh; padding: 1.6vh 2vh; border-radius: 2vh; background: rgba(34,197,94,.18); border: .3vh solid #22c55e; font-size: 3vh; font-weight: 800; }
#ythost.parked { left: auto; top: auto; right: 0; bottom: 0; width: 220px; height: 220px; opacity: .01; }
#ythost iframe { width: 100%; height: 100%; border: 0; }
.ytslot { width: 100%; height: 100%; background: #000; }
.ytbox:has(> .cover) > iframe { position: absolute !important; left: 0 !important; top: 0; width: 100% !important; height: 100% !important; opacity: .01; pointer-events: none; }
.ytblocked { position: fixed; left: 50%; bottom: 4vh; transform: translateX(-50%); z-index: 50; padding: 2vh 4vh; border-radius: 2vh; background: rgba(127,29,29,.92); border: 2px solid #f87171; font-size: 3vh; font-weight: 800; text-align: center; line-height: 1.35; }
.intro { max-width: 70vw; margin: 6vh auto 0; text-align: center; }
.intro h1 { font-size: 9vh; margin: 1vh 0 2vh; }
.intro .ihow { font-size: 3vh; color: var(--muted); text-transform: uppercase; letter-spacing: .3vh; margin-bottom: 2vh; }
.intro ul { list-style: none; padding: 0; margin: 0 auto 4vh; display: grid; gap: 1.6vh; text-align: left; width: fit-content; }
.intro li { font-size: 4vh; padding: 1.4vh 3vh; border-radius: 2vh; background: var(--panel2); }
.intro li::before { content: "✓"; color: #4ade80; font-weight: 900; margin-right: 2vh; }
.intro .muted { font-size: 2.6vh; }
.ttsline { margin-top: 1.6vh; font-size: 2.6vh; color: var(--muted); display: flex; align-items: center; gap: 1.6vh; flex-wrap: wrap; }
.ttsline button { font-size: 2.4vh; padding: .8vh 2vh; }
.ytblocked small { font-size: 2.2vh; font-weight: 600; opacity: .85; }
.tlb { display: flex; flex-direction: column; gap: 1.2vh; max-width: 150vh; width: 100%; margin: 0 auto; }
.tlr { display: grid; grid-template-columns: 26vh 1fr 14vh; align-items: center; gap: 2vh; background: var(--panel2); border: 1px solid var(--line); border-radius: 1.6vh; padding: 1.2vh 2vh; }
.tlr.on { border-color: var(--accent2); box-shadow: 0 0 0 .4vh var(--accent2) inset; }
.tlr .n { font-size: 3.2vh; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tlr .y { display: flex; flex-wrap: wrap; gap: .8vh; }
.tlr .y span { background: #0e1322; border: 1px solid var(--line); border-radius: 1vh; padding: .4vh 1.2vh; font-size: 2.8vh; font-weight: 800; color: var(--accent2); }
.tlr .y span.new { background: var(--good); border-color: var(--good); color: #fff; }
.tlr .s { font-size: 3vh; font-weight: 900; text-align: right; }
.tlr .s small { font-size: 2.2vh; color: var(--muted); }
.wheelbox { position: relative; width: 64vh; height: 64vh; margin: 2vh auto 0; }
.wheel { width: 100%; height: 100%; border-radius: 50%; border: .8vh solid #fff; box-shadow: 0 0 6vh rgba(124,92,255,.5); position: relative; transition: transform 5s cubic-bezier(.12,.75,.15,1); }
.wheel .lb { position: absolute; left: 50%; top: 50%; width: 0; height: 0; }
.wheel .lb span { position: absolute; display: flex; flex-direction: column; align-items: center; gap: .3vh; text-align: center; font-size: 2.6vh; line-height: 1.15; font-weight: 900; text-shadow: 0 .3vh .6vh rgba(0,0,0,.7); overflow-wrap: break-word; hyphens: auto; }
.wheel .lb i { font-style: normal; font-size: 4.6vh; line-height: 1; }
.wheelptr { position: absolute; left: 50%; top: -3vh; transform: translateX(-50%); font-size: 7vh; z-index: 2; filter: drop-shadow(0 .4vh .6vh #000); }
.catpick { display: grid; grid-template-columns: 1fr 1fr; gap: 2vh; max-width: 120vh; margin: 4vh auto 0; }
.catpick div { padding: 5vh 2vh; border-radius: 2vh; font-size: 4.5vh; font-weight: 900; text-align: center; }
.tv header { font-size: 3vh; }
.soundwarn { background: rgba(124,92,255,.16); border: 2px solid #7c5cff; animation: none; }
.soundon { display: inline-flex; align-items: center; gap: 1.6vh; margin-top: 3vh; padding: 1.2vh 2.4vh; border-radius: 99vh; background: rgba(34,197,94,.14); border: 1px solid rgba(34,197,94,.5); font-size: 2.6vh; }
.pav { display: inline-grid; place-items: center; flex: none; width: 6vh; height: 6vh; border-radius: 50%; background: var(--pc); color: #0b0f1a; font-style: normal; font-weight: 900; font-size: 2.8vh; }
.lobby2 { display: grid; grid-template-columns: auto 1fr; gap: 5vw; align-items: center; flex: 1; }
.joinp { display: flex; flex-direction: column; align-items: center; gap: 1.2vh; padding: 3vh 3.5vh; border-radius: 3vh; background: rgba(20,26,42,.85); border: 1px solid var(--line); text-align: center; font-size: 2.8vh; }
.joinp .qrbox { width: 34vh; height: 34vh; }
.joinp .code { font-size: 11vh; }
.who h1 { font-size: 7vh; margin: 0 0 1vh; }
.who .names { gap: 1.6vh; }
.who .names .pchip { display: inline-flex; align-items: center; gap: 1.4vh; padding: .8vh 2.8vh .8vh .8vh; border-radius: 99vh; background: rgba(20,26,42,.9); border: .3vh solid var(--pc); font-size: 3.4vh; font-weight: 800; animation: none; }
.who .names .pchip.pop { animation: pop .45s cubic-bezier(.2,1.4,.4,1) both; }
.who .names .pchip.wait { border: .3vh dashed #3a4566; color: var(--muted); font-weight: 600; padding: 1.6vh 2.8vh; font-size: 2.8vh; }
#qv.nm #ms { display: none !important; }
#qv.nm .qtext { flex: 1; display: flex; flex-direction: column; justify-content: center; align-items: center; font-size: 6.4vh; line-height: 1.15; }
.opt { padding: 3.6vh; font-size: 4.2vh; border-radius: 2.4vh; box-shadow: 0 .8vh 0 rgba(0,0,0,.28); }
.qrow { display: flex; align-items: center; gap: 3vh; margin: 2vh 0; }
.qrow .ring { width: 15vh; height: 15vh; }
.qrow .ring .n { font-size: 6.4vh; }
.qrow .ansb { margin-left: auto; display: flex; flex-direction: column; align-items: flex-end; gap: 1vh; font-size: 2.6vh; color: var(--muted); }
.qrow .ansb b { font-size: 6vh; color: var(--text); line-height: 1; }
.avs { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: .8vh; max-width: 60vh; }
.avs .pav { width: 4.6vh; height: 4.6vh; font-size: 2.2vh; transition: opacity .3s; }
.rhead { text-align: center; font-size: 5.6vh; font-weight: 900; margin: 1vh 0 2vh; }
.rhead b { color: var(--good); }
.rv { display: flex; gap: 4vh; height: 44vh; }
.rbars { flex: 1; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2.4vh; align-items: end; }
.rbar { height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 1vh; }
.rbar b { font-size: 5vh; }
.rbar .rb { width: 100%; min-height: 1.4vh; border-radius: 1.6vh 1.6vh .6vh .6vh; transform-origin: bottom; animation: grow .9s cubic-bezier(.2,.9,.3,1) both; opacity: .5; }
.rbar.ok .rb { opacity: 1; box-shadow: 0 0 0 .5vh #fff; }
.rbar span { font-size: 2.6vh; font-weight: 800; text-align: center; color: #c3cbe3; }
.rbar.ok span { color: var(--good); }
.gains { width: 52vh; display: flex; flex-direction: column; gap: 1vh; padding: 2.4vh; border-radius: 2.4vh; background: rgba(20,26,42,.9); border: 1px solid var(--line); overflow: hidden; }
.gains .g { display: flex; align-items: center; gap: 1.6vh; font-size: 2.8vh; font-weight: 700; }
.gains .g span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gains .g em { font-style: normal; font-weight: 900; color: var(--good); }
.gains .g em.z { color: #6b7699; }
.lbw { flex: 1; display: flex; gap: 5vh; align-items: flex-end; min-height: 0; }
.pod { flex: 1; display: flex; justify-content: center; align-items: flex-end; gap: 2.4vh; }
.pod .p { width: 26vh; display: flex; flex-direction: column; align-items: center; gap: 1.2vh; animation: rise .7s cubic-bezier(.2,.9,.3,1) both; }
.pod .p .pav { width: 11vh; height: 11vh; font-size: 5vh; box-shadow: 0 0 0 .7vh rgba(255,255,255,.12); }
.pod .p.first .pav { width: 14vh; height: 14vh; font-size: 6.4vh; }
.pod .nm { font-size: 3.8vh; font-weight: 800; text-align: center; }
.pod .sc { font-size: 3.2vh; font-weight: 800; color: #c3cbe3; }
.pod .blk { width: 100%; border-radius: 2vh 2vh 0 0; display: flex; justify-content: center; padding-top: 1.6vh; box-sizing: border-box; font-size: 7vh; font-weight: 900; color: rgba(11,15,26,.7); }
.rest { width: 64vh; display: flex; flex-direction: column; gap: 1.4vh; }
.rest .r { display: flex; align-items: center; gap: 2vh; height: 9vh; padding: 0 2.4vh; border-radius: 2vh; background: rgba(20,26,42,.9); border: 1px solid var(--line); font-size: 3.2vh; font-weight: 700; }
.rest .r .k { width: 4vh; color: var(--muted); font-weight: 900; }
.rest .r .n2 { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mv { font-size: 2.4vh; font-weight: 900; }
.mv.up { color: var(--good); } .mv.dn { color: #f87171; } .mv.eq { color: #6b7699; }
.climb { padding: 1.6vh 2.4vh; border-radius: 2vh; background: rgba(124,92,255,.16); border: 1px solid #7c5cff; font-size: 2.6vh; }
@keyframes grow { from { transform: scaleY(.05); } }
@keyframes rise { from { transform: translateY(5vh); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .who .names .pchip.pop, .rbar .rb, .pod .p { animation: none; } }
.blitzchip { background: linear-gradient(90deg,#f5b301,#fb923c) !important; color: #1a1205; font-weight: 800; border: 0 !important; animation: blz 1.2s ease-in-out infinite alternate; }
@keyframes blz { from { box-shadow: 0 0 0 0 rgba(245,179,1,.0); } to { box-shadow: 0 0 3vh .4vh rgba(245,179,1,.55); } }
.nightchip { display: inline-block; padding: .8vh 2.2vh; border-radius: 99vh; background: rgba(167,139,250,.18); border: 1px solid rgba(167,139,250,.5); font-size: 2.6vh; margin-bottom: 1.4vh; }
.nightw { display: grid; grid-template-columns: 1fr 1.2fr; gap: 4vw; align-items: start; margin-top: 2vh; }
.nightw h2 { font-size: 3.4vh; margin: 0 0 1.6vh; color: var(--muted); font-weight: 600; }
.nrow { display: flex; align-items: center; gap: 1.6vh; padding: 1.2vh 2vh; margin-bottom: 1vh; border-radius: 1.6vh; background: var(--panel2); font-size: 3.2vh; }
.nrow.top { background: linear-gradient(90deg, rgba(245,179,1,.28), var(--panel2)); }
.nrow .k { width: 4vh; text-align: center; font-weight: 800; color: var(--muted); }
.nrow .n2 { flex: 1; }
.nrow .add { color: #4ade80; font-weight: 700; font-size: 2.6vh; }
.nrow b { min-width: 7vh; text-align: right; }
.nextr { margin-top: 2vh; font-size: 2.8vh; color: var(--muted); }
@media (prefers-reduced-motion: reduce) { .blitzchip { animation: none; } }
.catchip { display: inline-block; padding: .6vh 2vh; border-radius: 99vh; background: var(--panel2); border: 1px solid var(--line); font-size: 2.8vh; margin-bottom: 1vh; }
</style>`);
function tlBoard() {
  const rv = state?.phase === "reveal" ? (state.reveal || {}) : {};
  const act = isTurn() ? state.active : null;
  const list = Object.entries(players).filter(([, p]) => p && p.name)
    .map(([id, p]) => ({ id, ...p, tl: Array.isArray(p.tl) ? p.tl : [] }))
    .sort((a, b) => b.tl.length - a.tl.length || (b.stars || 0) - (a.stars || 0) || a.name.localeCompare(b.name));
  return `<div class="tlb">${list.map(p => {
    const isNew = c => rv.year != null && c.y === rv.year && (rv.gotId ? p.id === rv.gotId : !!p.last?.correct);
    return `<div class="tlr${p.id === act ? " on" : ""}"><div class="n">${p.id === act ? "🎯 " : ""}${esc(p.name)}</div>
      <div class="y">${p.tl.map(c => `<span${isNew(c) ? ' class="new"' : ""}>${yr(c)}</span>`).join("")}</div>
      <div class="s">${p.tl.length} kort${p.stars ? ` <small>${p.stars}⭐</small>` : ""}${state?.tokens ? ` <small>${p.tokens || 0}🪙</small>` : ""}</div></div>`;
  }).join("")}</div>`;
}
function refreshBoard() { const b = $("#tlb"); if (b && isTL()) b.innerHTML = tlBoard(); }
const isTurn = () => isTL() && state.variant === "turn";
const mk = () => "m" + state.qIndex; // mediarutan följer kortet, inte gissningssteget
const unitTxt = r => isTL() ? `${r.score} kort${r.stars ? ` <small>${r.stars}⭐</small>` : ""}` : `${r.score} p`;
const playerList = () => Object.values(players).filter(p => p && p.name);

// Fast layout: mediarutan flyttas aldrig i DOM:en (annars laddas YouTube om och börjar om)
main.innerHTML = `<div id="qv" class="hidden" style="flex:1;display:flex;flex-direction:column;min-height:0">
  <div class="qtext" id="qt"></div><div id="ms" style="flex:1;display:flex;min-height:0"></div><div id="qb"></div></div><div id="ov" style="flex:1;display:flex;flex-direction:column"></div>`;
const qv = $("#qv"), ov = $("#ov"), qt = $("#qt"), ms = $("#ms"), qb = $("#qb");
function useQ(on) { qv.classList.toggle("hidden", !on); ov.classList.toggle("hidden", on); }
function setMedia(m, show) {
  if (!m || !show) { destroyMedia(); return; }
  const el = ensureMedia(m, mk());
  if (el.parentNode !== ms) ms.append(el);
  requestAnimationFrame(placeYt);
}

let lastPh = null;
function render() {
  _render();
  const ph = state?.phase;
  if (ph === "reveal" || ph === "leaderboard" || ph === "final") setTimeout(() => commentate(ph), 600);
}
function _render() {
  clearInterval(tick);
  if (ansUnsub) { ansUnsub(); ansUnsub = null; }
  const ph = state?.phase || "lobby";
  ms.classList.toggle("away", isTL());
  $("#hdrRight").textContent = state?.qKey && ph !== "lobby" && ph !== "final" ? `${isTL() ? "Kort" : "Fråga"} ${state.qIndex + 1} / ${state.total}` : `Kod ${code}`;
  if (ph !== lastPh) { hush(); lastPh = ph; }
  if (ph === "lobby") { destroyMedia(); return renderLobby(); }
  if (ph === "spin") { destroyMedia(); return renderSpin(); }
  if (ph === "question" && state.step === "cat") { destroyMedia(); return renderCatPick(); }
  if (ph === "media") return renderMedia();
  if (ph === "question") { renderQuestion(); readQuestion(); return; }
  if (ph === "reveal") return renderReveal();
  if (ph === "leaderboard") { destroyMedia(); return renderBoard(); }
  if (ph === "final") { destroyMedia(); return renderFinal(); }
}

const seenChip = new Set();   // bara nya spelare "poppar" in
function renderIntro() {
  const g = gk(), pts = introPoints(g, state);
  const names = { quiz: "Frågesport", handelser: "Händelser", ljud: "Ljud", latar: "Låtar" };
  ov.innerHTML = `<div class="intro">
    ${state.night ? `<div class="nightchip">🌙 Spelkväll · runda ${state.night.idx + 1} av ${state.night.n}</div>` : ""}
    <h1>${esc(state.game || names[g])}</h1>
    <div class="ihow">Så här spelar ni</div>
    <ul>${pts.map(p => `<li>${esc(p)}</li>`).join("")}</ul>
    <div class="muted">Spelledaren startar första frågan när alla är redo.</div></div>`;
  if (saidKey !== `intro:${state.title}:${state.night?.idx ?? ""}`) curKind = "intro";
  sayOnce(`intro:${state.title}:${state.night?.idx ?? ""}`, introText(g, state));
}
function renderLobby() {
  useQ(false);
  spokenKey = null;
  if (state?.intro) return renderIntro();
  ytPlayer();                                     // skapa YouTube-spelaren redan i lobbyn
  const url = joinUrl(code);
  const ents = Object.entries(players).filter(([, p]) => p && p.name);
  const fresh = ents.filter(([id]) => !welcomed.has(id));
  if (ttsPrimed && state?.tts) { fresh.forEach(([id]) => welcomed.add(id)); greet(fresh.map(([, p]) => p.name)); }
  const names = ents.map(([id, p]) => { const n = !seenChip.has(id); seenChip.add(id); return `<span class="pchip${n ? " pop" : ""}" style="--pc:${pcol(id)}">${av(id, p.name)}${esc(p.name)}</span>`; }).join("") + `<span class="pchip wait">Väntar på fler…</span>`;
  ov.innerHTML = `<div class="lobby2">
    <div class="joinp">
      <div class="muted">Gå med på mobilen</div>
      <div class="qrbox">${qrSvg(url, 10)}</div>
      <div><span class="muted">Skanna eller gå till</span> <b>${esc(url.replace(/^https?:\/\//, "").split("?")[0])}</b></div>
      <div class="muted">och skriv koden</div>
      <div class="code">${esc(code)}</div>
    </div>
    <div class="who">
      ${state?.night ? `<div class="nightchip">🌙 Spelkväll · runda ${state.night.idx + 1} av ${state.night.n}: <b>${esc(state.night.name)}</b></div>` : ""}
      <h1>Vilka spelar ikväll?</h1>
      <div class="muted" style="font-size:3vh"><b style="color:var(--text)">${ents.length} spelare</b> har gått med</div>
      <div class="names">${names}</div>
      ${state?.yt ? ytStepBox() : soundBox()}
      ${state?.tts ? `<div class="ttsline">${!TTS ? "🗣 Den här webbläsaren kan inte läsa upp frågorna" : `<button id="ttsBtn" class="ghost">🗣 Testa rösten</button> <span id="ttsInfo">${ttsNote || (ttsPrimed ? "Frågorna läses upp" : "Tryck här så kan frågorna läsas upp")}</span>`}</div>` : ""}
      ${isTL() ? `<div class="muted" style="font-size:2.6vh;margin-top:3vh">⏳ Tidslinje – placera varje kort i rätt ordning efter årtal. Först till ${state.target} kort vinner!${state.tokens ? "<br>🪙 Alla börjar med 2 polletter. Gissa rätt låt = +1. Pollett används för att gissa på någon annans tur (🙋), hoppa över en låt, eller 3 st för att köpa ett kort." : ""}${state.extraTurn ? "<br>🔁 Känner du igen ljudet får du ett kort till!" : ""}</div>` : ""}
    </div></div>`;
  const b = $("#beepBtn"); if (b) b.onclick = beep;
  const tb = $("#ttsBtn"); if (tb) tb.onclick = testVoice;
  if (state?.yt) { ytPlayer().then(() => { cueTest(); placeYt(); }); placeYt(); }
}
function ytStepBox() {
  if (ytOk) return `<div class="soundok">🔊 Ljudet är på – ni kan starta spelet</div>`;
  return `<div class="soundstep"><div style="font-size:3.2vh;font-weight:800">🔊 Starta ljudet innan ni börjar</div>
    <div class="muted" style="font-size:2.3vh">Tryck på ▶ i rutan. När filmen hörs är allt klart.</div><div id="lobbySlot"></div></div>`;
}

// Kategorihjulet: snurrar och landar på state.cat
let spunFor = null;
function renderSpin() {
  useQ(false);
  const cats = state.cats || [], n = cats.length || 1, seg = 360 / n;
  const grad = cats.map((c, i) => `${CATC[i % CATC.length]} ${i * seg}deg ${(i + 1) * seg}deg`).join(",");
  const who = isTurn() ? `<div style="text-align:center;font-size:4vh;font-weight:800">🎯 ${gen(esc(state.activeName))} tur</div>` : "";
  ov.innerHTML = `${who}<div class="wheelbox"><div class="wheelptr">▼</div><div class="wheel" id="wheel" style="background:conic-gradient(${grad})">${cats.map((c, i) => {
    // Etiketten står mitt i sin tårtbit och vrids med den, så att den är rättvänd när den hamnar under pilen
    const deg = (i + .5) * seg, a = deg * Math.PI / 180, r = 19.5;
    const w = Math.min(20, 2 * r * Math.sin(Math.min(seg, 179) / 2 * Math.PI / 180) * .85);
    const m = c.l.match(/^(\S+)\s+(.*)$/), icon = m && !/[A-Za-zÅÄÖåäö0-9]/.test(m[1]) ? m[1] : "";
    return `<div class="lb"><span style="left:${Math.sin(a) * r}vh;top:${-Math.cos(a) * r}vh;width:${w}vh;transform:translate(-50%,-50%) rotate(${deg}deg)">${icon ? `<i>${esc(icon)}</i>` : ""}${esc(icon ? m[2] : c.l)}</span></div>`;
  }).join("")}</div></div><div id="spinRes" style="text-align:center;font-size:5vh;font-weight:900;margin-top:2vh;min-height:6vh"></div>`;
  const w = $("#wheel"), k = state.cat || 0;
  const target = 360 * 6 + (360 - (k + .5) * seg) + (Math.random() - .5) * seg * .6;
  const done = () => { const r = $("#spinRes"); if (r) r.textContent = cats[k]?.l || ""; };
  if (spunFor === state.qKey) { w.style.transition = "none"; w.style.transform = `rotate(${target}deg)`; done(); return; }
  spunFor = state.qKey;
  requestAnimationFrame(() => requestAnimationFrame(() => { w.style.transform = `rotate(${target}deg)`; }));
  setTimeout(done, 5000);
}
function renderCatPick() {
  useQ(false);
  const cats = state.cats || [];
  ov.innerHTML = `<div style="text-align:center;font-size:5vh;font-weight:900;margin-top:4vh">🎯 ${esc(state.chooserName || state.activeName)} väljer kategori åt ${state.activeName ? esc(state.activeName) : "alla"}</div>
    <div class="catpick">${cats.map((c, i) => `<div style="background:${CATC[i % CATC.length]}">${esc(c.l)}</div>`).join("")}</div>`;
}

function mediaFor(q) {
  if (q.media) return q.media;
  if (q.image) return { type: "image", src: q.image, when: "during" };
  return null;
}

function renderMedia() {
  useQ(true);
  const q = state.question, m = mediaFor(q);
  qt.textContent = q.text;
  qv.classList.remove("nm");
  setMedia(m, true);
  qb.innerHTML = isTL()
    ? `<div class="qmeta" style="justify-content:center;margin-bottom:2vh">Lyssna noga – sedan placerar ni kortet på mobilen</div><div id="tlb">${tlBoard()}</div>`
    : `<div class="qmeta" style="justify-content:center;margin-top:2vh">Svarsalternativen kommer efter klippet</div>`;
}

function optsHtml(q, reveal) {
  const max = Math.max(1, ...(state.counts || [0]));
  return `<div class="opts">${q.options.map((o, i) => {
    const cls = reveal ? (i === state.correct ? "win" : "dim") : "";
    const cnt = reveal ? `<span class="cnt">${state.counts?.[i] ?? 0}</span>` : "";
    const bar = reveal ? `<div style="position:absolute;left:0;bottom:0;height:.8vh;background:rgba(255,255,255,.7);width:${((state.counts?.[i] ?? 0) / max) * 100}%"></div>` : "";
    return `<div class="opt ${cls}" style="background:${COLORS[i]}"><span class="shape">${SHAPES[i]}</span><span>${esc(o)}</span>${cnt}${reveal && i === state.correct ? '<span style="font-size:4vh">✔</span>' : ""}${bar}</div>`;
  }).join("")}</div>`;
}

let pausedFor = null;
function renderQuestion() {
  useQ(true);
  const q = state.question, m = mediaFor(q);
  qt.innerHTML = (state.blitz ? `<div class="catchip blitzchip">⚡ Blixtfinal · dubbla poäng</div> ` : "") + (state.catLabel ? `<div class="catchip">${esc(state.catLabel)}</div>` : "") + `<div>${esc(q.text)}</div>`;
  const showM = m && (m.when === "during" || m.type === "image" || media.key === mk());
  qv.classList.toggle("nm", !isTL() && !showM);
  setMedia(m, showM);
  // Klipp som visades före frågan pausas när svarstiden börjar (värden kan spela det igen)
  if (m && m.when === "before" && media.key === mk() && (state.replay || 0) === media.replayAtQ && pausedFor !== state.qKey) {
    pausedFor = state.qKey;
    try { media.yt?.pauseVideo(); } catch { /* */ }
    try { media.av?.pause(); } catch { /* */ }
  }
  qb.innerHTML = `<div class="qmeta qrow">
    <div class="ring"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" stroke="#2a3450" stroke-width="10" fill="none"/>
    <circle id="arc" cx="50" cy="50" r="44" stroke="url(#g)" stroke-width="10" fill="none" stroke-linecap="round" stroke-dasharray="276.5" stroke-dashoffset="0"/>
    <defs><linearGradient id="g"><stop offset="0" stop-color="#22d3ee"/><stop offset="1" stop-color="#7c5cff"/></linearGradient></defs></svg><div class="n" id="secs"></div></div>
    <div class="ansb"><div><b id="ansN">0</b> har svarat</div>${isTL() ? "" : `<div class="avs" id="avs"></div>`}</div></div>` + (state.step === "bonus" ? bonusHtml(q) + `<div id="tlb">${tlBoard()}</div>` : isTurn() ? turnHtml() + `<div id="tlb">${tlBoard()}</div>` : isTL() ? `<div id="tlb">${tlBoard()}</div>` : optsHtml(q, false));
  ansUnsub = onValue(ref(db, `rooms/${code}/answers/${state.qKey}`), s => {
    answered = s.size; ansIds = new Set(Object.keys(s.val() || {}));
    if (isTurn()) { const v = Object.values(s.val() || {}); const b = $("#bidN"); if (b) b.textContent = v.filter(x => x && x.choice === -1).length; }
    updateCounts();
  });
  const end = state.startAt + state.duration * 1000, total = state.duration * 1000;
  const upd = () => {
    const left = Math.max(0, end - serverNow());
    const n = $("#secs"), a = $("#arc"); if (!n) return;
    n.textContent = Math.ceil(left / 1000);
    a.setAttribute("stroke-dashoffset", String(276.5 * (1 - left / total)));
  };
  upd(); tick = setInterval(upd, 100);
}
function stripHtml(list, slot, hiYear) {
  const gapEl = k => k === slot ? `<div class="tgap on">📍</div>` : `<div class="tgap"></div>`;
  let h = gapEl(0);
  list.forEach((c, k) => { h += `<div class="tvcard${c.y === hiYear ? " hi" : ""}"><b>${c.y}</b><span>${esc(c.t)}</span></div>${gapEl(k + 1)}`; });
  return `<div class="tvstrip">${h}</div>`;
}
function bonusHtml(q) {
  const who = isTurn() ? `<b>${esc(state.activeName)}</b> placerade rätt` : `${(state.bonusIds || []).length} placerade rätt`;
  return `<div style="text-align:center;font-size:4vh;margin-bottom:1.5vh">🎵 Bonusfråga – ${who} och gissar nu ${q.kind === "song" ? "låten" : "vad det är"} på mobilen</div>`;
}
function turnHtml() {
  const who = state.step === "steal"
    ? `🙋 <b>${esc(state.stealerName)}</b> gissar på ${gen(esc(state.activeName))} tidslinje`
    : `🎯 <b>${esc(state.activeName)}</b>s tur <span class="muted" style="font-size:2.6vh">· 🙋 <span id="bidN">0</span> vill gissa</span>`;
  return `<div style="text-align:center;font-size:4vh;margin-bottom:1.5vh">${who}</div>`;
}
function tlHint(q) {
  const bonus = q.options ? `<div class="muted" style="text-align:center;font-size:2.8vh;margin-top:1.5vh">${state.tokens ? "🪙" : "⭐"} Bonus: ${q.options.map(o => esc(o)).join(" · ")}</div>` : "";
  return `<div style="text-align:center;font-size:4vh;font-weight:800">📲 Placera kortet i din tidslinje</div>${bonus}`;
}
function updateCounts() {
  const el = $("#ansN"); if (el) el.textContent = `${answered}/${playerList().length}`;
  const a = $("#avs");
  if (a) a.innerHTML = Object.entries(players).filter(([, p]) => p && p.name)
    .map(([id, p]) => av(id, p.name).replace('style="', `style="opacity:${ansIds.has(id) ? 1 : .25};`)).join("");
}

function renderReveal() {
  useQ(true);
  const q = state.question, m = mediaFor(q);
  qt.textContent = q.text;
  qv.classList.toggle("nm", !isTL() && !(m && media.key === mk() && media.el));
  if (m && media.key === mk() && media.el) { media.el.querySelectorAll(".cover").forEach(c => c.remove()); media.ytShow = true; placeYt(); }
  else destroyMedia();
  if (isTurn()) {
    const r = state.reveal || {};
    const res = r.how === "buy" ? `🎁 ${esc(r.got)} köpte kortet för 3 🪙` : r.how === "steal" ? `🙋 ${esc(r.got)} tog kortet!` : r.how === "active" ? `✅ ${esc(r.got)} placerade rätt` : `❌ Ingen fick kortet`;
    qb.innerHTML = `<div style="text-align:center;margin:1vh 0">
      <div style="font-size:9vh;font-weight:900;line-height:1;background:linear-gradient(90deg,#22d3ee,#7c5cff);-webkit-background-clip:text;background-clip:text;color:transparent">${ryr(r)}</div>
      ${r.title && r.title !== q.text ? `<div style="font-size:4.5vh;font-weight:800">${esc(r.title)}${r.sub ? ` <span class="muted" style="font-size:3vh">– ${esc(r.sub)}</span>` : ""}</div>` : ""}
      <div style="font-size:4vh;font-weight:800;margin-top:1vh">${res}</div>
      ${r.guessOk && r.how !== "buy" ? `<div style="font-size:3.2vh;margin-top:.6vh">${state.tokens ? "🪙 +1 pollett" : "⭐"} – rätt gissat: ${esc(r.answer || "")}</div>` : ""}
      ${r.extra ? `<div style="font-size:3.6vh;font-weight:900;margin-top:.6vh">🔁 Extra tur för ${esc(state.activeName)}!</div>` : ""}
      ${state.winner ? `<div style="font-size:4vh;font-weight:900;margin-top:1vh">🏁 ${esc(state.winner)} har ${state.target} kort!</div>` : ""}
    </div><div id="tlb">${tlBoard()}</div>`;
    return;
  }
  if (isTL()) {
    const r = state.reveal || {};
    qb.innerHTML = `<div style="text-align:center;margin:1vh 0">
      <div style="font-size:9vh;font-weight:900;line-height:1;background:linear-gradient(90deg,#22d3ee,#7c5cff);-webkit-background-clip:text;background-clip:text;color:transparent">${ryr(r)}</div>
      ${r.title && r.title !== q.text ? `<div style="font-size:5vh;font-weight:800">${esc(r.title)}</div>` : ""}
      ${r.sub ? `<div class="muted" style="font-size:3.2vh">${esc(r.sub)}</div>` : ""}
      ${r.answer && r.answer !== r.title ? `<div style="font-size:3vh;margin-top:1vh">${state.tokens ? "🪙" : "⭐"} ${esc(r.answer)}</div>` : ""}
      <div class="muted" style="font-size:2.8vh;margin-top:1.5vh">${state.okCount ?? 0} av ${state.answered ?? 0} placerade rätt</div>
      ${state.winner ? `<div style="font-size:4.5vh;font-weight:900;margin-top:1.5vh">🏁 ${esc(state.winner)} har ${state.target} kort!</div>` : ""}
    </div><div id="tlb">${tlBoard()}</div>`;
    return;
  }
  const counts = state.counts || [], max = Math.max(1, ...counts);
  const bars = q.options.map((o, i) => `<div class="rbar${i === state.correct ? " ok" : ""}"><b>${counts[i] ?? 0}</b>
    <div class="rb" style="height:${Math.max(3, (counts[i] ?? 0) / max * 100)}%;background:${COLORS[i]}"></div>
    <span>${SHAPES[i]} ${esc(o)}${i === state.correct ? " ✔" : ""}</span></div>`).join("");
  const gains = [...(state.leaderboard || [])].sort((a, b) => (b.delta || 0) - (a.delta || 0)).slice(0, 7)
    .map(r => `<div class="g">${av(r.id || r.name, r.name)}<span>${esc(r.name)}</span><em class="${r.delta ? "" : "z"}">${r.delta ? "+" + r.delta : "0"}</em></div>`).join("");
  qb.innerHTML = `<div class="rhead">Rätt svar: <b>${esc(q.options[state.correct] ?? "")}</b></div>
    <div class="rv"><div class="rbars">${bars}</div><div class="gains"><div class="muted" style="font-size:2.4vh;font-weight:700">Poäng den här frågan · ${state.answered ?? 0} av ${playerList().length} svarade</div>${gains}</div></div>`;
}

function renderBoard() {
  useQ(false);
  const lb = state.leaderboard || [];
  const mv = r => r.prev == null ? "" : r.prev > r.rank ? `<span class="mv up">▲ ${r.prev - r.rank}</span>` : r.prev < r.rank ? `<span class="mv dn">▼ ${r.rank - r.prev}</span>` : `<span class="mv eq">–</span>`;
  const sc = r => isTL() ? unitTxt(r) : r.score;
  const H = ["24vh", "16vh", "11vh"], BC = ["#f5b301", "#c3cbe3", "#d08a4e"];
  const pod = [1, 0, 2].map(k => lb[k] ? `<div class="p${k === 0 ? " first" : ""}" style="animation-delay:${[.35, .15, 0][k]}s">
    ${av(lb[k].id || lb[k].name, lb[k].name)}<div class="nm">${esc(lb[k].name)}</div><div class="sc">${sc(lb[k])} ${mv(lb[k])}</div>
    <div class="blk" style="height:${H[k]};background:${BC[k]}">${lb[k].rank}</div></div>` : "").join("");
  const rest = lb.slice(3, 8).map(r => `<div class="r"><span class="k">${r.rank}</span>${av(r.id || r.name, r.name)}<span class="n2">${esc(r.name)}</span>${mv(r)}<b>${sc(r)}</b></div>`).join("");
  const best = lb.filter(r => r.prev != null && r.prev > r.rank).sort((a, b) => (b.prev - b.rank) - (a.prev - a.rank))[0];
  const climb = best ? `<div class="climb">📈 <b>${esc(best.name)}</b> klättrade ${best.prev - best.rank === 1 ? "en placering" : `${best.prev - best.rank} placeringar`}</div>` : "";
  ov.innerHTML = `<h1 style="font-size:6.4vh;margin:0 0 2vh">Topplistan</h1>
    <div class="lbw"><div class="pod">${pod}</div>${rest || climb ? `<div class="rest">${rest}${climb}</div>` : ""}</div>`;
}

function renderNight() {
  const nb = state.nightBoard || [], rlb = (state.leaderboard || []);
  const nightRows = nb.slice(0, 8).map((r, k) => `<div class="nrow${r.rank === 1 ? " top" : ""}"><span class="k">${r.rank}</span>${av(r.id, r.name)}<span class="n2">${esc(r.name)}</span><span class="add">+${r.add}</span><b>${r.total} p</b></div>`).join("");
  const roundTop = rlb.slice(0, 3).map(r => `<div class="nrow"><span class="k">${["🥇", "🥈", "🥉"][r.rank - 1] || r.rank}</span>${av(r.id || r.name, r.name)}<span class="n2">${esc(r.name)}</span><b>${unitTxt(r)}</b></div>`).join("");
  const n = state.night;
  ov.innerHTML = `<div class="nightchip">🌙 Spelkväll · runda ${n.idx + 1} av ${n.n} klar</div>
    <h1 style="font-size:6vh;margin:0">${esc(n.name)} – vinnare: ${esc(rlb[0]?.name || "")}</h1>
    <div class="nightw"><div><h2>Rundan</h2>${roundTop}</div><div><h2>Kvällens ställning</h2>${nightRows}</div></div>
    ${n.next ? `<div class="nextr">Nästa runda: <b style="color:var(--text)">${esc(n.next)}</b></div>` : ""}`;
}
function renderFinal() {
  useQ(false);
  if (state.night && state.nightBoard && !state.nightFinal) return renderNight();
  const lb = state.leaderboard || [];
  const pod = [lb[1], lb[0], lb[2]];
  const h = [28, 40, 20], col = ["#9aa4bf", "#f5b301", "#c0793c"], medal = ["🥈", "🥇", "🥉"];
  const ut = r => state.nightFinal ? `${r.score} p` : unitTxt(r);
  ov.innerHTML = `<h1 style="text-align:center;font-size:6vh">${state.nightFinal ? "Kvällens vinnare 🌙🎉" : "Vinnare 🎉"}</h1><div class="podium">${pod.map((r, i) => r ? `
    <div class="p"><div class="nm">${esc(r.name)}</div><div class="sc">${ut(r)}</div>
    <div class="blk" style="height:${h[i]}vh;background:linear-gradient(180deg,${col[i]},${col[i]}55)">${medal[i]}</div></div>` : `<div class="p"></div>`).join("")}
  </div>${lb.length > 3 ? `<div class="muted" style="text-align:center;font-size:2.6vh">${lb.slice(3, 10).map(r => `${r.rank}. ${esc(r.name)} (${r.score})`).join(" · ")}</div>` : ""}`;
}
