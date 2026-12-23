import {
  db, ref, onValue, set, get, serverTimestamp, signIn, serverNow,
  $, esc, roomFromUrl, COLORS, SHAPES, ordinal
} from "./common.js";
const gen = n => /[sxz]$/i.test(n || "") ? (n || "") : (n || "") + "s";   // genitiv: Dennis tur, Annas tur

let uid, code, me = null, state = null, myAnswerKey = null, tick = null, unsubs = [], localStart = {};
let pick = { tag: null, slot: null, guess: null };
const isTL = () => state?.mode === "timeline";
const isTurn = () => isTL() && state.variant === "turn";
const CATC = ["#e5484d", "#f5b301", "#e05fae", "#3e7bfa", "#2fb36b", "#7c5cff"]; // samma kategorifärger som på TV:n
const scoreTxt = () => isTL() ? `${me.score || 0} kort${me.stars ? " · " + me.stars + "⭐" : ""}${state.tokens ? " · " + (me.tokens || 0) + "🪙" : ""}`
  : `${me.score || 0} p${me.last?.rank ? " · " + ordinal(me.last.rank) : ""}${(me.streak || 0) > 1 ? " · 🔥" + me.streak : ""}`;
// Samma färg för spelaren som på TV:n och värdsidan (räknas fram ur spelarens id)
const PCOL = ["#f5b301", "#22d3ee", "#f472b6", "#4ade80", "#a78bfa", "#fb923c", "#60a5fa", "#f87171"];
const pcol = id => me?.c != null && id === uid ? PCOL[me.c % PCOL.length] : (() => { let h = 2166136261; for (const c of String(id || "")) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return PCOL[((h >>> 0) >>> 7) % PCOL.length]; })();
const ini = n => esc((n || "?").trim().slice(0, 1).toUpperCase());
document.head.insertAdjacentHTML("beforeend", `<style>
#nameInput, #codeInput { min-height: 60px; font-size: 22px; }
#nameBtn, #codeBtn { width: 100%; min-height: 58px; font-size: 20px; }
.mav { display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: var(--pc); color: #0b0f1a; font-style: normal; font-weight: 900; font-size: 12px; margin-right: 6px; vertical-align: middle; }
#meName { display: inline-flex; align-items: center; }
.bigav { display: grid; place-items: center; width: 110px; height: 110px; margin: 18px auto 8px; border-radius: 50%; background: var(--pc); color: #0b0f1a; font-size: 52px; font-weight: 900; box-shadow: 0 0 0 8px rgba(255,255,255,.08); }
.st { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 18px; width: 100%; max-width: 340px; }
.st > div { padding: 12px 14px; border-radius: 16px; background: var(--panel2); border: 1px solid var(--line); text-align: left; }
.st small { display: block; font-size: 12px; color: var(--muted); }
.st b { font-size: 26px; }
.st em { font-style: normal; font-weight: 900; font-size: 14px; margin-left: 6px; }
.st em.up { color: var(--good); } .st em.dn { color: #f87171; }
.gap2 { margin: 10px auto 0; max-width: 340px; padding: 12px 14px; border-radius: 16px; background: rgba(124,92,255,.14); border: 1px solid #7c5cff; font-size: 15px; }
#msgExtra { width: 100%; display: flex; flex-direction: column; align-items: center; }
.cfw { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 5; }
.cfw i { position: absolute; top: -20px; width: 9px; height: 15px; border-radius: 2px; animation: cf 1.8s ease-in forwards; }
@keyframes cf { to { transform: translateY(110vh) rotate(540deg); } }
@media (prefers-reduced-motion: reduce) { .cfw { display: none; } }
</style>`);
function extra(html) { $("#msgExtra").innerHTML = html; }
function stats(l, gapOnly) {
  const mv = l.prev == null || l.prev === l.rank ? "" : l.prev > l.rank ? `<em class="up">▲ ${l.prev - l.rank}</em>` : `<em class="dn">▼ ${l.rank - l.prev}</em>`;
  const gap = l.ahead ? `<b>${l.ahead.gap} poäng</b> efter ${esc(l.ahead.name)}` : l.lead ? `<b>${l.lead.gap} poäng</b> före ${esc(l.lead.name)}` : "";
  const st = gapOnly || !l.rank ? "" : `<div class="st"><div><small>Placering</small><b>${ordinal(l.rank)}</b>${mv}</div><div><small>I rad</small><b>${me.streak || 0} rätt</b></div></div>`;
  return st + (gap ? `<div class="gap2">${gap}</div>` : "");
}
const confetti = () => `<div class="cfw" aria-hidden="true">${Array.from({ length: 24 }, (_, i) =>
  `<i style="left:${(i * 41) % 100}%;background:${PCOL[i % PCOL.length]};animation-delay:${(i % 6) * .12}s"></i>`).join("")}</div>`;
