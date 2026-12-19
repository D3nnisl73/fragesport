import {
  db, ref, onValue, set, update, get, remove, serverTimestamp, runTransaction,
  serverNow, $, esc, joinUrl, qrSvg, calcPoints, SHAPES,
  auth, signInWithEmailAndPassword, signOut, sendPasswordResetEmail
} from "./common.js?v=3";

let uid, code, quiz = null, state = null, players = {}, answers = {};
let unsubs = [], ansUnsub = null, tick = null, autoTimer = null, busy = false, wakeLock = null;

const LS = "quiz.host";
const save = () => localStorage.setItem(LS, JSON.stringify({ code, quiz }));
const isTL = () => quiz?.mode === "timeline";
const total = () => isTL() ? quiz.cards.length : quiz.questions.length;
const itemAt = i => isTL() ? quiz.cards[quiz.order[i]] : quiz.questions[i];
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function lobbyState() {
  const st = { phase: "lobby", total: total(), title: quiz.title };
  if (isTL()) { st.mode = "timeline"; st.target = quiz.target; }
  return st;
}

// ---------- Frågor ----------
function normMedia(m, label, defWhen) {
  if (!m) return null;
  const media = { ...m };
  if (!["youtube", "audio", "video", "image"].includes(media.type)) throw new Error(`${label}: okänd mediatyp "${media.type}".`);
  if (media.type === "youtube" && media.id) media.id = ytId(media.id);
  if (media.type === "image") media.when = "during";
  media.when = media.when === "during" || media.when === "before" ? media.when : defWhen;
  return media;
}
const clamp = (v, a, b, d) => Math.min(Math.max(+v || d, a), b);

// Tidslinje (Hitster / Sounder / När då då): kort med årtal som placeras i ordning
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
    return { year, title: String(c.title), sub: c.sub ? String(c.sub) : "", clue, kind, media, image: c.image || null, options, correct };
  });
  return {
    title: data.title || "Tidslinje", mode: "timeline", cards,
    target: clamp(data.target, 3, 30, 10), time: clamp(data.time, 10, 240, 30)
  };
}

function normalize(data) {
  if (data && !Array.isArray(data) && (data.mode === "timeline" || Array.isArray(data.cards))) return normalizeTimeline(data);
  const list = Array.isArray(data) ? data : data.questions;
  if (!Array.isArray(list) || !list.length) throw new Error("Hittar inga frågor (förväntar en lista \"questions\").");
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
      image: q.image || null, media
    };
  });
  return { title: data.title || "Frågesport", questions };
}
function ytId(s) {
  const m = String(s).match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/);
  return m ? m[1] : String(s);
}
function setQuiz(data) {
  try {
    quiz = normalize(data);
    $("#loadInfo").innerHTML = isTL()
      ? `✅ <b>${esc(quiz.title)}</b> · Tidslinje · ${quiz.cards.length} kort · först till ${quiz.target}`
      : `✅ <b>${esc(quiz.title)}</b> · ${quiz.questions.length} frågor`;
    $("#createBtn").disabled = false;
  } catch (e) {
    quiz = null; $("#createBtn").disabled = true;
    $("#loadInfo").innerHTML = `<span class="result-bad">⚠️ ${esc(e.message)}</span>`;
  }
}
$("#file").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { setQuiz(JSON.parse(await f.text())); } catch (err) { setQuiz({ questions: [] }); $("#loadInfo").innerHTML = `<span class="result-bad">⚠️ Filen är inte giltig JSON: ${esc(err.message)}</span>`; }
};
$("#pasteBtn").onclick = () => {
  try { setQuiz(JSON.parse($("#paste").value)); } catch (err) { $("#loadInfo").innerHTML = `<span class="result-bad">⚠️ Ogiltig JSON: ${esc(err.message)}</span>`; }
};
document.querySelectorAll("[data-deck]").forEach(b => b.onclick = async () => {
  try { setQuiz(await (await fetch(b.dataset.deck + "?t=" + Date.now())).json()); }
  catch (err) { $("#loadInfo").innerHTML = `<span class="result-bad">⚠️ Kunde inte hämta kortleken: ${esc(err.message)}</span>`; }
});
$("#exampleBtn").onclick = async () => setQuiz(await (await fetch("exempel-fragor.json")).json());

