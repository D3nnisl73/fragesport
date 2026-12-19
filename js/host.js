import {
  db, ref, onValue, set, update, get, remove, serverTimestamp, runTransaction,
  serverNow, $, esc, joinUrl, qrSvg, calcPoints, SHAPES,
  auth, signInWithEmailAndPassword, signOut, sendPasswordResetEmail
} from "./common.js?v=2";

let uid, code, quiz = null, state = null, players = {}, answers = {};
let unsubs = [], ansUnsub = null, tick = null, autoTimer = null, busy = false, wakeLock = null;

const LS = "quiz.host";
const save = () => localStorage.setItem(LS, JSON.stringify({ code, quiz }));

// ---------- Frågor ----------
function normalize(data) {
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
    const media = q.media ? { ...q.media } : null;
    if (media) {
      if (!["youtube", "audio", "video", "image"].includes(media.type)) throw new Error(`Fråga ${i + 1}: okänd mediatyp "${media.type}".`);
      if (media.type === "youtube" && media.id) media.id = ytId(media.id);
      if (media.type === "image") media.when = "during";
      media.when = media.when === "during" ? "during" : (media.when || "before");
    }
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
    $("#loadInfo").innerHTML = `✅ <b>${esc(quiz.title)}</b> · ${quiz.questions.length} frågor`;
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
      await set(ref(db, `rooms/${code}/state`), { phase: "lobby", total: quiz.questions.length, title: quiz.title });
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
  const ph = state.phase, i = state.qIndex ?? -1, q = quiz?.questions[i];
  const last = i >= (quiz?.questions.length ?? 0) - 1;
  $("#lobbyBox").classList.toggle("hidden", ph !== "lobby");
  $("#qPreview").classList.toggle("hidden", !q || ph === "lobby" || ph === "final");
  if (q) {
    $("#pvText").textContent = `${i + 1}. ${q.text}`;
    $("#pvAnswer").textContent = `Rätt svar: ${SHAPES[q.correct]} ${q.options[q.correct]}`;
  }
  const titles = { lobby: "Väntar på spelare", media: "Klippet visas", question: "Svarstid pågår", reveal: "Rätt svar visas", leaderboard: "Topplista", final: "Spelet är slut" };
  $("#phaseTitle").textContent = titles[ph] || ph;
  $("#phaseInfo").textContent = q ? `Fråga ${i + 1}/${quiz.questions.length}` : "";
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
      $("#phaseInfo").textContent = `Fråga ${i + 1}/${quiz.questions.length} · ${Math.max(0, Math.ceil(left / 1000))} s`;
      if (left <= 0) reveal();
    }, 250);
  }
  if (ph === "reveal") c.append(btn("Visa topplista ▶", () => update(ref(db, `rooms/${code}/state`), { phase: "leaderboard" })));
  if (ph === "reveal" || ph === "leaderboard") c.append(btn(last ? "Visa slutresultat 🏆" : "Nästa fråga ▶", () => last ? finish() : goQuestion(i + 1), ph === "reveal" ? "ghost" : ""));
  if (ph === "final") c.append(btn("Spela igen med samma frågor", restart, "ghost"));
  renderPlayers();
}

function publicQuestion(q) {
  return { text: q.text, options: q.options, image: q.image, media: q.media };
}
async function goQuestion(i) {
  clearTimeout(autoTimer);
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
  const lb = list.map((p, idx) => ({ name: p.name, score: p.score, rank: idx + 1 }));
  for (let k = 1; k < lb.length; k++) if (lb[k].score === lb[k - 1].score) lb[k].rank = lb[k - 1].rank;
  const upd = { "state/phase": "final", "state/leaderboard": lb.slice(0, 10) };
  list.forEach((p, idx) => { upd[`players/${p.id}/last/rank`] = lb[idx].rank; });
  await update(ref(db, `rooms/${code}`), upd);
}
async function restart() {
  if (!confirm("Nollställa poängen och börja om?")) return;
  const upd = { answers: null, state: { phase: "lobby", total: quiz.questions.length, title: quiz.title } };
  sortedPlayers().forEach(p => { upd[`players/${p.id}/score`] = 0; upd[`players/${p.id}/streak`] = 0; upd[`players/${p.id}/last`] = null; });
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