const yr = c => c.a ? `${Math.floor(c.y / 10) * 10}-talet` : String(c.y);       // ungefärliga årtal visas som decennium
const ryr = r => r.approx ? `${Math.floor(r.year / 10) * 10}-talet` : String(r.year);

const views = ["vCode", "vName", "vMsg", "vQ"];
function show(id) { views.forEach(v => $("#" + v).classList.toggle("hidden", v !== id)); }
function msg(icon, title, text = "") {
  document.getElementById("tlMine")?.remove();
  $("#msgIcon").textContent = icon; $("#msgTitle").textContent = title; $("#msgText").textContent = text; $("#msgExtra").innerHTML = ""; show("vMsg");
}

async function start() {
  msg("⏳", "Ansluter…");
  try { uid = (await signIn()).uid; }
  catch (e) { msg("⚠️", "Kunde inte ansluta", e.message); return; }
  code = roomFromUrl() || localStorage.getItem("quiz.room");
  if (code) checkRoom(code); else show("vCode");
}

async function checkRoom(c) {
  const meta = await get(ref(db, `rooms/${c}/meta`)).catch(() => null);
  if (!meta || !meta.exists()) {
    localStorage.removeItem("quiz.room");
    show("vCode"); $("#codeErr").textContent = c && roomFromUrl() ? `Hittar inget spel med koden ${c}.` : "";
    return;
  }
  code = c;
  history.replaceState(null, "", "?r=" + c);
  const p = await get(ref(db, `rooms/${c}/players/${uid}/name`));
  if (p.exists()) return enter();
  $("#roomLbl").textContent = c;
  $("#nameInput").value = (localStorage.getItem("quiz.name") || "").replace(/\d/g, "").trim();
  show("vName");
}

$("#codeBtn").onclick = () => {
  const c = $("#codeInput").value.toUpperCase().replace(/[^A-Z]/g, "");
  if (c.length !== 4) { $("#codeErr").textContent = "Koden har fyra bokstäver."; return; }
  $("#codeErr").textContent = "";
  checkRoom(c).then(() => { if (!$("#vCode").classList.contains("hidden")) $("#codeErr").textContent = `Hittar inget spel med koden ${c}.`; });
};
$("#codeInput").addEventListener("keydown", e => { if (e.key === "Enter") $("#codeBtn").click(); });

$("#nameBtn").onclick = async () => {
  const name = $("#nameInput").value.trim().replace(/\s+/g, " ").slice(0, 20);
  if (!name) { $("#nameErr").textContent = "Skriv ett namn."; return; }
  if (/\d/.test(name)) { $("#nameErr").textContent = "Namnet får inte innehålla siffror."; return; }
  try {
    await set(ref(db, `rooms/${code}/players/${uid}/name`), name);
    localStorage.setItem("quiz.name", name);
    enter();
  } catch (e) { $("#nameErr").textContent = "Kunde inte gå med: " + e.message; }
};
$("#nameInput").addEventListener("keydown", e => { if (e.key === "Enter") $("#nameBtn").click(); });
$("#nameInput").addEventListener("input", e => { const v = e.target.value.replace(/\d/g, ""); if (v !== e.target.value) { e.target.value = v; $("#nameErr").textContent = "Siffror går inte att använda i namnet."; } });

