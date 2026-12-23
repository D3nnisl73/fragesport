import {
  db, ref, onValue, set, update, get, remove, serverTimestamp, runTransaction,
  serverNow, $, esc, joinUrl, qrSvg, calcPoints, SHAPES,
  auth, signInWithEmailAndPassword, signOut, sendPasswordResetEmail
} from "./common.js?v=3";
const gen = n => /[sxz]$/i.test(n || "") ? (n || "") : (n || "") + "s";   // genitiv: Dennis tur, Annas tur

let uid, code, quiz = null, state = null, players = {}, answers = {};
let unsubs = [], ansUnsub = null, tick = null, autoTimer = null, busy = false, wakeLock = null;

const LS = "quiz.host";
const save = () => localStorage.setItem(LS, JSON.stringify({ code, quiz }));
const isTL = () => quiz?.mode === "timeline";
const isTurn = () => isTL() && quiz.variant === "turn";
const total = () => isTL() ? quiz.cards.length : (quiz.total || quiz.questions.length);
const itemAt = i => isTL() ? quiz.cards[quiz.order[i]] : quiz.questions[i];
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function lobbyState() {
  const st = { phase: "lobby", total: total(), title: quiz.title };
  if (isTL()) { st.mode = "timeline"; st.target = quiz.target; st.variant = quiz.variant || "all"; st.tokens = !!quiz.tokens; st.extraTurn = !!quiz.extraTurn; }
  st.auto = !!quiz.auto;
  st.tts = !!quiz.tts;
  st.game = gameName(); st.blitzOn = !!quiz.blitz;
  if (isTL()) st.bonus = optMode() === "after" && quiz.cards.some(c => c.options);
  if (quiz.night) st.night = { idx: quiz.night.idx, n: NIGHT.length, name: NIGHT[quiz.night.idx].name, next: NIGHT[quiz.night.idx + 1]?.name || null };
  const items = isTL() ? quiz.cards : quiz.questions;
  if (items.some(x => x?.media?.type === "youtube")) st.yt = true;
  return st;
}

// Vilket spel som körs (styr TV:ns fraser och introduktion)
function gameName() { return quiz?.night ? NIGHT[quiz.night.idx].name : (quiz?.game || (deckName && deckName !== "Spelkväll" ? deckName : null) || (isTL() ? "Händelser" : "Frågesport")); }
// Starta: visa först introduktionen på TV:n, sedan första frågan
async function startGame() {
  if (state?.phase === "lobby" && !state.intro) return update(ref(db, `rooms/${code}/state`), { intro: true });
  return goQuestion(0);
}

// ---------- Spelkväll: en runda av varje spel med gemensamma kvällspoäng ----------
const NIGHT = [
  { name: "Frågesport", deck: "spel/fragor-blandat.json" },
  { name: "Händelser", deck: "spel/tidslinje-handelser.json" },
  { name: "Ljud", deck: "spel/tidslinje-ljud.json" },
  { name: "Låtar", deck: "spel/tidslinje-musik.json" }
];
const NIGHT_PTS = [10, 8, 6, 5, 4, 3, 2, 1];   // kvällspoäng efter placering i varje runda
let nightMode = false;
async function loadRound(idx, len) {
  const r = NIGHT[idx], long = len === "long";
  await ytKoll;
  const q = normalize(await (await fetch(r.deck + "?t=" + Date.now())).json());
  if (q.mode === "timeline") {
    q.order = shuffle(q.cards.map((_, k) => k)); q.variant = "all";
    q.turnOrder = []; q.turnPos = -1; q.lastStealer = null; q.keepActive = false;
    q.catMode = null; q.optMode = q.cards.some(c => c.options) ? "after" : "direct";
    q.target = Math.min(q.target, long ? 8 : 5);
  } else {
    q.pool = q.questions; q.pick = Math.min(long ? 15 : 8, q.pool.length);
    q.catMode = null; q.chooserPos = -1; q.questions = shuffle([...q.pool]).slice(0, q.pick); q.total = null;
    q.blitz = true;
  }
  q.auto = false; q.title = `Spelkväll · ${r.name}`;
  q.night = { idx, len };
  quiz = q;
}
// Nästa runda (eller en ny kväll): ladda kortleken och nollställ rundans poäng
async function goRound(idx, newNight = false) {
  if (newNight && !confirm("Börja en ny spelkväll? Kvällspoängen nollställs.")) return;
  const tts = !!quiz.tts;
  try { await loadRound(idx, quiz.night.len); quiz.tts = tts; } catch (e) { return alert("Kunde inte hämta nästa spel: " + e.message); }
  save();
  const upd = { answers: null, state: lobbyState(), "meta/title": quiz.title };
  sortedPlayers().forEach(p => {
    ["score", "streak", "last", "tl", "stars", "steals", "tokens"].forEach(k => { upd[`players/${p.id}/${k}`] = k === "score" || k === "streak" ? 0 : null; });
    if (newNight) { upd[`players/${p.id}/night`] = null; upd[`players/${p.id}/nightAdd`] = null; }
  });
  revealing = null;
  await update(ref(db, `rooms/${code}`), upd);
  $("#gTitle").textContent = quiz.title;
}

// ---------- Frågor ----------
// Klipp som provats med ytkoll.html och inte gick att spela: läggs sist, och kort utan fungerande klipp hoppas över
let ytBad = new Set();
const ytKoll = fetch("spel/yt-koll.json?t=" + Date.now()).then(r => r.ok ? r.json() : null).then(d => { if (Array.isArray(d?.bad)) ytBad = new Set(d.bad); }).catch(() => {});
function normMedia(m, label, defWhen) {
  if (!m) return null;
  const media = { ...m };
  if (!["youtube", "audio", "video", "image"].includes(media.type)) throw new Error(`${label}: okänd mediatyp "${media.type}".`);
  if (media.type === "youtube" && media.id) media.id = ytId(media.id);
  if (media.type === "youtube" && media.id && ytBad.size) {
    const all = [media.id, ...(Array.isArray(media.alt) ? media.alt : [])], ok = all.filter(i => !ytBad.has(i));
    if (!ok.length) media.dead = true;
    else { const o = [...ok, ...all.filter(i => ytBad.has(i))]; media.id = o[0]; media.alt = o.slice(1); }
  }
  if (media.type === "image") media.when = "during";
  media.when = media.when === "during" || media.when === "before" ? media.when : defWhen;
  return media;
}
const clamp = (v, a, b, d) => Math.min(Math.max(+v || d, a), b);

// Tidslinje (Låtar / Ljud / Händelser): kort med årtal som placeras i ordning
function normalizeTimeline(data) {
  const list = data.cards;
  if (!Array.isArray(list) || list.length < 3) throw new Error("En tidslinje behöver minst 3 kort (lista \"cards\").");
  const cards = list.map((c, i) => {
    const year = parseInt(c.year, 10);
    const label = `Kort ${i + 1}`;
    if (!Number.isFinite(year)) throw new Error(`${label} saknar årtal (year).`);
    if (!c.title) throw new Error(`${label} saknar titel (title).`);
    const media = normMedia(c.media, label, "during");
    let options = Array.isArray(c.options) && c.options.length >= 2 ? c.options.slice(0, 4).map(String) : null;
    let correct = c.correct;
    if (options) {
      if (typeof correct === "string") correct = options.indexOf(correct);
      if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) throw new Error(`${label} har inget giltigt rätt svar för bonusfrågan.`);
    } else correct = null;
    const kind = c.kind || (media ? "sound" : "event");
    const clue = c.clue || (media ? (kind === "song" ? "🎵 Lyssna – när kom låten?" : "🔊 Lyssna – när hörde vi det här?") : String(c.title));
    return { year, title: String(c.title), sub: c.sub ? String(c.sub) : "", clue, kind, media, image: c.image || null, options, correct,
      cat: c.cat ? String(c.cat) : null, approx: !!c.approx };
  }).filter(c => !c.media?.dead);
  // Kategorier: bara om kortleken har dem och korten är märkta
  let categories = null;
  if (data.categories && typeof data.categories === "object") {
    const keys = Object.keys(data.categories).filter(k => cards.some(c => c.cat === k));
    if (keys.length >= 2) { categories = {}; keys.forEach(k => { categories[k] = String(data.categories[k]); }); }
  }
  return {
    title: data.title || "Tidslinje", mode: "timeline", cards, categories,
    tokens: !!data.tokens, extraTurn: !!data.extraTurn,
    target: clamp(data.target, 3, 30, 10), time: clamp(data.time, 10, 240, 30)
  };
}

