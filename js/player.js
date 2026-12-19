import {
  db, ref, onValue, set, get, serverTimestamp, signIn, serverNow,
  $, esc, roomFromUrl, COLORS, SHAPES, ordinal
} from "./common.js";

let uid, code, me = null, state = null, myAnswerKey = null, tick = null, unsubs = [], localStart = {};

const views = ["vCode", "vName", "vMsg", "vQ"];
function show(id) { views.forEach(v => $("#" + v).classList.toggle("hidden", v !== id)); }
function msg(icon, title, text = "") {
  $("#msgIcon").textContent = icon; $("#msgTitle").textContent = title; $("#msgText").textContent = text; show("vMsg");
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
  $("#nameInput").value = localStorage.getItem("quiz.name") || "";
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
  try {
    await set(ref(db, `rooms/${code}/players/${uid}/name`), name);
    localStorage.setItem("quiz.name", name);
    enter();
  } catch (e) { $("#nameErr").textContent = "Kunde inte gå med: " + e.message; }
};
$("#nameInput").addEventListener("keydown", e => { if (e.key === "Enter") $("#nameBtn").click(); });

function enter() {
  localStorage.setItem("quiz.room", code);
  unsubs.forEach(u => u()); unsubs = [];
  unsubs.push(onValue(ref(db, `rooms/${code}/players/${uid}`), s => {
    if (!s.exists()) {
      if (me) { me = null; msg("🚪", "Du är inte med i spelet längre", "Värden har tagit bort dig eller avslutat spelet."); localStorage.removeItem("quiz.room"); unsubs.forEach(u => u()); }
      return;
    }
    me = s.val();
    $("#meName").textContent = me.name; $("#meName").classList.remove("hidden");
    $("#meScore").textContent = (me.score || 0) + " p"; $("#meScore").classList.remove("hidden");
    render();
  }));
  unsubs.push(onValue(ref(db, `rooms/${code}/state`), s => { state = s.val() || { phase: "lobby" }; render(); }));
  unsubs.push(onValue(ref(db, `rooms/${code}/meta`), s => {
    if (!s.exists()) { msg("🏁", "Spelet är avslutat", "Tack för att du var med!"); localStorage.removeItem("quiz.room"); unsubs.forEach(u => u()); }
  }));
}

function render() {
  if (!me || !state) return;
  clearInterval(tick);
  const ph = state.phase;
  if (ph === "lobby") return msg("🎉", `Välkommen ${me.name}!`, "Titta på TV:n. Spelet startar snart.");
  if (ph === "media") return msg("📺", "Titta och lyssna på TV:n", `Fråga ${state.qIndex + 1} av ${state.total}`);
  if (ph === "question") return renderQuestion();
  if (ph === "reveal") {
    const l = me.last || {};
    if (l.q !== state.qKey) return msg("⌛", "Tiden är ute", "Du hann inte svara.");
    return l.correct
      ? msg("✅", `Rätt! +${l.points}`, l.streak > 1 ? `${l.streak} rätt i rad 🔥` : "")
      : msg("❌", "Fel svar", "Rätt svar var: " + (state.question?.options?.[state.correct] ?? ""));
  }
  if (ph === "leaderboard") {
    const l = me.last || {};
    return msg("🏆", `Du ligger ${ordinal(l.rank || "-")}`, `${me.score || 0} poäng`);
  }
  if (ph === "final") {
    const r = (me.last || {}).rank;
    const icon = r === 1 ? "🥇" : r === 2 ? "🥈" : r === 3 ? "🥉" : "🎊";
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
  $("#qNum").textContent = `Fråga ${state.qIndex + 1} av ${state.total}`;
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

async function answer(choice, key, tag) {
  if (myAnswerKey === tag) return;
  myAnswerKey = tag;
  $("#qAnswers").querySelectorAll("button").forEach(b => b.disabled = true);
  if (navigator.vibrate) navigator.vibrate(30);
  try {
    await set(ref(db, `rooms/${code}/answers/${key}/${uid}`), { choice, at: serverTimestamp() });
    localStorage.setItem("quiz.ans", tag);
    render();
  } catch (e) {
    myAnswerKey = null;
    msg("⌛", "Svaret kom inte fram", "Tiden kan ha tagit slut. (" + (e.code || e.message) + ")");
  }
}

document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); });
start();