function enter() {
  localStorage.setItem("quiz.room", code);
  unsubs.forEach(u => u()); unsubs = [];
  unsubs.push(onValue(ref(db, `rooms/${code}/players/${uid}`), s => {
    if (!s.exists()) {
      if (me) { me = null; msg("🚪", "Du är inte med i spelet längre", "Värden har tagit bort dig eller avslutat spelet."); localStorage.removeItem("quiz.room"); unsubs.forEach(u => u()); }
      return;
    }
    me = s.val();
    $("#meName").innerHTML = `<i class="mav" style="--pc:${pcol(uid)}">${ini(me.name)}</i>${esc(me.name)}`; $("#meName").classList.remove("hidden");
    $("#meScore").textContent = state ? scoreTxt() : (me.score || 0) + " p"; $("#meScore").classList.remove("hidden");
    render();
  }));
  unsubs.push(onValue(ref(db, `rooms/${code}/state`), s => { state = s.val() || { phase: "lobby" }; render(); leadBar(); }));
  unsubs.push(onValue(ref(db, `rooms/${code}/leader`), s => { isLeader = s.val() === uid; leadBar(); }));
  unsubs.push(onValue(ref(db, `rooms/${code}/meta`), s => {
    if (!s.exists()) { msg("🏁", "Spelet är avslutat", "Tack för att du var med!"); localStorage.removeItem("quiz.room"); unsubs.forEach(u => u()); }
  }));
}

// ---------- Spelledare: knapp för att gå vidare ----------
let isLeader = false;
document.head.insertAdjacentHTML("beforeend", `<style>
#leadBar { position: fixed; left: 0; right: 0; bottom: 0; padding: 10px 16px calc(10px + env(safe-area-inset-bottom)); background: rgba(11,15,26,.94); border-top: 1px solid var(--line); z-index: 20; display: flex; gap: 10px; align-items: center; }
#leadBar button { flex: 1; padding: 14px; font-size: 18px; touch-action: manipulation; }
#leadBar span { font-size: 13px; color: var(--muted); }
body.lead .phone { padding-bottom: 100px; }
</style>`);
function leadBar() {
  let bar = document.getElementById("leadBar");
  const labels = { lobby: state?.intro ? "▶ Första frågan" : "▶ Starta spelet", media: "▶ Visa svarsalternativ", reveal: "▶ Nästa fråga", leaderboard: "▶ Nästa fråga" };
  const ph = state?.phase;
  let label = isLeader && me ? labels[ph] : null;
  if (label && (ph === "reveal" || ph === "leaderboard") && ((state.qIndex ?? 0) >= (state.total ?? 0) - 1 || state.winner)) label = "🏆 Visa slutresultat";
  document.body.classList.toggle("lead", !!label);
  if (!label) { bar?.remove(); return; }
  if (!bar) {
    bar = document.createElement("div"); bar.id = "leadBar";
    bar.innerHTML = `<span>👑 Spelledare</span><button></button>`;
    document.body.append(bar);
  }
  const b = bar.querySelector("button");
  b.textContent = label; b.disabled = false;
  b.onclick = () => {
    b.disabled = true;
    set(ref(db, `rooms/${code}/cmd`), { n: Date.now(), at: serverTimestamp(), ph, q: state.qKey || "" })
      .catch(e => { alert("Kunde inte skicka: " + e.message); b.disabled = false; });
    setTimeout(() => { b.disabled = false; }, 2500);
  };
}

function render() {
  if (!me || !state) return;
  clearInterval(tick);
  const ph = state.phase;
  $("#meScore").textContent = scoreTxt();
  if (isTL()) return renderTL(ph);
  if (ph === "lobby") { msg(state.intro ? "📺" : "🎉", state.intro ? "Snart börjar det!" : `Välkommen ${me.name}!`, state.intro ? "Titta på TV:n – där förklaras hur spelet går till." : "Titta på TV:n. Spelet startar snart."); return extra(`<div class="bigav" style="--pc:${pcol(uid)}">${ini(me.name)}</div><div class="muted" style="font-size:14px">Så här syns du på TV:n</div>`); }
  if (ph === "media") return msg("📺", "Titta och lyssna på TV:n", `Fråga ${state.qIndex + 1} av ${state.total}`);
  if (ph === "spin") return msg("🎡", "Hjulet snurrar…", "Titta på TV:n – vilken kategori blir det?");
  if (ph === "question" && state.step === "cat") return renderCat();
  if (ph === "question") return renderQuestion();
  if (ph === "reveal") {
    const l = me.last || {};
    if (l.q !== state.qKey) { msg("⌛", "Tiden är ute", "Du hann inte svara."); return extra(stats(l)); }
    const secs = l.ms != null ? `Du svarade på ${(l.ms / 1000).toFixed(1).replace(".", ",")} s${l.fastest ? " – snabbast av alla!" : ""}` : "";
    if (l.correct) { msg("✅", `Rätt! +${l.points}`, secs); return extra(stats(l) + confetti()); }
    msg("❌", "Fel svar", "Rätt svar var: " + (state.question?.options?.[state.correct] ?? "")); return extra(stats(l));
  }
  if (ph === "leaderboard") {
    const l = me.last || {};
    msg("🏆", `Du ligger ${ordinal(l.rank || "-")}`, `${me.score || 0} poäng`); return extra(stats(l, true));
  }
  if (ph === "final") {
    const r = (me.last || {}).rank;
    const icon = r === 1 ? "🥇" : r === 2 ? "🥈" : r === 3 ? "🥉" : "🎊";
    if (state.night) return nightMsg(icon, r);
    return msg(icon, r ? `Du kom ${ordinal(r)}!` : "Spelet är slut", `${me.score || 0} poäng`);
  }
}