function normalize(data) {
  if (data && !Array.isArray(data) && (data.mode === "timeline" || Array.isArray(data.cards))) return normalizeTimeline(data);
  const list = Array.isArray(data) ? data : data.questions;
  if (!Array.isArray(list) || !list.length) throw new Error("Hittar inga frågor (förväntar en lista \"questions\").");
  // Kategori per fråga: fältet "cat", eller en bokstav per fråga i "qcats" (förstabokstaven i kategorins namn)
  const byLetter = {};
  if (data.categories) Object.keys(data.categories).forEach(k => { byLetter[k[0]] = k; });
  const questions = list.map((q, i) => {
    const text = q.text ?? q.q ?? q.question;
    const options = q.options ?? q.answers;
    let correct = q.correct;
    if (!text) throw new Error(`Fråga ${i + 1} saknar text.`);
    if (!Array.isArray(options) || options.length < 2 || options.length > 4) throw new Error(`Fråga ${i + 1} ska ha 2–4 svarsalternativ.`);
    if (typeof correct === "string") correct = options.indexOf(correct);
    if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) throw new Error(`Fråga ${i + 1} har inget giltigt rätt svar (correct = index 0–${options.length - 1}).`);
    const media = normMedia(q.media, `Fråga ${i + 1}`, "before");
    return {
      text: String(text), options: options.map(String), correct,
      time: Math.min(Math.max(+q.time || 20, 5), 240),
      points: +q.points || 1000,
      image: q.image || null, media, cat: q.cat ? String(q.cat) : (byLetter[(data.qcats || "")[i]] || null)
    };
  });
  // Kategorier (hjul eller förra spelaren väljer): bara om frågorna är märkta
  let categories = null;
  if (data.categories && typeof data.categories === "object") {
    const keys = Object.keys(data.categories).filter(k => questions.some(q => q.cat === k));
    if (keys.length >= 2) { categories = {}; keys.forEach(k => { categories[k] = String(data.categories[k]); }); }
  }
  return { title: data.title || "Frågesport", questions, categories };
}
function ytId(s) {
  const m = String(s).match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/);
  return m ? m[1] : String(s);
}
let deckName = null;
function setQuiz(data, name = null) {
  deckName = name;
  $("#setBox").classList.remove("hidden");
  try {
    quiz = normalize(data);
    $("#loadInfo").innerHTML = name ? "" : `✅ <b>${esc(quiz.title)}</b> · ${isTL() ? quiz.cards.length + " kort" : quiz.questions.length + " frågor"}`;
    tlOpts();
    $("#createBtn").disabled = false;
  } catch (e) {
    quiz = null; $("#createBtn").disabled = true;
    ["modeRow", "optRow", "catRow", "timeRow", "qRow"].forEach(id => $("#" + id).classList.add("hidden"));
    $("#loadInfo").innerHTML = `<span class="result-bad">⚠️ ${esc(e.message)}</span>`;
  }
  summary();
}
const ownFile = () => document.querySelectorAll(".gcard").forEach(c => c.classList.remove("on"));
$("#file").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  ownFile();
  try { setQuiz(JSON.parse(await f.text())); } catch (err) { setQuiz({ questions: [] }); $("#loadInfo").innerHTML = `<span class="result-bad">⚠️ Filen är inte giltig JSON: ${esc(err.message)}</span>`; }
};
$("#pasteBtn").onclick = () => {
  ownFile();
  try { setQuiz(JSON.parse($("#paste").value)); } catch (err) { $("#setBox").classList.remove("hidden"); $("#loadInfo").innerHTML = `<span class="result-bad">⚠️ Ogiltig JSON: ${esc(err.message)}</span>`; }
};
// Spelkorten: välj spel, hämta kortleken och visa dess inställningar
document.querySelectorAll(".gcard").forEach(b => b.onclick = async () => {
  document.querySelectorAll(".gcard").forEach(c => { c.classList.toggle("on", c === b); c.setAttribute("aria-pressed", c === b); });
  nightMode = !!b.dataset.night;
  if (nightMode) {
    quiz = null; deckName = "Spelkväll";
    $("#setBox").classList.remove("hidden"); $("#loadInfo").innerHTML = "";
    ["modeRow", "optRow", "catRow", "timeRow", "qRow", "blitzRow", "tokRow"].forEach(id => $("#" + id).classList.add("hidden"));
    $("#nightRow").classList.remove("hidden"); $("#ttsRow").classList.remove("hidden");
    setSeg("nightLen", $("#nightLen").value || "short"); setSeg("tts", $("#tts").value || "off");
    $("#createBtn").disabled = false;
    return $("#setBox").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
  }
  $("#nightRow").classList.add("hidden");
  try { await ytKoll; setQuiz(await (await fetch(b.dataset.deck + "?t=" + Date.now())).json(), b.dataset.name); }
  catch (err) { $("#setBox").classList.remove("hidden"); $("#loadInfo").innerHTML = `<span class="result-bad">⚠️ Kunde inte hämta spelet: ${esc(err.message)}</span>`; }
  $("#setBox").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
});
// Valknappar (segment): skriver värdet i ett dolt fält som resten av koden läser
const HELP = {
  tlVariant: { all: "Alla placerar på sin egen tidslinje samtidigt.", turn: "En spelare har turen – de andra kan trycka 🙋 Jag vill gissa." },
  optMode: { after: "Artist/låt visas först för den som placerat rätt – bonusfråga.", direct: "Alternativen visas samtidigt som man placerar kortet.", never: "Man gissar bara årtal." },
  nightLen: { short: "Frågesport 8 frågor, sedan först till 5 kort i Händelser, Ljud och Låtar. Cirka 45 minuter.", long: "Frågesport 15 frågor, sedan först till 8 kort i varje tidslinjespel. Cirka 1,5 timme." },
  tts: { on: "TV:n hälsar spelarna välkomna och läser upp frågorna (Frågesport och Händelser). Tryck på Testa rösten på TV:n i lobbyn.", off: "Ingen uppläsning." },
  tokens: { on: "Alla börjar med 2 polletter. Gissa rätt på bonusfrågan = +1. En pollett: hoppa över ett kort eller gissa på någon annans tur. Tre polletter: köp kortet direkt.", off: "Inga polletter. Rätt bonusgissning ger en stjärna ⭐." },
  blitz: { on: "De tre sista frågorna har kortare svarstid och ger dubbla poäng.", off: "Alla frågor ger vanliga poäng." },
  catMode: { random: "Ett hjul på TV:n slumpar kategori för varje kort.", player: "Tidslinje: förra spelaren väljer åt den som har turen (bara i En i taget). Frågesport: spelarna turas om att välja kategori åt alla.", off: "Alla kort blandas utan kategorier." }
};
function setSeg(key, v) {
  $("#" + key).value = v;
  document.querySelectorAll(`.seg[data-for="${key}"]`).forEach(b => { const on = b.dataset.v === v; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  const h = document.querySelector(`[data-help="${key}"]`); if (h) h.textContent = HELP[key]?.[v] || "";
  summary();
}
document.querySelectorAll(".seg").forEach(b => b.onclick = () => setSeg(b.dataset.for, b.dataset.v));
const LBL = { all: "Alla samtidigt", turn: "En i taget", after: "Bonusfråga efter rätt årtal", direct: "Alternativ direkt", never: "Bara årtal", random: "Hjulet", player: "Förra spelaren väljer", off: "Utan kategorier" };
function summary() {
  if (nightMode) { $("#setTitle").textContent = "Inställningar för Spelkväll"; $("#sumTxt").textContent = `${$("#nightLen").value === "long" ? "Lång" : "Kort"} kväll · Frågesport → Händelser → Ljud → Låtar${$("#tts").value === "on" ? " · Uppläsning" : ""}`; return; }
  if (!quiz) { $("#sumTxt").textContent = ""; $("#setTitle").textContent = "Inställningar"; return; }
  $("#setTitle").textContent = `Inställningar för ${deckName || quiz.title}`;
  const p = [];
  if (isTL()) {
    p.push(LBL[$("#tlVariant").value]);
    if (!$("#optRow").classList.contains("hidden")) p.push(LBL[$("#optMode").value]);
    if (!$("#catRow").classList.contains("hidden")) p.push(LBL[$("#catMode").value]);
    if ($("#tokens").value === "on") p.push("Polletter");
    p.push(`${tlTime} s`, `först till ${quiz.target}`);
  } else {
    p.push(`${$("#qCount").value} frågor`);
    if ($("#tts").value === "on") p.push("Uppläsning");
    if ($("#blitz").value === "on") p.push("Blixtfinal");
    if (!$("#catRow").classList.contains("hidden")) p.push(LBL[$("#catMode").value]);
  }
  $("#sumTxt").textContent = p.join(" · ");
  $("#pickHint").textContent = isTL() && $("#catMode").value === "player" && !$("#catRow").classList.contains("hidden") && $("#tlVariant").value !== "turn"
    ? "Förra spelaren väljer kategori fungerar bara i En i taget – annars snurrar hjulet." : "";
}
// Inställningar för valt spel: visa bara de val som hör till spelet
let tlTime = null;
function tlOpts() {
  const tl = isTL(), hasOpts = tl && quiz.cards.some(c => c.options);
  $("#modeRow").classList.toggle("hidden", !tl);
  $("#timeRow").classList.toggle("hidden", !tl);
  $("#catRow").classList.toggle("hidden", !quiz.categories);
  $("#optRow").classList.toggle("hidden", !hasOpts);
  $("#qRow").classList.toggle("hidden", tl);
  $("#blitzRow").classList.toggle("hidden", tl);
  $("#tokRow").classList.toggle("hidden", !tl);
  if (tl) setSeg("tokens", quiz.tokens ? "on" : "off");     // förvalt enligt spelet, kan ändras
  $("#ttsRow").classList.remove("hidden"); setSeg("tts", $("#tts").value || "off");
  if (!tl) setSeg("blitz", $("#blitz").value || "on");
  setSeg("tlVariant", $("#tlVariant").value || "all");
  setSeg("catMode", $("#catMode").value || "random");
  if (hasOpts) setSeg("optMode", "after");                  // alternativen kommer efter att man placerat kortet
  if (tl) { tlTime = quiz.time; $("#tVal").textContent = tlTime; }
  else {
    const n = quiz.questions.length;
    $("#qCount").value = Math.min(15, n); $("#qVal").textContent = $("#qCount").value;
    $("#qHelp").textContent = `Slumpas ur ${n} frågor.`;
  }
  summary();
}
const stepT = d => { if (tlTime == null) return; tlTime = Math.min(Math.max(tlTime + d, 10), 120); $("#tVal").textContent = tlTime; summary(); };
$("#tMinus").onclick = () => stepT(-5); $("#tPlus").onclick = () => stepT(5);
const stepQ = d => { if (!quiz || isTL()) return; const n = quiz.questions.length, v = Math.min(Math.max((+$("#qCount").value || 15) + d, 1), n); $("#qCount").value = v; $("#qVal").textContent = v; summary(); };
$("#qMinus").onclick = () => stepQ(-5); $("#qPlus").onclick = () => stepQ(5);
$("#exampleBtn").onclick = async () => { ownFile(); setQuiz(await (await fetch("exempel-fragor.json")).json()); };

// ---------- Rum ----------
function newCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  return Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join("");
}
$("#createBtn").onclick = async () => {
  $("#createBtn").disabled = true;
  if (nightMode) {
    try { await loadRound(0, $("#nightLen").value === "long" ? "long" : "short"); }
    catch (e) { $("#createBtn").disabled = false; return alert("Kunde inte hämta spelen: " + e.message); }
  }
  for (let i = 0; i < 8; i++) {
    const c = newCode();
    const r = await runTransaction(ref(db, `rooms/${c}/meta`), cur => cur ? undefined : { hostUid: uid, createdAt: Date.now(), title: quiz.title });
    if (r.committed) {
      code = c;
      if (nightMode) { /* rundan är redan förberedd av loadRound */ }
      else if (isTL()) {
        quiz.order = shuffle(quiz.cards.map((_, k) => k));
        quiz.variant = $("#tlVariant")?.value === "turn" ? "turn" : "all";
        quiz.tokens = $("#tokens")?.value === "on";
        quiz.turnOrder = []; quiz.turnPos = -1; quiz.lastStealer = null; quiz.keepActive = false;
        if (tlTime) quiz.time = tlTime;
        const cm = $("#catMode")?.value || "random";
        quiz.catMode = quiz.categories && cm !== "off" ? (cm === "player" && quiz.variant === "turn" ? "player" : "random") : null;
        const om = $("#optMode")?.value;
        quiz.optMode = quiz.cards.some(c => c.options) && (om === "after" || om === "never") ? om : "direct";
      }
      if (!nightMode && !isTL()) {                     // slumpa fram valt antal frågor ur paketet
        quiz.pool = quiz.pool || quiz.questions;
        quiz.pick = Math.min(Math.max(parseInt($("#qCount")?.value) || quiz.pool.length, 1), quiz.pool.length);
        const cm = $("#catMode")?.value || "random";
        quiz.catMode = quiz.categories && cm !== "off" ? cm : null;
        quiz.chooserPos = -1;
        // Med kategorier väljs varje fråga ur hela paketet när kategorin är bestämd
        quiz.questions = quiz.catMode ? shuffle([...quiz.pool]) : shuffle([...quiz.pool]).slice(0, quiz.pick);
        quiz.total = quiz.catMode ? quiz.pick : null;
        quiz.blitz = $("#blitz")?.value !== "off";
        quiz.night = null;
      }
      quiz.auto = false;                               // programledaren är borttagen
      quiz.tts = $("#tts")?.value === "on";
      if (!nightMode) quiz.game = deckName;
      await set(ref(db, `rooms/${code}/state`), lobbyState());
      save(); return openGame();
    }
  }
  alert("Kunde inte skapa rum. Försök igen.");
  $("#createBtn").disabled = false;
};
$("#resumeBtn").onclick = () => openGame();

function openGame() {
  $("#vLoad").classList.add("hidden"); $("#vGame").classList.remove("hidden");
  $("#codeChip").textContent = code; $("#codeChip").classList.remove("hidden");
  $("#codeTxt").textContent = code;
  const tv = new URL("tv.html?r=" + code, joinUrl(code).split("?")[0]).href;
  $("#tvUrl").textContent = tv;
  $("#cattCmd").textContent = `catt cast_site ${tv}`;
  $("#joinUrl").textContent = joinUrl(code).replace(/^https?:\/\//, "").split("?")[0];
  $("#gTitle").textContent = quiz?.title || "";
  tvOpen = null;
  $("#tvToggle").onclick = () => { tvOpen = $("#tvPanel").classList.contains("hidden"); showTv(); };
  $("#qrSmall").innerHTML = qrSvg(joinUrl(code), 4);
  $("#openTv").onclick = () => window.open(tv, "_blank");
  $("#copyTv").onclick = () => navigator.clipboard?.writeText(tv).then(() => { $("#copyTv").textContent = "Kopierad ✓"; });
  keepAwake();
  unsubs.forEach(u => u()); unsubs = [];
  unsubs.push(onValue(ref(db, `rooms/${code}/players`), s => { players = s.val() || {}; assignColors(); renderPlayers(); checkAllAnswered(); }));
  unsubs.push(onValue(ref(db, `rooms/${code}/state`), s => { state = s.val(); renderControls(); }));
  unsubs.push(onValue(ref(db, `rooms/${code}/meta`), s => { if (!s.exists()) reset(); }));
  // Spelledare: en spelare som får trycka "Nästa" på sin mobil
  lastCmd = null;
  unsubs.push(onValue(ref(db, `rooms/${code}/leader`), s => { leader = s.val(); renderPlayers(); }));
  unsubs.push(onValue(ref(db, `rooms/${code}/cmd`), s => {
    const c = s.val();
    if (lastCmd === null) { lastCmd = c?.n || 0; return; }
    if (!c || c.n <= lastCmd) return;
    lastCmd = c.n; leaderCmd(c);
  }));
}

let leader = null, lastCmd = null, autoNext = null, tvOpen = null;
// TV-länken visas i lobbyn och annars bara när man trycker "Visa på TV"
function showTv() {
  const open = tvOpen ?? state?.phase === "lobby";
  $("#tvPanel").classList.toggle("hidden", !open);
  $("#tvToggle").setAttribute("aria-expanded", String(open));
}
const PCOL = ["#f5b301", "#22d3ee", "#f472b6", "#4ade80", "#a78bfa", "#fb923c", "#60a5fa", "#f87171"];
async function leaderCmd(c) {
  if (!state || !quiz || busy) return;
  if (c.ph !== state.phase || (c.q || "") !== (state.qKey || "")) return; // gammalt eller dubbelt tryck
  busy = true;
  try {
    const i = state.qIndex ?? -1, last = i >= total() - 1 || (isTL() && !!state.winner);
    if (state.phase === "lobby") await startGame();
    else if (state.phase === "media") await startAnswering();
    else if (state.phase === "question") await reveal();
    else if (state.phase === "spin") await chooseCat(i, state.cat);
    else if (state.phase === "reveal" || state.phase === "leaderboard") await (last ? finish() : goQuestion(i + 1));
  } catch (e) { console.error(e); }
  busy = false;
}

function reset() {
  unsubs.forEach(u => u()); unsubs = []; clearInterval(tick); clearTimeout(autoTimer);
  localStorage.removeItem(LS); location.href = location.pathname;
}
$("#endBtn").onclick = async () => {
  if (!confirm("Avsluta spelet och ta bort rummet?")) return;
  await remove(ref(db, `rooms/${code}`)); reset();
};

// ---------- Spelare ----------
// Varje ny spelare får en egen färg (0–7) som TV:n, mobilen och värdsidan använder
function assignColors() {
  const used = new Set(Object.values(players).map(p => p?.c).filter(c => c != null));
  const upd = {};
  Object.entries(players).filter(([, p]) => p && p.name && p.c == null).forEach(([id]) => {
    let k = 0; while (used.has(k) && k < PCOL.length) k++;
    if (k >= PCOL.length) k = used.size % PCOL.length;
    used.add(k); upd[`players/${id}/c`] = k;
  });
  if (Object.keys(upd).length) update(ref(db, `rooms/${code}`), upd).catch(() => {});
}
function sortedPlayers() {
  return Object.entries(players).filter(([, p]) => p && p.name)
    .map(([id, p]) => ({ id, ...p, score: p.score || 0 }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
function renderPlayers() {
  const list = sortedPlayers();
  $("#pCount").textContent = list.length;
  const key = state?.qKey, asking = state?.phase === "question" && state.step !== "cat";
  const nAns = Object.keys(answers).length;
  const byName = [...list].sort((x, y) => x.name.localeCompare(y.name));
  const col = id => players[id]?.c != null ? PCOL[players[id].c % PCOL.length] : "#8b96b5";   // samma färg som på TV:n och mobilen
  $("#pTable").innerHTML = list.map(p => {
    const notes = [p.id === leader ? `<span class="lead">Spelledare</span>` : "", asking ? (answers[p.id] ? `<span class="ok">Har svarat</span>` : `<span>Väntar</span>`) : ""].filter(Boolean).join(" · ");
    return `<div class="prow"><div class="pav" style="background:${col(p.id)}">${esc(p.name.slice(0, 1).toUpperCase())}</div>
      <div class="pnm"><b>${esc(p.name)}</b><span>${notes || "&nbsp;"}</span></div>
      <div class="psc">${p.score}</div>
      <button class="pkick" data-kick="${p.id}" aria-label="Ta bort ${esc(p.name)}">✕</button></div>`;
  }).join("") || `<p class="muted">Inga spelare än.</p>`;
  $("#pTable").querySelectorAll("[data-kick]").forEach(b => b.onclick = () => {
    const p = players[b.dataset.kick];
    if (confirm(`Ta bort ${p?.name}?`)) remove(ref(db, `rooms/${code}/players/${b.dataset.kick}`));
  });
  // Spelledare: ett tryck på ett namn
  const lc = $("#leadChips");
  lc.innerHTML = [{ id: "", name: "Ingen" }, ...byName].map(p => {
    const on = (p.id || null) === (leader || null);
    return `<button class="${on ? "on" : ""}" aria-pressed="${on}" data-lead="${p.id}">${p.id === leader ? "👑 " : ""}${esc(p.name)}</button>`;
  }).join("");
  lc.querySelectorAll("[data-lead]").forEach(b => b.onclick = () => set(ref(db, `rooms/${code}/leader`), b.dataset.lead || null));
  $("#lobbyCount").textContent = `${list.length} spelare har anslutit.`;
  $("#ansCount").textContent = key && asking ? `${nAns} har svarat` : "";
  $("#ansBox").classList.toggle("hidden", !asking);
  if (asking) {
    const n = Math.max(list.length, 1);
    $("#ansTxt").innerHTML = `<b>${nAns} av ${list.length}</b> har svarat`;
    $("#ansBar").style.width = Math.min(100, nAns / n * 100) + "%";
  }
}

// ---------- Spelflöde ----------
function btn(label, fn, cls = "") {
  const b = document.createElement("button"); b.textContent = label; if (cls) b.className = cls;
  b.onclick = async () => { if (busy) return; busy = true; b.disabled = true; try { await fn(); } catch (e) { alert(e.message); } busy = false; b.disabled = false; };
  return b;
}
function renderControls() {
  if (!state) return;
  const c = $("#controls"); c.innerHTML = "";
  clearInterval(tick);
  if (ansUnsub) { ansUnsub(); ansUnsub = null; }
  const ph = state.phase, i = state.qIndex ?? -1, q = quiz && i >= 0 && ph !== "spin" && state.step !== "cat" ? itemAt(i) : null;
  const last = !quiz || i >= total() - 1 || (isTL() && !!state.winner);
  $("#lobbyBox").classList.toggle("hidden", ph !== "lobby");
  showTv();
  const stepIx = { lobby: 0, spin: 1, media: 1, question: 1, reveal: 2, leaderboard: 3, final: 3 }[ph] ?? 1;
  $("#steps").innerHTML = ["Lobby", isTL() ? "Kort" : "Fråga", "Svar", ph === "final" ? "Slut" : "Topplista"]
    .map((l, k) => `<div class="${k === stepIx ? "cur" : k < stepIx ? "done" : ""}"${k === stepIx ? ' aria-current="step"' : ""}>${l}</div>`).join("");
  $("#turnInfo").textContent = isTurn() && state.activeName && ph !== "lobby" && ph !== "final" ? `${gen(state.activeName)} tur` : "";
  $("#qPreview").classList.toggle("hidden", !q || ph === "lobby" || ph === "final");
  if (q) {
    if (isTL()) {
      $("#pvAnswer").textContent = `${q.year} · ${q.title}${q.sub ? " – " + q.sub : ""}`;
      $("#pvText").textContent = `${state.catLabel ? state.catLabel : ""}${q.options ? `${state.catLabel ? " · " : ""}Bonus: ${q.options[q.correct]}` : ""}`;
    } else {
      $("#pvAnswer").textContent = `${SHAPES[q.correct]} ${q.options[q.correct]}`;
      $("#pvText").textContent = q.text;
    }
  }
  const titles = { spin: "🎡 Hjulet snurrar", lobby: "Väntar på spelare", media: "Klippet visas", question: "Svarstid pågår", reveal: "Rätt svar visas", leaderboard: "Topplista", final: "Spelet är slut" };
  if (isTurn() && ph === "question") titles.question = state.step === "cat" ? `🎯 ${state.chooserName || state.activeName} väljer kategori åt ${state.activeName}` : state.step === "steal" ? `🙋 ${state.stealerName} gissar` : state.step === "bonus" ? "🎵 Bonusfråga" : `🎯 ${gen(state.activeName)} tur`;
  if (!isTurn() && ph === "question" && state.step === "bonus") titles.question = "🎵 Bonusfråga";
  if (!isTL() && ph === "question" && state.step === "cat") titles.question = `🎯 ${state.chooserName} väljer kategori åt alla`;
  $("#phaseTitle").textContent = titles[ph] || ph;
  const unit = isTL() ? "Kort" : "Fråga";
  $("#phaseInfo").textContent = q ? `${unit} ${i + 1} av ${total()}` : ph === "lobby" ? "Spelrummet är öppet" : "";
  if (!quiz) { c.innerHTML = `<p class="result-bad">Frågorna finns inte på den här enheten. Avsluta spelet och skapa ett nytt.</p>`; return; }

  if (ph === "lobby") {
    if (state.yt) { const n = document.createElement("p"); n.className = "muted"; n.textContent = "🔊 Starta ljudet på TV:n först – tryck ▶ i rutan på TV-bilden tills det står ”Ljudet är på”."; c.append(n); }
    if (!state.intro) c.append(btn("Starta spelet ▶", startGame));
    else {
      const n = document.createElement("p"); n.className = "muted"; n.textContent = "📺 TV:n visar hur spelet går till."; c.append(n);
      c.append(btn("Första frågan ▶", () => goQuestion(0)), btn("Tillbaka till lobbyn", () => update(ref(db, `rooms/${code}/state`), { intro: null }), "ghost"));
    }
  }
  if (ph === "spin") c.append(btn("Fortsätt ▶", () => chooseCat(i, state.cat)));
  if (ph === "media") {
    c.append(btn("Visa svarsalternativ ▶", startAnswering), btn("Spela klippet igen ↺", replay, "ghost"));
    if (isTL() && q?.media?.type === "youtube") c.append(btn("Hoppa över låten ⏭", skipCard, "ghost"));
  }
  if (ph === "question") {
    answers = {};
    ansUnsub = (onValue(ref(db, `rooms/${code}/answers/${state.qKey}`), s => { answers = s.val() || {}; renderPlayers(); checkAllAnswered(); }));
    c.append(state.step === "cat" ? btn("Slumpa kategori 🎲", reveal, "ghost") : btn("Visa svaret ▶", reveal));
    if (q && q.media && q.media.type !== "image") c.append(btn("Spela klippet igen ↺", replay, "ghost"));
    if (isTL() && q?.media?.type === "youtube" && state.step !== "bonus") c.append(btn("Hoppa över låten ⏭", skipCard, "ghost"));
    tick = setInterval(() => {
      const left = state.startAt + state.duration * 1000 - serverNow();
      $("#phaseInfo").textContent = `${unit} ${i + 1} av ${total()}`;
      $("#timeLeft").textContent = Math.max(0, Math.ceil(left / 1000));
      if (left <= 0) reveal();
    }, 250);
  }
  if (ph === "reveal") c.append(btn("Visa topplista ▶", () => update(ref(db, `rooms/${code}/state`), { phase: "leaderboard" })));
  if (ph === "reveal" || ph === "leaderboard") c.append(btn(last ? "Visa slutresultat 🏆" : (isTL() ? "Nästa kort ▶" : "Nästa fråga ▶"), () => last ? finish() : goQuestion(i + 1), ph === "reveal" ? "ghost" : ""));
  if (ph === "final" && quiz.night) {
    const last = quiz.night.idx >= NIGHT.length - 1;
    if (!last) c.append(btn(`Nästa runda: ${NIGHT[quiz.night.idx + 1].name} ▶`, () => goRound(quiz.night.idx + 1)));
    else c.append(btn("Ny spelkväll", () => goRound(0, true), "ghost"));
  }
  else if (ph === "final") c.append(btn(isTL() ? "Spela igen med samma kort" : quiz.pool && quiz.pick < quiz.pool.length ? "Spela igen med nya slumpade frågor" : "Spela igen med samma frågor", restart, "ghost"));
  clearTimeout(autoNext);
  if (quiz.auto && ph === "reveal") {
    const key = state.qKey;
    autoNext = setTimeout(async () => {
      if (state?.phase !== "reveal" || state.qKey !== key || busy) return;
      busy = true;
      try { await (last ? finish() : goQuestion(i + 1)); } catch (e) { console.error(e); }
      busy = false;
    }, (state.winner ? 14 : isTurn() ? 12 : 11) * 1000);
  }
  renderPlayers();
}

function publicQuestion(q) {
  return { text: q.text, options: q.options, image: q.image, media: q.media };
}
async function goQuestion(i) {
  clearTimeout(autoTimer);
  if (quiz.catMode && quiz.categories) return goCategory(i);
  return isTL() ? goCard(i) : goQ(i);
}
async function goQ(i, cat = null) {
  const q = quiz.questions[i];
  // Blixtfinal: de tre sista frågorna har kortare tid och dubbla poäng
  const blitz = !!quiz.blitz && total() > 3 && i >= total() - 3;
  const base = { qIndex: i, qKey: "q" + i, total: total(), question: publicQuestion(q), replay: 0, correct: null, counts: null, startAt: null, duration: blitz ? Math.max(8, Math.round(q.time * .6)) : q.time, auto: !!quiz.auto, blitz, tts: !!quiz.tts, game: gameName(),
    catLabel: cat, cats: null, step: null, chooser: null, chooserName: null };
  if (q.media && q.media.when === "before") {
    await set(ref(db, `rooms/${code}/state`), { ...base, phase: "media" });
    const len = (q.media.end ?? 0) - (q.media.start ?? 0);
    if (len > 0) autoTimer = setTimeout(() => { if (state?.phase === "media" && state.qIndex === i) startAnswering(); }, (len + 2) * 1000);
  } else {
    await set(ref(db, `rooms/${code}/state`), { ...base, phase: "question", startAt: serverTimestamp() });
  }
}
// Tidslinje: dela ut startkort till nya spelare och visa nästa kort
function dealStart(upd) {
  const years = quiz.cards.map(k => k.year), lo = Math.min(...years), hi = Math.max(...years);
  sortedPlayers().forEach(p => {
    if (!Array.isArray(p.tl) || !p.tl.length) {
      const y = lo + Math.floor(Math.random() * (hi - lo + 1));
      upd[`players/${p.id}/tl`] = [{ y, t: "Startkort" }];
      upd[`players/${p.id}/score`] = 1;
      if (quiz.tokens) upd[`players/${p.id}/tokens`] = 2;     // alla börjar med 2 polletter
    }
  });
}
// En i taget: nästa spelare blir aktiv (eller samma igen vid extra tur / överhoppad låt)
function nextActive(upd) {
  const ids = sortedPlayers().map(p => p.id);
  quiz.turnOrder = (quiz.turnOrder || []).filter(id => ids.includes(id));
  ids.forEach(id => { if (!quiz.turnOrder.includes(id)) quiz.turnOrder.push(id); });
  if (!quiz.turnOrder.length) throw new Error("Inga spelare har anslutit ännu.");
  if (!(quiz.keepActive && quiz.turnPos >= 0 && quiz.turnPos < quiz.turnOrder.length))
    quiz.turnPos = ((quiz.turnPos ?? -1) + 1) % quiz.turnOrder.length;
  quiz.keepActive = false;
  save();
  const aid = quiz.turnOrder[quiz.turnPos];
  return activeInfo(aid, upd);
}
// Kategorin väljs av förra spelaren i turordningen, aldrig av den som själv ska spela kortet.
// Är man bara en spelare väljer man själv.
function chooserInfo() {
  const o = quiz.turnOrder || [], n = o.length;
  const cid = n > 1 ? o[(quiz.turnPos - 1 + n) % n] : o[quiz.turnPos];
  return { chooser: cid || null, chooserName: players[cid]?.name || "" };
}
function activeInfo(aid, upd) {
  const ap = players[aid] || {};
  const atl = upd[`players/${aid}/tl`] || (Array.isArray(ap.tl) ? ap.tl : []);
  return { step: "place", active: aid, activeName: ap.name || "", activeTl: atl,
    activeSlot: null, activeGuess: null, stealer: null, stealerName: null, bought: null };
}
const tok = id => players[id]?.tokens || 0;
const optMode = () => quiz?.optMode || "direct";
// Bonusfråga (dolda svarsalternativ): visa alternativen först för den/de som placerat rätt
async function startBonus(i, ids) {
  const c = itemAt(i);
  await update(ref(db, `rooms/${code}/state`), {
    step: "bonus", qKey: `q${i}b`, bonusIds: ids,
    question: { ...state.question, text: c.kind === "song" ? "🎵 Bonus: vilken låt är det?" : "🔊 Bonus: vad är det?", options: c.options },
    startAt: serverTimestamp(), duration: 15
  });
}
const ins = (tl, Y, t, a) => { const k = tl.findIndex(x => x.y > Y); const e = { y: Y, t }; if (a) e.a = 1; tl.splice(k < 0 ? tl.length : k, 0, e); };
// Kategorier: vilka har kort kvar, och lägg ett kort ur vald kategori på plats i
const deckList = () => isTL() ? quiz.order : quiz.questions;
const catAt = j => isTL() ? quiz.cards[quiz.order[j]].cat : quiz.questions[j].cat;
function catsLeft(i) {
  const n = {};
  for (let j = i; j < deckList().length; j++) { const c = catAt(j); if (c && quiz.categories[c]) n[c] = 1; }
  return Object.keys(quiz.categories).filter(k => n[k]);
}
function useCat(i, cat) {
  const L = deckList();
  for (let j = i; j < L.length; j++)
    if (catAt(j) === cat) { [L[i], L[j]] = [L[j], L[i]]; break; }
  save();
}
// Frågesport: spelarna turas om att välja kategori åt alla
function quizChooser() {
  const list = sortedPlayers().sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) return { chooser: null, chooserName: "" };
  quiz.chooserPos = ((quiz.chooserPos ?? -1) + 1) % list.length; save();
  const p = list[quiz.chooserPos];
  return { chooser: p.id, chooserName: p.name };
}
function tlBase(i) {
  return { mode: "timeline", variant: quiz.variant || "all", target: quiz.target, title: quiz.title, qIndex: i, total: total(), replay: 0,
    tokens: !!quiz.tokens, extraTurn: !!quiz.extraTurn, winner: null, reveal: null, auto: false, tts: !!quiz.tts, game: gameName() };
}
async function goCategory(i) {
  clearTimeout(autoTimer);
  const keys = catsLeft(i);
  if (keys.length < 2) {
    if (keys[0]) useCat(i, keys[0]);
    const l = keys[0] ? quiz.categories[keys[0]] : null;
    return isTL() ? goCard(i, { cat: l }) : goQ(i, l);
  }
  const cats = keys.map(k => ({ k, l: quiz.categories[k] }));
  const upd = {};
  let base;
  if (isTL()) {
    dealStart(upd);
    base = { ...tlBase(i), qKey: `q${i}c`, question: null, cats, cat: null, catLabel: null };
    if (isTurn()) Object.assign(base, nextActive(upd), chooserInfo());
  } else {
    base = { qIndex: i, qKey: `q${i}c`, total: total(), title: quiz.title, question: null, cats, cat: null, catLabel: null, replay: 0, correct: null, counts: null, auto: false };
    if (quiz.catMode === "player") Object.assign(base, quizChooser());
  }
  if (quiz.catMode === "player" && (isTurn() || (!isTL() && base.chooser))) {
    upd.state = { ...base, phase: "question", step: "cat", startAt: serverTimestamp(), duration: 30 };
  } else {
    const k = Math.floor(Math.random() * cats.length);
    upd.state = { ...base, phase: "spin", cat: k, spinAt: serverTimestamp() };
    autoTimer = setTimeout(() => { if (state?.phase === "spin" && state.qIndex === i) chooseCat(i, k); }, 6000);
  }
  await update(ref(db, `rooms/${code}`), upd);
}
async function chooseCat(i, k) {
  const c = state.cats[k];
  useCat(i, c.k);
  if (!isTL()) return goQ(i, c.l);
  await goCard(i, { keep: isTurn(), cat: c.l });
}
async function resolveCat() {
  if (state?.step !== "cat" || revealing === state.qKey) return;
  revealing = state.qKey; clearInterval(tick);
  const a = answers[state.chooser || state.active], n = state.cats.length;
  const k = a && Number.isInteger(a.choice) && a.choice >= 0 && a.choice < n ? a.choice : Math.floor(Math.random() * n);
  await chooseCat(state.qIndex, k);
}
// Tidslinje: dela ut startkort till nya spelare och visa nästa kort
async function goCard(i, o = {}) {
  const c = itemAt(i);
  const upd = {};
  dealStart(upd);
  const base = {
    ...tlBase(i), qKey: "q" + i, catLabel: o.cat || null, cats: null, chooser: null, chooserName: null, step: null, bonusIds: null,
    question: { text: c.clue, kind: c.kind, media: c.media, image: c.image, options: optMode() === "direct" ? c.options : null },
    duration: quiz.time, startAt: null
  };
  if (isTurn()) Object.assign(base, o.keep && state?.active && players[state.active] ? activeInfo(state.active, upd) : nextActive(upd));
  if (c.media && c.media.when === "before") {
    upd.state = { ...base, phase: "media" };
    await update(ref(db, `rooms/${code}`), upd);
    const len = (c.media.end ?? 0) - (c.media.start ?? 0);
    if (len > 0) autoTimer = setTimeout(() => { if (state?.phase === "media" && state.qIndex === i) startAnswering(); }, (len + 2) * 1000);
  } else {
    upd.state = { ...base, phase: "question", startAt: serverTimestamp() };
    await update(ref(db, `rooms/${code}`), upd);
  }
}
// Låten går inte att spela: lägg kortet åt sidan utan poäng och ta nästa (samma spelare har kvar turen)
async function skipCard() {
  if (!confirm("Hoppa över den här låten? Ingen får poäng för den.")) return;
  clearTimeout(autoTimer);
  const i = state.qIndex;
  quiz.keepActive = isTurn(); save();
  await update(ref(db, `rooms/${code}`), { [`answers/q${i}`]: null });
  if (i + 1 >= total()) return finish();
  return goQuestion(i + 1);
}
async function revealCard() {
  const i = state.qIndex, c = itemAt(i), key = "q" + i, Y = c.year;
  const ans = (await get(ref(db, `rooms/${code}/answers/${key}`))).val() || {};
  const inBonus = state.step === "bonus";
  const bAns = inBonus ? (await get(ref(db, `rooms/${code}/answers/q${i}b`))).val() || {} : {};
  const guessOf = (id, a) => optMode() === "after" ? bAns[id]?.choice : optMode() === "direct" ? a?.guess : null;
  const upd = {};
  let okCount = 0;
  const results = sortedPlayers().map(p => {
    const a = ans[p.id];
    const tl = Array.isArray(p.tl) ? p.tl.slice() : [];
    let ok = false, tk = p.tokens || 0, bought = false;
    if (a && a.choice === -3 && quiz.tokens && tk >= 3) { ins(tl, Y, c.title, c.approx); ok = true; bought = true; tk -= 3; }
    else if (a && Number.isInteger(a.choice) && a.choice >= 0 && a.choice <= tl.length) {
      const s = a.choice;
      ok = (s === 0 || tl[s - 1].y <= Y) && (s === tl.length || Y <= tl[s].y);
      if (ok) tl.splice(s, 0, c.approx ? { y: Y, t: c.title, a: 1 } : { y: Y, t: c.title });
    }
    if (ok) okCount++;
    const guessOk = !!(c.options && a && guessOf(p.id, a) === c.correct && !bought);
    if (guessOk && quiz.tokens) tk = Math.min(5, tk + 1);
    return { ...p, ok, guessOk, bought, tl, tokens: tk, stars: (p.stars || 0) + (guessOk && !quiz.tokens ? 1 : 0), cards: tl.length, answered: !!a };
  }).sort((a, b) => b.cards - a.cards || b.stars - a.stars || a.name.localeCompare(b.name));
  if (optMode() === "after" && c.options && !inBonus) {
    const ids = results.filter(r => r.ok && !r.bought).map(r => r.id);
    if (ids.length) return startBonus(i, ids);
  }
  results.forEach((r, idx) => {
    const prev = results[idx - 1];
    r._rank = prev && prev.cards === r.cards && prev.stars === r.stars ? prev._rank : idx + 1;
    upd[`players/${r.id}/tl`] = r.tl;
    upd[`players/${r.id}/score`] = r.cards;
    upd[`players/${r.id}/stars`] = r.stars;
    if (quiz.tokens) upd[`players/${r.id}/tokens`] = r.tokens;
    upd[`players/${r.id}/last`] = { q: r.answered ? key : null, correct: r.ok, guessOk: r.guessOk, bought: r.bought, rank: r._rank, cards: r.cards };
  });
  const winner = results.find(r => r.cards >= quiz.target);
  upd["state/phase"] = "reveal";
  upd["state/qKey"] = key; upd["state/step"] = null;
  upd["state/question/text"] = c.clue;
  upd["state/reveal"] = { year: Y, approx: c.approx, title: c.title, sub: c.sub || "", answer: c.options && optMode() !== "never" ? c.options[c.correct] : null };
  upd["state/answered"] = Object.keys(ans).length;
  upd["state/okCount"] = okCount;
  upd["state/winner"] = winner ? winner.name : null;
  upd["state/leaderboard"] = results.slice(0, 8).map(r => ({ id: r.id, name: r.name, score: r.cards, stars: r.stars, delta: r.ok ? 1 : 0, rank: r._rank, prev: r.last?.rank ?? null }));
  await update(ref(db, `rooms/${code}`), upd);
}
// En i taget: aktiv spelare har valt – ge snabbaste "Jag vill gissa" chansen
async function afterPlace() {
  if (state?.phase !== "question" || state.step !== "place" || revealing === state.qKey) return;
  revealing = state.qKey;
  clearInterval(tick);
  const ans = (await get(ref(db, `rooms/${code}/answers/${state.qKey}`))).val() || {};
  const a = ans[state.active];
  const slot = a && Number.isInteger(a.choice) && a.choice >= 0 ? a.choice : null;
  const guess = a && Number.isInteger(a.guess) ? a.guess : null;
  if (a && a.choice === -2 && quiz.tokens && tok(state.active) >= 1) {      // hoppa över låten för en pollett
    const i = state.qIndex;
    await update(ref(db, `rooms/${code}/players/${state.active}`), { tokens: tok(state.active) - 1 });
    quiz.keepActive = true; save();
    return i >= total() - 1 ? finish() : goQuestion(i + 1);
  }
  if (a && a.choice === -3 && quiz.tokens && tok(state.active) >= 3) {      // byt 3 polletter mot kortet
    await update(ref(db, `rooms/${code}/state`), { bought: true, activeSlot: null, activeGuess: null });
    state.bought = true;
    return revealTurn();
  }
  const bids = Object.entries(ans)
    .filter(([id, v]) => id !== state.active && v && v.choice === -1 && players[id]?.name && (!quiz.tokens || tok(id) >= 1))
    .map(([id, v]) => ({ id, at: v.at || 0, steals: players[id].steals || 0, last: id === quiz.lastStealer ? 1 : 0 }))
    .sort((x, y) => x.last - y.last || x.steals - y.steals || x.at - y.at);
  if (!bids.length) {
    await update(ref(db, `rooms/${code}/state`), { activeSlot: slot, activeGuess: guess });
    state.activeSlot = slot; state.activeGuess = guess;
    return revealTurn();
  }
  const st = bids[0];
  quiz.lastStealer = st.id; save();
  await update(ref(db, `rooms/${code}`), {
    [`players/${st.id}/steals`]: (players[st.id].steals || 0) + 1,
    ...(quiz.tokens ? { [`players/${st.id}/tokens`]: tok(st.id) - 1 } : {}),
    "state/step": "steal", "state/qKey": `q${state.qIndex}s`, "state/activeSlot": slot, "state/activeGuess": guess,
    "state/stealer": st.id, "state/stealerName": players[st.id].name,
    "state/startAt": serverTimestamp(), "state/duration": 20
  });
}
async function revealTurn() {
  const i = state.qIndex, c = itemAt(i), Y = c.year;
  const fits = (tl, s) => Number.isInteger(s) && s >= 0 && s <= tl.length && (s === 0 || tl[s - 1].y <= Y) && (s === tl.length || Y <= tl[s].y);
  const aTl = Array.isArray(state.activeTl) ? state.activeTl : [];
  const tls = {};
  sortedPlayers().forEach(p => { tls[p.id] = Array.isArray(p.tl) ? p.tl.slice() : []; });
  let gotId = null, how = null;
  if (state.bought && tls[state.active]) { gotId = state.active; how = "buy"; }
  else if (fits(aTl, state.activeSlot) && tls[state.active]) {
    gotId = state.active; how = "active";
  } else if (state.stealer && tls[state.stealer]) {
    const sa = (await get(ref(db, `rooms/${code}/answers/q${i}s/${state.stealer}`))).val();
    if (sa && sa.choice !== state.activeSlot && fits(aTl, sa.choice)) { gotId = state.stealer; how = "steal"; }
  }
  let guess = optMode() === "direct" ? state.activeGuess : null;
  if (optMode() === "after" && c.options && how === "active") {
    if (state.step !== "bonus") return startBonus(i, [state.active]);
    const b = (await get(ref(db, `rooms/${code}/answers/q${i}b/${state.active}`))).val();
    guess = b && Number.isInteger(b.choice) ? b.choice : null;
  }
  if (gotId) ins(tls[gotId], Y, c.title, c.approx);
  const guessOk = !!(c.options && guess === c.correct && !state.bought);
  const upd = {};
  if (quiz.tokens && state.active && players[state.active]) {
    let t = tok(state.active);
    if (state.bought) t -= 3;
    if (guessOk) t = Math.min(5, t + 1);
    upd[`players/${state.active}/tokens`] = Math.max(0, t);
  }
  const results = sortedPlayers().map(p => ({ ...p, tl: tls[p.id], cards: tls[p.id].length,
    stars: (p.stars || 0) + (guessOk && !quiz.tokens && p.id === state.active ? 1 : 0) }))
    .sort((a, b) => b.cards - a.cards || b.stars - a.stars || a.name.localeCompare(b.name));
  results.forEach((r, idx) => {
    const prev = results[idx - 1];
    r._rank = prev && prev.cards === r.cards && prev.stars === r.stars ? prev._rank : idx + 1;
    upd[`players/${r.id}/tl`] = r.tl;
    upd[`players/${r.id}/score`] = r.cards;
    upd[`players/${r.id}/stars`] = r.stars;
    upd[`players/${r.id}/last`] = { q: `q${i}`, correct: r.id === gotId, guessOk: guessOk && r.id === state.active, rank: r._rank, cards: r.cards };
  });
  const winner = results.find(r => r.cards >= quiz.target);
  // Ljud: rätt gissat ljud ger en extra tur
  const extra = !!(quiz.extraTurn && guessOk && !winner);
  if (extra) { quiz.keepActive = true; save(); }
  upd["state/phase"] = "reveal";
  upd["state/question/text"] = c.clue;
  upd["state/step"] = null;
  upd["state/reveal"] = { year: Y, approx: c.approx, title: c.title, sub: c.sub || "", answer: c.options && optMode() !== "never" ? c.options[c.correct] : null,
    gotId, got: gotId ? players[gotId].name : null, how, guessOk, extra };
  upd["state/winner"] = winner ? winner.name : null;
  upd["state/leaderboard"] = results.slice(0, 8).map(r => ({ id: r.id, name: r.name, score: r.cards, stars: r.stars, delta: r.id === gotId ? 1 : 0, rank: r._rank, prev: r.last?.rank ?? null }));
  await update(ref(db, `rooms/${code}`), upd);
}
async function startAnswering() {
  clearTimeout(autoTimer);
  await update(ref(db, `rooms/${code}/state`), { phase: "question", startAt: serverTimestamp() });
}
async function replay() {
  await update(ref(db, `rooms/${code}/state`), { replay: (state.replay || 0) + 1 });
}
function checkAllAnswered() {
  if (state?.phase !== "question") return;
  if (state.step === "cat") { if (answers[state.chooser || state.active]) setTimeout(resolveCat, 400); return; }
  if (isTurn()) {
    const need = state.step === "steal" ? state.stealer : state.active;
    const ch = need && answers[need] ? answers[need].choice : null;
    if (ch !== null && (ch >= 0 || (state.step === "place" && ch <= -2))) setTimeout(reveal, 600);
    return;
  }
  const ids = state.step === "bonus" ? (state.bonusIds || []) : sortedPlayers().map(p => p.id);
  if (ids.length && ids.every(id => answers[id])) setTimeout(reveal, 600);
}

let revealing = null;
async function reveal() {
  if (state?.phase !== "question" || revealing === state.qKey) return;
  if (state.step === "cat") return resolveCat();
  if (isTurn() && state.step === "place") return afterPlace();
  revealing = state.qKey;
  clearInterval(tick);
  if (isTurn()) return revealTurn();
  if (isTL()) return revealCard();
  const i = state.qIndex, q = quiz.questions[i], key = state.qKey;
  const ans = (await get(ref(db, `rooms/${code}/answers/${key}`))).val() || {};
  const dur = state.duration * 1000;
  const counts = q.options.map(() => 0);
  const upd = {};
  const list = sortedPlayers();
  const results = list.map(p => {
    const a = ans[p.id];
    if (a && a.choice >= 0 && a.choice < counts.length) counts[a.choice]++;
    const correct = !!a && a.choice === q.correct;
    const streak = correct ? (p.streak || 0) + 1 : 0;
    const points = a ? calcPoints(correct, a.at - state.startAt, dur, q.points, streak) * (state.blitz ? 2 : 1) : 0;
    return { ...p, correct, streak, points, newScore: p.score + points, answered: !!a, choice: a ? a.choice : null, ms: a ? Math.max(0, a.at - state.startAt) : null };
  }).sort((a, b) => b.newScore - a.newScore || a.name.localeCompare(b.name));
  const fastest = results.filter(r => r.correct).sort((a, b) => a.ms - b.ms)[0];
  results.forEach((r, idx) => {
    const rank = idx > 0 && results[idx - 1].newScore === r.newScore ? results[idx - 1]._rank : idx + 1;
    r._rank = rank;
    upd[`players/${r.id}/score`] = r.newScore;
    upd[`players/${r.id}/streak`] = r.streak;
    // Till mobilen: placering före frågan, svarstid och avstånd till närmaste spelare
    const ahead = results.slice(0, idx).reverse().find(x => x.newScore > r.newScore);
    const behind = results.slice(idx + 1).find(x => x.newScore < r.newScore);
    const extra = { prev: r.last?.rank ?? null,
      ahead: ahead ? { name: ahead.name, gap: ahead.newScore - r.newScore } : null,
      lead: !ahead && behind ? { name: behind.name, gap: r.newScore - behind.newScore } : null };
    upd[`players/${r.id}/last`] = r.answered ? { q: key, correct: r.correct, points: r.points, streak: r.streak, rank, ms: r.ms, fastest: fastest?.id === r.id, ...extra } : { q: null, rank, ...extra };
  });
  upd["state/phase"] = "reveal";
  upd["state/correct"] = q.correct;
  upd["state/counts"] = counts;
  upd["state/answered"] = Object.keys(ans).length;
  upd["state/leaderboard"] = results.slice(0, 8).map(r => ({ id: r.id, name: r.name, score: r.newScore, delta: r.points, rank: r._rank, prev: r.last?.rank ?? null }));
  await update(ref(db, `rooms/${code}`), upd);
}
async function finish() {
  const list = sortedPlayers();
  if (isTL()) list.sort((a, b) => b.score - a.score || (b.stars || 0) - (a.stars || 0) || a.name.localeCompare(b.name));
  const lb = list.map((p, idx) => ({ id: p.id, name: p.name, score: p.score, stars: p.stars || 0, rank: idx + 1 }));
  for (let k = 1; k < lb.length; k++) if (lb[k].score === lb[k - 1].score && lb[k].stars === lb[k - 1].stars) lb[k].rank = lb[k - 1].rank;
  const upd = { "state/phase": "final", "state/leaderboard": lb.slice(0, 10) };
  list.forEach((p, idx) => { upd[`players/${p.id}/last/rank`] = lb[idx].rank; });
  if (quiz.night) {                              // Spelkväll: placeringen ger kvällspoäng
    const nb = list.map((p, idx) => { const add = NIGHT_PTS[lb[idx].rank - 1] ?? 1; return { id: p.id, name: p.name, add, total: (p.night || 0) + add }; })
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
    nb.forEach((r, k) => { r.rank = k > 0 && nb[k - 1].total === r.total ? nb[k - 1].rank : k + 1; upd[`players/${r.id}/night`] = r.total; upd[`players/${r.id}/nightAdd`] = r.add; });
    upd["state/nightBoard"] = nb.slice(0, 10);
    upd["state/night"] = lobbyState().night;
    if (quiz.night.idx >= NIGHT.length - 1) {
      upd["state/nightFinal"] = true;
      upd["state/leaderboard"] = nb.slice(0, 10).map(r => ({ id: r.id, name: r.name, score: r.total, rank: r.rank }));
      nb.forEach(r => { upd[`players/${r.id}/last/rank`] = r.rank; });
    }
  }
  await update(ref(db, `rooms/${code}`), upd);
}
async function restart() {
  if (!confirm("Nollställa poängen och börja om?")) return;
  if (isTL()) { quiz.order = shuffle(quiz.cards.map((_, k) => k)); quiz.turnPos = -1; quiz.lastStealer = null; quiz.keepActive = false; save(); }
  else if (quiz.pool) { quiz.questions = quiz.catMode ? shuffle([...quiz.pool]) : shuffle([...quiz.pool]).slice(0, quiz.pick || quiz.pool.length); quiz.chooserPos = -1; save(); }
  const upd = { answers: null, state: lobbyState() };
  sortedPlayers().forEach(p => {
    upd[`players/${p.id}/score`] = 0; upd[`players/${p.id}/streak`] = 0; upd[`players/${p.id}/last`] = null;
    upd[`players/${p.id}/tl`] = null; upd[`players/${p.id}/stars`] = null; upd[`players/${p.id}/steals`] = null; upd[`players/${p.id}/tokens`] = null;
  });
  revealing = null;
  await update(ref(db, `rooms/${code}`), upd);
}

async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch { /* stöds inte */ }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && code) keepAwake(); });

// ---------- Inloggning ----------
const LOGIN_ERR = {
  "auth/invalid-credential": "Fel e-post eller lösenord.",
  "auth/invalid-email": "Ogiltig e-postadress.",
  "auth/too-many-requests": "För många försök. Vänta en stund och försök igen.",
  "auth/network-request-failed": "Ingen anslutning. Kontrollera nätet."
};
function loginMsg(text, ok = false) { $("#loginErr").className = "small " + (ok ? "result-good" : "result-bad"); $("#loginErr").textContent = text; }
function showLogin() {
  $("#vLogin").classList.remove("hidden"); $("#vLoad").classList.add("hidden"); $("#vGame").classList.add("hidden");
  $("#logoutBtn").classList.add("hidden");
}
async function isAdmin(u) {
  try { return (await get(ref(db, `admins/${u.uid}`))).val() === true; } catch { return false; }
}
async function enterAsAdmin(u) {
  if (!(await isAdmin(u))) {
    showLogin();
    $("#logoutBtn").classList.remove("hidden");
    loginMsg(`Kontot ${u.email} är inte administratör ännu. Användar-id: ${u.uid}`);
    return;
  }
  uid = u.uid;
  $("#vLogin").classList.add("hidden"); $("#vLoad").classList.remove("hidden");
  $("#logoutBtn").classList.remove("hidden"); $("#logoutBtn").title = u.email;
  const saved = JSON.parse(localStorage.getItem(LS) || "null");
  if (saved?.code) {
    const meta = (await get(ref(db, `rooms/${saved.code}/meta`))).val();
    if (meta && meta.hostUid === uid) { code = saved.code; quiz = saved.quiz; $("#resumeBox").classList.remove("hidden"); $("#resumeBtn").textContent = `Återuppta spel ${code}`; }
    else localStorage.removeItem(LS);
  }
}
$("#loginBtn").onclick = async () => {
  const email = $("#loginEmail").value.trim(), pw = $("#loginPw").value;
  if (!email || !pw) return loginMsg("Fyll i e-post och lösenord.");
  $("#loginBtn").disabled = true; loginMsg("");
  try { await enterAsAdmin((await signInWithEmailAndPassword(auth, email, pw)).user); }
  catch (e) { loginMsg(LOGIN_ERR[e.code] || e.message); }
  finally { $("#loginBtn").disabled = false; $("#loginPw").value = ""; }
};
$("#loginPw").addEventListener("keydown", e => { if (e.key === "Enter") $("#loginBtn").click(); });
$("#resetBtn").onclick = async () => {
  const email = $("#loginEmail").value.trim();
  if (!email) return loginMsg("Skriv din e-post först, så skickar vi en länk.");
  try { await sendPasswordResetEmail(auth, email); loginMsg("Om kontot finns har en återställningslänk skickats.", true); }
  catch (e) { loginMsg(LOGIN_ERR[e.code] || e.message); }
};
$("#logoutBtn").onclick = async () => {
  if (code && !confirm("Logga ut? Spelet fortsätter, men du kan bara styra det igen genom att logga in på samma konto.")) return;
  await signOut(auth); location.reload();
};

// ---------- Start ----------
(async () => {
  await auth.authStateReady();
  const u = auth.currentUser;
  if (u && !u.isAnonymous) await enterAsAdmin(u); else showLogin();
})().catch(e => { showLogin(); loginMsg("Kunde inte ansluta: " + e.message); });