// ---------- Rum ----------
function newCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  return Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join("");
}
$("#createBtn").onclick = async () => {
  $("#createBtn").disabled = true;
  for (let i = 0; i < 8; i++) {
    const c = newCode();
    const r = await runTransaction(ref(db, `rooms/${c}/meta`), cur => cur ? undefined : { hostUid: uid, createdAt: Date.now(), title: quiz.title });
    if (r.committed) {
      code = c;
      if (isTL()) quiz.order = shuffle(quiz.cards.map((_, k) => k));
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
  $("#joinUrl").textContent = joinUrl(code);
  $("#qrSmall").innerHTML = qrSvg(joinUrl(code), 4);
  $("#openTv").onclick = () => window.open(tv, "_blank");
  $("#copyTv").onclick = () => navigator.clipboard?.writeText(tv).then(() => { $("#copyTv").textContent = "Kopierad ✓"; });
  keepAwake();
  unsubs.forEach(u => u()); unsubs = [];
  unsubs.push(onValue(ref(db, `rooms/${code}/players`), s => { players = s.val() || {}; renderPlayers(); checkAllAnswered(); }));
  unsubs.push(onValue(ref(db, `rooms/${code}/state`), s => { state = s.val(); renderControls(); }));
  unsubs.push(onValue(ref(db, `rooms/${code}/meta`), s => { if (!s.exists()) reset(); }));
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
function sortedPlayers() {
  return Object.entries(players).filter(([, p]) => p && p.name)
    .map(([id, p]) => ({ id, ...p, score: p.score || 0 }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
function renderPlayers() {
  const list = sortedPlayers();
  $("#pCount").textContent = list.length;
  const key = state?.qKey;
  $("#pTable").innerHTML = list.map(p => `<tr>
    <td>${esc(p.name)} ${state?.phase === "question" && answers[p.id] ? "✓" : ""}</td>
    <td style="text-align:right;font-weight:700">${p.score}</td>
    <td style="text-align:right;width:40px"><button class="ghost small" data-kick="${p.id}" style="padding:4px 10px">✕</button></td></tr>`).join("")
    || `<tr><td class="muted">Inga spelare än.</td></tr>`;
  $("#pTable").querySelectorAll("[data-kick]").forEach(b => b.onclick = () => {
    const p = players[b.dataset.kick];
    if (confirm(`Ta bort ${p?.name}?`)) remove(ref(db, `rooms/${code}/players/${b.dataset.kick}`));
  });
  if (key) $("#ansCount").textContent = state.phase === "question" ? `${Object.keys(answers).length} har svarat` : "";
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
  const ph = state.phase, i = state.qIndex ?? -1, q = quiz && i >= 0 ? itemAt(i) : null;
  const last = !quiz || i >= total() - 1 || (isTL() && !!state.winner);
  $("#lobbyBox").classList.toggle("hidden", ph !== "lobby");
  $("#qPreview").classList.toggle("hidden", !q || ph === "lobby" || ph === "final");
  if (q) {
    if (isTL()) {
      $("#pvText").textContent = `${i + 1}. ${q.title}${q.sub ? " – " + q.sub : ""}`;
      $("#pvAnswer").textContent = `Årtal: ${q.year}${q.options ? ` · Bonus: ${q.options[q.correct]}` : ""}`;
    } else {
      $("#pvText").textContent = `${i + 1}. ${q.text}`;
      $("#pvAnswer").textContent = `Rätt svar: ${SHAPES[q.correct]} ${q.options[q.correct]}`;
    }
  }
  const titles = { lobby: "Väntar på spelare", media: "Klippet visas", question: "Svarstid pågår", reveal: "Rätt svar visas", leaderboard: "Topplista", final: "Spelet är slut" };
  $("#phaseTitle").textContent = titles[ph] || ph;
  const unit = isTL() ? "Kort" : "Fråga";
  $("#phaseInfo").textContent = q ? `${unit} ${i + 1}/${total()}` : "";
  if (!quiz) { c.innerHTML = `<p class="result-bad">Frågorna finns inte på den här enheten. Avsluta spelet och skapa ett nytt.</p>`; return; }

  if (ph === "lobby") c.append(btn("Starta spelet ▶", () => goQuestion(0)));
  if (ph === "media") {
    c.append(btn("Visa svarsalternativ ▶", startAnswering), btn("Spela klippet igen ↺", replay, "ghost"));
  }
  if (ph === "question") {
    answers = {};
    ansUnsub = (onValue(ref(db, `rooms/${code}/answers/${state.qKey}`), s => { answers = s.val() || {}; renderPlayers(); checkAllAnswered(); }));
    c.append(btn("Avsluta frågan nu", reveal, "ghost"));
    if (q.media && q.media.type !== "image") c.append(btn("Spela klippet igen ↺", replay, "ghost"));
    tick = setInterval(() => {
      const left = state.startAt + state.duration * 1000 - serverNow();
      $("#phaseInfo").textContent = `${unit} ${i + 1}/${total()} · ${Math.max(0, Math.ceil(left / 1000))} s`;
      if (left <= 0) reveal();
    }, 250);
  }
  if (ph === "reveal") c.append(btn("Visa topplista ▶", () => update(ref(db, `rooms/${code}/state`), { phase: "leaderboard" })));
  if (ph === "reveal" || ph === "leaderboard") c.append(btn(last ? "Visa slutresultat 🏆" : (isTL() ? "Nästa kort ▶" : "Nästa fråga ▶"), () => last ? finish() : goQuestion(i + 1), ph === "reveal" ? "ghost" : ""));
  if (ph === "final") c.append(btn(isTL() ? "Spela igen med samma kort" : "Spela igen med samma frågor", restart, "ghost"));
  renderPlayers();
}

function publicQuestion(q) {
  return { text: q.text, options: q.options, image: q.image, media: q.media };
}
async function goQuestion(i) {
  clearTimeout(autoTimer);
  if (isTL()) return goCard(i);
  const q = quiz.questions[i];
  const base = { qIndex: i, qKey: "q" + i, total: quiz.questions.length, question: publicQuestion(q), replay: 0, correct: null, counts: null, startAt: null, duration: q.time };
  if (q.media && q.media.when === "before") {
    await set(ref(db, `rooms/${code}/state`), { ...base, phase: "media" });
    const len = (q.media.end ?? 0) - (q.media.start ?? 0);
    if (len > 0) autoTimer = setTimeout(() => { if (state?.phase === "media" && state.qIndex === i) startAnswering(); }, (len + 2) * 1000);
  } else {
    await set(ref(db, `rooms/${code}/state`), { ...base, phase: "question", startAt: serverTimestamp() });
  }
}
// Tidslinje: dela ut startkort till nya spelare och visa nästa kort
async function goCard(i) {
  const c = itemAt(i);
  const years = quiz.cards.map(k => k.year), lo = Math.min(...years), hi = Math.max(...years);
  const upd = {};
  sortedPlayers().forEach(p => {
    if (!Array.isArray(p.tl) || !p.tl.length) {
      const y = lo + Math.floor(Math.random() * (hi - lo + 1));
      upd[`players/${p.id}/tl`] = [{ y, t: "Startkort" }];
      upd[`players/${p.id}/score`] = 1;
    }
  });
  const base = {
    mode: "timeline", target: quiz.target, title: quiz.title, qIndex: i, qKey: "q" + i, total: total(), replay: 0,
    question: { text: c.clue, kind: c.kind, media: c.media, image: c.image, options: c.options },
    duration: quiz.time, startAt: null, winner: null
  };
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
async function revealCard() {
  const i = state.qIndex, c = itemAt(i), key = state.qKey, Y = c.year;
  const ans = (await get(ref(db, `rooms/${code}/answers/${key}`))).val() || {};
  const upd = {};
  let okCount = 0;
  const results = sortedPlayers().map(p => {
    const a = ans[p.id];
    const tl = Array.isArray(p.tl) ? p.tl.slice() : [];
    let ok = false;
    if (a && Number.isInteger(a.choice) && a.choice >= 0 && a.choice <= tl.length) {
      const s = a.choice;
      ok = (s === 0 || tl[s - 1].y <= Y) && (s === tl.length || Y <= tl[s].y);
      if (ok) tl.splice(s, 0, { y: Y, t: c.title });
    }
    if (ok) okCount++;
    const guessOk = !!(c.options && a && a.guess === c.correct);
    return { ...p, ok, guessOk, tl, stars: (p.stars || 0) + (guessOk ? 1 : 0), cards: tl.length, answered: !!a };
  }).sort((a, b) => b.cards - a.cards || b.stars - a.stars || a.name.localeCompare(b.name));
  results.forEach((r, idx) => {
    const prev = results[idx - 1];
    r._rank = prev && prev.cards === r.cards && prev.stars === r.stars ? prev._rank : idx + 1;
    upd[`players/${r.id}/tl`] = r.tl;
    upd[`players/${r.id}/score`] = r.cards;
    upd[`players/${r.id}/stars`] = r.stars;
    upd[`players/${r.id}/last`] = { q: r.answered ? key : null, correct: r.ok, guessOk: r.guessOk, rank: r._rank, cards: r.cards };
  });
  const winner = results.find(r => r.cards >= quiz.target);
  upd["state/phase"] = "reveal";
  upd["state/reveal"] = { year: Y, title: c.title, sub: c.sub || "", answer: c.options ? c.options[c.correct] : null };
  upd["state/answered"] = Object.keys(ans).length;
  upd["state/okCount"] = okCount;
  upd["state/winner"] = winner ? winner.name : null;
  upd["state/leaderboard"] = results.slice(0, 8).map(r => ({ name: r.name, score: r.cards, stars: r.stars, delta: r.ok ? 1 : 0, rank: r._rank }));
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
  const ids = sortedPlayers().map(p => p.id);
  if (ids.length && ids.every(id => answers[id])) setTimeout(reveal, 600);
}

let revealing = null;
async function reveal() {
  if (state?.phase !== "question" || revealing === state.qKey) return;
  revealing = state.qKey;
  clearInterval(tick);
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
    const points = a ? calcPoints(correct, a.at - state.startAt, dur, q.points, streak) : 0;
    return { ...p, correct, streak, points, newScore: p.score + points, answered: !!a, choice: a ? a.choice : null };
  }).sort((a, b) => b.newScore - a.newScore || a.name.localeCompare(b.name));
  results.forEach((r, idx) => {
    const rank = idx > 0 && results[idx - 1].newScore === r.newScore ? results[idx - 1]._rank : idx + 1;
    r._rank = rank;
    upd[`players/${r.id}/score`] = r.newScore;
    upd[`players/${r.id}/streak`] = r.streak;
    upd[`players/${r.id}/last`] = r.answered ? { q: key, correct: r.correct, points: r.points, streak: r.streak, rank } : { q: null, rank };
  });
  upd["state/phase"] = "reveal";
  upd["state/correct"] = q.correct;
  upd["state/counts"] = counts;
  upd["state/answered"] = Object.keys(ans).length;
  upd["state/leaderboard"] = results.slice(0, 8).map(r => ({ name: r.name, score: r.newScore, delta: r.points, rank: r._rank }));
  await update(ref(db, `rooms/${code}`), upd);
}
async function finish() {
  const list = sortedPlayers();
  if (isTL()) list.sort((a, b) => b.score - a.score || (b.stars || 0) - (a.stars || 0) || a.name.localeCompare(b.name));
  const lb = list.map((p, idx) => ({ name: p.name, score: p.score, stars: p.stars || 0, rank: idx + 1 }));
  for (let k = 1; k < lb.length; k++) if (lb[k].score === lb[k - 1].score && lb[k].stars === lb[k - 1].stars) lb[k].rank = lb[k - 1].rank;
  const upd = { "state/phase": "final", "state/leaderboard": lb.slice(0, 10) };
  list.forEach((p, idx) => { upd[`players/${p.id}/last/rank`] = lb[idx].rank; });
  await update(ref(db, `rooms/${code}`), upd);
}
async function restart() {
  if (!confirm("Nollställa poängen och börja om?")) return;
  if (isTL()) { quiz.order = shuffle(quiz.cards.map((_, k) => k)); save(); }
  const upd = { answers: null, state: lobbyState() };
  sortedPlayers().forEach(p => {
    upd[`players/${p.id}/score`] = 0; upd[`players/${p.id}/streak`] = 0; upd[`players/${p.id}/last`] = null;
    upd[`players/${p.id}/tl`] = null; upd[`players/${p.id}/stars`] = null;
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