function renderQuestion() {
  const key = state.qKey;
  const tag = `${code}:${key}:${state.startAt}`;
  const answered = myAnswerKey === tag || localStorage.getItem("quiz.ans") === tag;
  if (answered) return msg("📨", "Svar skickat", "Vänta på att tiden går ut…");
  show("vQ");
  const q = state.question || {};
  $("#qNum").textContent = `${state.blitz ? "⚡ Blixtfinal ×2 · " : ""}Fråga ${state.qIndex + 1} av ${state.total}${state.catLabel ? " · " + state.catLabel : ""}`;
  $("#qText").textContent = q.text || "";
  const box = $("#qAnswers");
  box.className = "answers" + ((q.options || []).length <= 2 ? " two" : "");
  box.innerHTML = (q.options || []).map((o, i) =>
    `<button data-i="${i}" style="background:${COLORS[i]}"><span class="shape">${SHAPES[i]}</span>${esc(o)}</button>`).join("");
  // Både pointerup och click, så att tryck alltid registreras (iOS Safari).
  box.querySelectorAll("button").forEach(b => {
    const go = e => { e.preventDefault(); answer(+b.dataset.i, key, tag); };
    b.addEventListener("pointerup", go);
    b.addEventListener("click", go);
  });
  // Nedräkningen utgår från mobilens egen klocka när frågan dök upp, så att en
  // felställd klocka aldrig låser knapparna. Servern avgör om svaret kom i tid.
  if (localStart.tag !== tag) {
    const skew = serverNow() - state.startAt;
    localStart = { tag, at: Date.now() - (skew > 0 && skew < state.duration * 1000 ? skew : 0) };
  }
  const end = localStart.at + state.duration * 1000;
  const upd = () => {
    const left = Math.max(0, end - Date.now());
    $("#qLeft").textContent = Math.ceil(left / 1000);
    $("#qBar").style.width = (left / (state.duration * 1000) * 100) + "%";
    if (left <= 0) clearInterval(tick);
  };
  upd(); tick = setInterval(upd, 100);
}

// ---------- Tidslinje ----------
function tlList() { return Array.isArray(me.tl) ? me.tl : []; }
function tlHtml(list, hiYear) {
  return `<div class="tlist"><div class="tlend">⬆ Äldst</div>${list.map(c =>
    `<div class="tcard${c.y === hiYear ? " hi" : ""}"><b>${yr(c)}</b><span>${esc(c.t)}</span></div>`).join("")}<div class="tlend">⬇ Nyast</div></div>`;
}
// Text på luckorna så att man ser om kortet hamnar före, mellan eller efter
function gapTxt(list, k) {
  if (!list.length) return "Här";
  if (k === 0) return `Före ${yr(list[0])}`;
  if (k === list.length) return `Efter ${yr(list[k - 1])}`;
  return `Mellan ${yr(list[k - 1])} och ${yr(list[k])}`;
}
document.head.insertAdjacentHTML("beforeend", `<style>
.tlend { font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); text-align: center; }
</style>`);
function renderTL(ph) {
  const n = `Kort ${(state.qIndex ?? 0) + 1}`;
  if (ph === "lobby") return msg("🎉", `Välkommen ${me.name}!`, isTurn()
    ? `Tidslinje, en i taget: när det är din tur placerar du kortet i din tidslinje. När någon annan spelar kan du trycka 🙋 Jag vill gissa. Först till ${state.target || 10} kort vinner.`
    : `Tidslinje: placera korten i rätt ordning efter årtal. Först till ${state.target || 10} kort vinner. Titta på TV:n.`);
  if (ph === "media") return msg("🎧", "Lyssna på TV:n", n);
  if (ph === "spin") return msg("🎡", "Hjulet snurrar…", `Titta på TV:n – vilken kategori blir det? ${state.activeName ? `\n🎯 ${gen(state.activeName)} tur` : ""}`);
  if (ph === "question" && state.step === "cat") return renderCat();
  if (ph === "question" && state.step === "bonus") return renderBonus();
  if (ph === "question") return isTurn() ? renderTurnQ() : renderTLQuestion();
  const l = me.last || {}, r = state.reveal || {};
  const plus = state.tokens ? "🪙 +1 pollett" : "⭐";
  if (ph === "reveal" && isTurn()) {
    const what = `${ryr(r)} · ${r.title}${r.sub ? " – " + r.sub : ""}`;
    let icon, title;
    if (r.gotId === uid) { icon = r.how === "buy" ? "🎁" : "✅"; title = r.how === "buy" ? "Du köpte kortet för 3 🪙" : r.how === "steal" ? "Snyggt gissat! Kortet är ditt" : "Rätt plats! Kortet är ditt"; }
    else if (r.got) { icon = r.how === "steal" ? "🙋" : "👏"; title = r.how === "buy" ? `${r.got} köpte kortet` : r.how === "steal" ? `${r.got} tog kortet!` : `${r.got} placerade rätt`; }
    else { icon = "❌"; title = `Ingen fick kortet – det var ${ryr(r)}`; }
    let text = what;
    if (r.answer && state.active === uid && r.how !== "buy") text += r.guessOk ? `\n${plus} Rätt gissat: ${r.answer}` : `\nRätt svar: ${r.answer}`;
    if (r.extra) text += state.active === uid ? "\n🔁 Rätt gissat ljud – du får ett kort till!" : `\n🔁 ${state.activeName} får ett extra kort`;
    if (state.winner) text += `\n🏁 ${state.winner} har nått ${state.target} kort!`;
    msg(icon, title, text);
    $("#msgText").insertAdjacentHTML("afterend", `<div id="tlMine"><div class="tlhint" style="margin-top:12px">Din tidslinje</div>${tlHtml(tlList(), r.gotId === uid ? r.year : null)}</div>`);
    return;
  }
  if (ph === "reveal") {
    const what = `${ryr(r)} · ${r.title}${r.sub ? " – " + r.sub : ""}`;
    let icon, title, text;
    if (l.q !== state.qKey) { icon = "⌛"; title = "Du hann inte svara"; text = what; }
    else if (l.bought) { icon = "🎁"; title = "Du köpte kortet för 3 🪙"; text = what; }
    else if (l.correct) { icon = "✅"; title = "Rätt plats! Kortet är ditt"; text = what; }
    else { icon = "❌"; title = `Fel – det var ${ryr(r)}`; text = what; }
    if (l.q === state.qKey && r.answer && !l.bought) text += l.guessOk ? `\n${plus} Rätt gissat: ${r.answer}` : `\nRätt svar: ${r.answer}`;
    if (state.winner) text += `\n🏁 ${state.winner} har nått ${state.target} kort!`;
    msg(icon, title, text);
    $("#msgText").insertAdjacentHTML("afterend", `<div id="tlMine">${tlHtml(tlList(), l.correct ? r.year : null)}</div>`);
    return;
  }
  if (ph === "leaderboard") return msg("🏆", `Du ligger ${ordinal(l.rank || "-")}`, scoreTxt());
  if (ph === "final") {
    const rk = l.rank;
    const icon = rk === 1 ? "🥇" : rk === 2 ? "🥈" : rk === 3 ? "🥉" : "🎊";
    if (state.night) return nightMsg(icon, rk);
    return msg(icon, rk ? `Du kom ${ordinal(rk)}!` : "Spelet är slut", scoreTxt());
  }
}
// Spelkväll: rundans placering och kvällspoäng
function nightMsg(icon, rk) {
  const n = state.night, nb = state.nightBoard || [], mine = nb.find(r => r.id === uid);
  if (state.nightFinal) return msg(icon, rk ? `Du kom ${ordinal(rk)} ikväll!` : "Spelkvällen är slut", `${me.night || 0} kvällspoäng`);
  return msg(icon, rk ? `${ordinal(rk)} i ${n.name}` : `${n.name} är klar`,
    `+${me.nightAdd || 0} kvällspoäng · totalt ${me.night || 0}` + (mine ? `\nDu ligger ${ordinal(mine.rank)} i kvällen` : "") + (n.next ? `\nNästa runda: ${n.next}` : ""));
}
function renderTLQuestion(opt = {}) {
  const key = state.qKey;
  const tag = `${code}:${key}:${state.startAt}`;
  if (myAnswerKey === tag || localStorage.getItem("quiz.ans") === tag) return msg("📨", "Placering skickad", "Vänta på facit på TV:n…");
  if (pick.tag !== tag) pick = { tag, slot: null, guess: null };
  show("vQ");
  const q = state.question || {}, list = opt.list || tlList();
  $("#qNum").textContent = opt.head || `Kort ${state.qIndex + 1} av ${state.total} · först till ${state.target}`;
  $("#qText").textContent = (state.catLabel ? state.catLabel + " · " : "") + (q.text || "När hände det?");
  const box = $("#qAnswers");
  box.className = "tl";
  const gap = k => k === opt.block
    ? `<button class="gap" disabled>✋ ${gen(esc(state.activeName || ""))} val</button>`
    : `<button class="gap${pick.slot === k ? " sel" : ""}" data-slot="${k}">${pick.slot === k ? "📍 " : "＋ "}${gapTxt(list, k)}</button>`;
  let h = `<div class="tlhint">${opt.hint || "Tryck där kortet passar in i din tidslinje"}</div><div class="tlend">⬆ Äldst</div>${gap(0)}`;
  list.forEach((c, k) => { h += `<div class="tcard"><b>${yr(c)}</b><span>${esc(c.t)}</span></div>${gap(k + 1)}`; });
  h += `<div class="tlend">⬇ Nyast</div>`;
  if (q.options && !opt.noBonus) {
    h += `<div class="tlhint">${state.tokens ? "🪙 Gissa rätt låt = +1 pollett" : "⭐ Bonus (valfritt): vad är det?"}</div><div class="guess">${q.options.map((o, i) =>
      `<button data-g="${i}" class="${pick.guess === i ? "sel" : ""}" style="background:${COLORS[i]}">${esc(o)}</button>`).join("")}</div>`;
  }
  h += `<button id="tlSend" class="primary"${pick.slot === null ? " disabled" : ""}>Lås placering ✔</button>`;
  // Polletter: hoppa över låten (1) eller köp kortet direkt (3)
  const mine = !opt.noBonus && state.tokens, tk = me.tokens || 0;
  if (mine) {
    h += `<div class="tlhint" style="margin-top:14px">🪙 Du har ${tk} polletter</div><div class="row" style="gap:8px">`;
    if (isTurn()) h += `<button id="tkSkip" class="ghost" style="flex:1"${tk < 1 ? " disabled" : ""}>⏭️ Hoppa över (1 🪙)</button>`;
    h += `<button id="tkBuy" class="ghost" style="flex:1"${tk < 3 ? " disabled" : ""}>🎁 Köp kortet (3 🪙)</button></div>`;
  }
  box.innerHTML = h;
  const tap = (el, fn) => { const go = e => { e.preventDefault(); fn(); }; el.addEventListener("pointerup", go); el.addEventListener("click", go); };
  box.querySelectorAll("[data-slot]").forEach(b => tap(b, () => { pick.slot = +b.dataset.slot; renderTLQuestion(); }));
  box.querySelectorAll("[data-g]").forEach(b => tap(b, () => { const g = +b.dataset.g; pick.guess = pick.guess === g ? null : g; renderTLQuestion(); }));
  tap($("#tlSend"), () => { if (pick.slot !== null) answer(pick.slot, key, tag, pick.guess); });
  if ($("#tkSkip")) tap($("#tkSkip"), () => { if ((me.tokens || 0) >= 1) answer(-2, key, tag); });
  if ($("#tkBuy")) tap($("#tkBuy"), () => { if ((me.tokens || 0) >= 3) answer(-3, key, tag); });
  if (localStart.tag !== tag) {
    const skew = serverNow() - state.startAt;
    localStart = { tag, at: Date.now() - (skew > 0 && skew < state.duration * 1000 ? skew : 0) };
  }
  const end = localStart.at + state.duration * 1000;
  clearInterval(tick);
  const upd = () => {
    const left = Math.max(0, end - Date.now());
    $("#qLeft").textContent = Math.ceil(left / 1000);
    $("#qBar").style.width = (left / (state.duration * 1000) * 100) + "%";
    if (left <= 0) clearInterval(tick);
  };
  upd(); tick = setInterval(upd, 100);
}

// Bonusfråga: den/de som placerat rätt gissar vad det är
function renderBonus() {
  const key = state.qKey, tag = `${code}:${key}:${state.startAt}`;
  const q = state.question || {}, what = q.kind === "song" ? "låten" : "vad det är";
  if (!(state.bonusIds || []).includes(uid))
    return msg("🎵", "Bonusfråga", isTurn() ? `${state.activeName} placerade rätt och gissar nu ${what}…` : `De som placerade rätt gissar nu ${what}…`);
  if (myAnswerKey === tag || localStorage.getItem("quiz.ans") === tag) return msg("📨", "Svar skickat", "Vänta på facit på TV:n…");
  show("vQ");
  $("#qNum").textContent = `✅ Rätt årtal! · rätt svar = ${state.tokens ? "+1 🪙" : "+1 ⭐"}`;
  $("#qText").textContent = q.text || "Bonus";
  const box = $("#qAnswers");
  box.className = "answers" + ((q.options || []).length <= 2 ? " two" : "");
  box.innerHTML = (q.options || []).map((o, i) => `<button data-i="${i}" style="background:${COLORS[i]};font-size:18px">${esc(o)}</button>`).join("");
  box.querySelectorAll("button").forEach(b => {
    const go = e => { e.preventDefault(); answer(+b.dataset.i, key, tag); };
    b.addEventListener("pointerup", go); b.addEventListener("click", go);
  });
  if (localStart.tag !== tag) {
    const skew = serverNow() - state.startAt;
    localStart = { tag, at: Date.now() - (skew > 0 && skew < state.duration * 1000 ? skew : 0) };
  }
  const end = localStart.at + state.duration * 1000;
  clearInterval(tick);
  const upd = () => {
    const left = Math.max(0, end - Date.now());
    $("#qLeft").textContent = Math.ceil(left / 1000);
    $("#qBar").style.width = (left / (state.duration * 1000) * 100) + "%";
    if (left <= 0) clearInterval(tick);
  };
  upd(); tick = setInterval(upd, 100);
}

// Kategori: den aktiva spelaren väljer med enkla rutor
function renderCat() {
  const key = state.qKey, tag = `${code}:${key}:${state.startAt}`;
  const cats = state.cats || [];
  const chooser = state.chooser || state.active;
  const forWho = state.activeName || "alla";
  if (chooser !== uid) return msg("🤔", state.active && state.active === uid ? `${state.chooserName} väljer kategori åt dig…` : `${state.chooserName || state.activeName} väljer kategori åt ${forWho}…`, cats.map(c => c.l).join("  ·  "));
  if (myAnswerKey === tag || localStorage.getItem("quiz.ans") === tag) return msg("📨", "Kategori vald", "Titta på TV:n…");
  show("vQ");
  $("#qNum").textContent = !state.active ? `Fråga ${state.qIndex + 1} av ${state.total}` : state.active === uid ? "🎯 Din tur!" : `🎯 ${gen(state.activeName)} tur`;
  $("#qText").textContent = !state.active ? "Välj kategori åt alla" : state.active === uid ? "Välj kategori" : `Välj kategori åt ${state.activeName}`;
  const box = $("#qAnswers");
  box.className = "answers" + (cats.length <= 2 ? " two" : "");
  box.innerHTML = cats.map((c, i) => `<button data-i="${i}" style="background:${CATC[i % CATC.length]};font-size:20px">${esc(c.l)}</button>`).join("");
  box.querySelectorAll("button").forEach(b => {
    const go = e => { e.preventDefault(); answer(+b.dataset.i, key, tag); };
    b.addEventListener("pointerup", go); b.addEventListener("click", go);
  });
  if (localStart.tag !== tag) localStart = { tag, at: Date.now() };
  const end = localStart.at + state.duration * 1000;
  clearInterval(tick);
  const upd = () => {
    const left = Math.max(0, end - Date.now());
    $("#qLeft").textContent = Math.ceil(left / 1000);
    $("#qBar").style.width = (left / (state.duration * 1000) * 100) + "%";
    if (left <= 0) clearInterval(tick);
  };
  upd(); tick = setInterval(upd, 100);
}

// En i taget
function renderTurnQ() {
  const tag = `${code}:${state.qKey}:${state.startAt}`;
  const aTl = Array.isArray(state.activeTl) ? state.activeTl : [];
  if (state.step === "steal") {
    if (state.stealer === uid) return renderTLQuestion({ list: aTl, block: state.activeSlot, noBonus: true,
      head: "🙋 Din chans att gissa!", hint: `Var ska kortet ligga i ${gen(esc(state.activeName))} tidslinje?` });
    msg("🤔", `${state.stealerName} gissar…`, `${state.activeName} har valt – nu får ${state.stealerName} försöka.`);
    $("#msgText").insertAdjacentHTML("afterend", `<div id="tlMine">${tlHtml(aTl, null)}</div>`);
    return;
  }
  if (state.active === uid) return renderTLQuestion({ head: `🎯 Din tur! · först till ${state.target}` });
  const bid = myAnswerKey === tag || localStorage.getItem("quiz.ans") === tag;
  show("vQ");
  $("#qNum").textContent = `🎯 ${gen(state.activeName)} tur`;
  $("#qText").textContent = (state.question || {}).text || "";
  const box = $("#qAnswers");
  box.className = "tl";
  const broke = state.tokens && (me.tokens || 0) < 1;
  box.innerHTML = `<div class="tlhint">${gen(esc(state.activeName))} tidslinje</div>${tlHtml(aTl, null)}` + (bid
    ? `<div class="tlhint" style="font-size:16px;margin-top:14px">🙋 Du vill gissa! Om ${esc(state.activeName)} väljer fel kan du få chansen.</div>`
    : broke ? `<div class="tlhint" style="font-size:16px;margin-top:14px">Du behöver 1 🪙 för att gissa. Gissa rätt låt på din tur för att få polletter.</div>`
    : `<button id="bidBtn" class="primary" style="margin-top:14px;padding:18px;font-size:20px">🙋 Jag vill gissa${state.tokens ? " (1 🪙)" : ""}</button>`);
  const b = $("#bidBtn");
  if (b) { const go = e => { e.preventDefault(); answer(-1, state.qKey, tag); }; b.addEventListener("pointerup", go); b.addEventListener("click", go); }
  if (localStart.tag !== tag) {
    const skew = serverNow() - state.startAt;
    localStart = { tag, at: Date.now() - (skew > 0 && skew < state.duration * 1000 ? skew : 0) };
  }
  const end = localStart.at + state.duration * 1000;
  clearInterval(tick);
  const upd = () => {
    const left = Math.max(0, end - Date.now());
    $("#qLeft").textContent = Math.ceil(left / 1000);
    $("#qBar").style.width = (left / (state.duration * 1000) * 100) + "%";
    if (left <= 0) clearInterval(tick);
  };
  upd(); tick = setInterval(upd, 100);
}

async function answer(choice, key, tag, guess = null) {
  if (myAnswerKey === tag) return;
  myAnswerKey = tag;
  $("#qAnswers").querySelectorAll("button").forEach(b => b.disabled = true);
  if (navigator.vibrate) navigator.vibrate(30);
  const val = { choice, at: serverTimestamp() };
  if (Number.isInteger(guess)) val.guess = guess;
  try {
    await set(ref(db, `rooms/${code}/answers/${key}/${uid}`), val);
    localStorage.setItem("quiz.ans", tag);
    render();
  } catch (e) {
    myAnswerKey = null;
    msg("⌛", "Svaret kom inte fram", "Tiden kan ha tagit slut. (" + (e.code || e.message) + ")");
  }
}

document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); });
start();
