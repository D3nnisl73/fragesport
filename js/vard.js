// Programledaren "Rolf": en tecknad, sarkastisk programledare på TV:n.
// Läser upp frågor, kommenterar svaren och presenterar vinnaren. Syns bara när värden har slagit på programledaren.
import { db, ref, onValue, auth, roomFromUrl, serverNow } from "./common.js";

const code = roomFromUrl();
let state = null, players = {}, prevCount = -1, warned = null, lastSaid = {};

// ---------- Repliker ----------
const pick = (key, list) => {
  const opts = list.length > 1 ? list.filter(l => l !== lastSaid[key]) : list;
  const l = opts[Math.floor(Math.random() * opts.length)];
  lastSaid[key] = l; return l;
};
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "");
const L = {
  hello: ["Välkommen, {name}. Sänk förväntningarna så blir det roligare.", "{name} är här. Då kan vi äntligen börja förlora tillsammans.",
    "Hej {name}! Jag har hört mycket om dig. Inget av det var smickrande.", "{name} har anslutit. Modigt."],
  start: ["God kväll och välkomna! Jag heter Rolf, och jag är er programledare i kväll, tyvärr för er.",
    "Mina damer och herrar, det är dags. Försök att inte göra bort er. Allt för mycket.",
    "Välkomna till kvällens frågesport. Det finns inga dumma svar. Bara dumma spelare."],
  tlCard: ["Kort {n}. {clue}", "Nästa kort. {clue} Ta det lugnt, ingen dömer er. Förutom jag.",
    "Kort nummer {n}. {clue} Det här borde till och med ni klara.", "{clue} Tänk efter. Det brukar hjälpa."],
  turn: ["{active}, din tur. Inga påtryckningar, men hela rummet stirrar på dig.", "{active}! Dags att visa vad du går för. Eller inte.",
    "Nu är det {active} som ska placera. Vi håller tummarna. Lite grann."],
  question: ["Fråga {n}. {text}", "Nästa fråga. {text}", "Fråga nummer {n}, och den är svår. För er alltså. {text}"],
  hurry: ["Fem sekunder kvar. Ingen stress.", "Tick, tack. Tick, tack.", "Nu får ni bestämma er. Det här är ingen terapisession."],
  steal: ["Oj! {stealer} tror sig veta bättre än {active}. Spännande.", "{stealer} vill sno kortet. Djärvt. Kanske dumdristigt."],
  tlAllRight: ["Alla hade rätt. Det var {year}. Jag är nästan imponerad.", "{year}! Samtliga rätt. Var det för lätt? Jag ska prata med redaktionen."],
  tlNoneRight: ["Det var {year}. Ingen hade rätt. Ingen alls. Fantastiskt.", "{year}! Noll rätt. Jag har sett bättre resultat hos en krukväxt."],
  tlSomeRight: ["Rätt svar: {year}. {ok} av {all} klarade det. Resten vet vilka de är.", "Det var {year}. {ok} hade rätt. Övriga, skärp er."],
  turnActive: ["Rätt! {got} lägger kortet. Även en blind höna, som man säger.", "{year}, och {got} hade rätt. Jag är lika förvånad som ni."],
  turnSteal: ["{got} snodde kortet! Det var {year}. Det där kommer {active} att minnas.", "Stöld! {got} tar kortet. {active}, det där gjorde ont."],
  turnNone: ["Det var {year}. Ingen fick kortet. Snyggt jobbat, allihop.", "{year}! Fel, fel, fel. Kortet åker i papperskorgen."],
  qReveal: ["Rätt svar var {answer}. {lead} leder. Övriga, det finns alltid nästa år.", "{answer}! Det var rätt svar. {lead} toppar listan, mot alla odds."],
  winner: ["Och vinnaren är {name}! Grattis. Det var inte så svårt med det här motståndet.",
    "{name} vinner! Applåder, tack. Ni andra får ta det i bilen hem.", "Vi har en vinnare: {name}! Jag hade gissat på någon annan, ärligt talat."],
  final: ["Det var allt för i kväll. Tack för att ni stod ut med mig.", "Spelet är slut. Ni var fantastiska. Nej, jag skojar."]
};

// ---------- Figur ----------
document.head.insertAdjacentHTML("beforeend", `<style>
body.hasHost .tv { padding-right: 26vh; }
#rolf { position: fixed; right: 1.5vh; bottom: 0; width: 24vh; z-index: 5; pointer-events: none; transition: transform .4s; }
#rolf.hidden { display: none; }
#rolf svg { width: 100%; display: block; animation: rolfBob 3.2s ease-in-out infinite; transform-origin: 50% 100%; }
#rolf .mouth { transform-origin: 100px 118px; transition: transform .08s; }
#rolf.talk .mouth { animation: rolfTalk .22s ease-in-out infinite alternate; }
#rolf.talk .brow { animation: rolfBrow 1.6s ease-in-out infinite; }
#rolf .eye { animation: rolfBlink 4.6s infinite; transform-origin: center; transform-box: fill-box; }
#rolf .arm { transform-origin: 150px 190px; transition: transform .4s; }
#rolf.talk .arm { animation: rolfArm 1.4s ease-in-out infinite; }
#rolfSay { position: fixed; right: 25vh; bottom: 18vh; max-width: 52vh; z-index: 6; background: #fff; color: #10142a; border-radius: 2.4vh;
  padding: 1.6vh 2.2vh; font-size: 2.6vh; font-weight: 700; line-height: 1.3; box-shadow: 0 1vh 4vh rgba(0,0,0,.4); opacity: 0; transform: translateY(1vh); transition: opacity .3s, transform .3s; }
#rolfSay.on { opacity: 1; transform: none; }
#rolfSay::after { content: ""; position: absolute; right: -1.6vh; bottom: 2.4vh; border: 1vh solid transparent; border-left: 1.8vh solid #fff; }
@keyframes rolfBob { 50% { transform: translateY(-.8vh) rotate(-1deg); } }
@keyframes rolfTalk { from { transform: scaleY(.25); } to { transform: scaleY(1.1); } }
@keyframes rolfBrow { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
@keyframes rolfBlink { 0%,46%,50%,100% { transform: scaleY(1); } 48% { transform: scaleY(.1); } }
@keyframes rolfArm { 0%,100% { transform: rotate(0); } 50% { transform: rotate(-14deg); } }
</style>`);
document.body.insertAdjacentHTML("beforeend", `<div id="rolfSay"></div><div id="rolf" class="hidden">
<svg viewBox="0 0 200 260" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="rj" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#7c5cff"/><stop offset="1" stop-color="#4b2fd1"/></linearGradient></defs>
  <path d="M30 260 C34 200 60 178 100 176 C140 178 166 200 170 260 Z" fill="url(#rj)"/>
  <path d="M86 178 L100 214 L114 178 Z" fill="#fff"/>
  <path d="M88 186 L100 194 L88 202 Z M112 186 L100 194 L112 202 Z" fill="#e5484d"/><circle cx="100" cy="194" r="4" fill="#b8262c"/>
  <g class="arm"><path d="M150 196 C168 186 176 166 170 150" stroke="#4b2fd1" stroke-width="16" stroke-linecap="round" fill="none"/>
    <circle cx="170" cy="146" r="9" fill="#f1c7a3"/><rect x="164" y="118" width="12" height="26" rx="5" fill="#2a3450"/><circle cx="170" cy="114" r="10" fill="#9aa4bf"/></g>
  <rect x="88" y="150" width="24" height="30" rx="8" fill="#e8b48f"/>
  <ellipse cx="100" cy="104" rx="50" ry="56" fill="#f1c7a3"/>
  <ellipse cx="50" cy="108" rx="8" ry="12" fill="#e8b48f"/><ellipse cx="150" cy="108" rx="8" ry="12" fill="#e8b48f"/>
  <path d="M50 92 C46 52 76 38 104 40 C136 42 158 60 150 96 C146 76 132 64 112 66 C96 58 72 62 58 80 Z" fill="#2b2238"/>
  <path d="M104 40 C124 34 150 44 152 70" stroke="#3d3150" stroke-width="5" fill="none"/>
  <path class="brow" d="M66 82 Q78 74 90 80" stroke="#2b2238" stroke-width="5" stroke-linecap="round" fill="none"/>
  <path class="brow" d="M110 76 Q124 70 136 80" stroke="#2b2238" stroke-width="5" stroke-linecap="round" fill="none"/>
  <ellipse class="eye" cx="78" cy="96" rx="6" ry="7" fill="#10142a"/><ellipse class="eye" cx="122" cy="96" rx="6" ry="7" fill="#10142a"/>
  <circle cx="80" cy="94" r="2" fill="#fff"/><circle cx="124" cy="94" r="2" fill="#fff"/>
  <path d="M98 100 Q94 112 102 114" stroke="#d99c78" stroke-width="3" fill="none" stroke-linecap="round"/>
  <path d="M84 124 Q100 132 118 122" stroke="#2b2238" stroke-width="3" fill="none" stroke-linecap="round" opacity=".5"/>
  <ellipse class="mouth" cx="100" cy="126" rx="12" ry="7" fill="#7a2a2a"/>
</svg></div>`);
const rolf = document.getElementById("rolf"), bubble = document.getElementById("rolfSay");

// ---------- Röst ----------
let voice = null;
function pickVoice() {
  const vs = speechSynthesis?.getVoices?.() || [];
  voice = vs.find(v => /^sv/i.test(v.lang)) || null;
}
if ("speechSynthesis" in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }

// Sänker klippets volym medan Rolf pratar (styr YouTube-spelaren via dess meddelanden)
function duck(vol) {
  document.querySelectorAll(".ytbox iframe").forEach(f => {
    try { f.contentWindow.postMessage(JSON.stringify({ event: "command", func: "setVolume", args: [vol] }), "*"); } catch { /* ignorera */ }
  });
  document.querySelectorAll(".ytbox audio, .ytbox video").forEach(a => { a.volume = vol / 100; });
}

let queue = [], speaking = false, hideT = null;
function say(text) {
  if (!text || !state?.auto) return;
  queue.push(text);
  if (!speaking) next();
}
function next() {
  const text = queue.shift();
  if (!text) { speaking = false; rolf.classList.remove("talk"); duck(100); hideT = setTimeout(() => bubble.classList.remove("on"), 2500); return; }
  speaking = true; clearTimeout(hideT);
  bubble.textContent = text; bubble.classList.add("on");
  rolf.classList.add("talk"); duck(25);
  const est = Math.min(12000, 1200 + text.length * 70);
  let done = false;
  const finish = () => { if (done) return; done = true; setTimeout(next, 300); };
  if ("speechSynthesis" in window) {
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "sv-SE"; if (voice) u.voice = voice;
      u.rate = 1.05; u.pitch = 0.9;
      u.onend = finish; u.onerror = finish;
      speechSynthesis.speak(u);
    } catch { /* ingen röst – bara pratbubbla */ }
  }
  setTimeout(finish, est + 1500); // reserv om rösten saknas eller tystnar
}
function shutUp() { queue = []; try { speechSynthesis.cancel(); } catch { /* */ } }

// ---------- Händelser ----------
const plist = () => Object.values(players).filter(p => p && p.name);
function onState(prev, st) {
  document.body.classList.toggle("hasHost", !!st.auto);
  rolf.classList.toggle("hidden", !st.auto);
  if (!st.auto) { shutUp(); bubble.classList.remove("on"); return; }
  const ph = st.phase, newQ = !prev || prev.qKey !== st.qKey, newPh = !prev || prev.phase !== ph;
  const tl = st.mode === "timeline", turn = tl && st.variant === "turn";
  const n = (st.qIndex ?? 0) + 1;
  if (ph === "lobby" && newPh) return;
  if ((ph === "media" || ph === "question") && (newQ || newPh) && !(st.step === "steal")) {
    if (!newQ && prev?.phase === "media") return; // samma fråga, bara svarsdelen startar
    if (prev?.phase === "lobby") say(pick("start", L.start));
    if (tl) {
      say(fill(pick("tlCard", L.tlCard), { n, clue: st.question?.text || "" }));
      if (turn) say(fill(pick("turn", L.turn), { active: st.activeName }));
    } else say(fill(pick("question", L.question), { n, text: st.question?.text || "" }));
    return;
  }
  if (ph === "question" && st.step === "steal" && prev?.step !== "steal")
    return say(fill(pick("steal", L.steal), { stealer: st.stealerName, active: st.activeName }));
  if (ph === "reveal" && newPh) {
    const r = st.reveal || {};
    if (turn) {
      const v = { year: r.year, got: r.got, active: st.activeName };
      say(fill(pick(r.how === "steal" ? "turnSteal" : r.how === "active" ? "turnActive" : "turnNone",
        r.how === "steal" ? L.turnSteal : r.how === "active" ? L.turnActive : L.turnNone), v));
    } else if (tl) {
      const ok = st.okCount ?? 0, all = plist().length;
      say(fill(pick("tl", ok === 0 ? L.tlNoneRight : ok >= all ? L.tlAllRight : L.tlSomeRight), { year: r.year, ok, all }));
    } else {
      const answer = st.question?.options?.[st.correct] ?? "";
      say(fill(pick("qReveal", L.qReveal), { answer, lead: st.leaderboard?.[0]?.name || "ingen" }));
    }
    if (st.winner) say(fill(pick("winner", L.winner), { name: st.winner }));
    return;
  }
  if (ph === "final" && newPh) {
    const w = st.leaderboard?.[0]?.name;
    if (w && !prev?.winner) say(fill(pick("winner", L.winner), { name: w }));
    say(pick("final", L.final));
  }
}
function onPlayers() {
  const list = plist();
  if (state?.auto && state.phase === "lobby" && list.length > prevCount && prevCount >= 0) {
    const names = Object.entries(players).filter(([, p]) => p?.name).map(([, p]) => p.name);
    say(fill(pick("hello", L.hello), { name: names[names.length - 1] }));
  }
  prevCount = list.length;
}
// Påminnelse när fem sekunder återstår
setInterval(() => {
  if (!state?.auto || state.phase !== "question" || !state.startAt || warned === state.qKey) return;
  const left = state.startAt + state.duration * 1000 - serverNow();
  if (left < 5500 && left > 3000) { warned = state.qKey; say(pick("hurry", L.hurry)); }
}, 500);

// Testläge: tv.html?rolftest visar Rolf direkt, och ett klick låter honom säga något
if (new URLSearchParams(location.search).has("rolftest")) {
  state = { auto: true }; document.body.classList.add("hasHost"); rolf.classList.remove("hidden");
  document.addEventListener("pointerdown", () => say(pick("start", L.start)));
}

(async () => {
  if (!code) return;
  await auth.authStateReady();
  while (!auth.currentUser) await new Promise(r => setTimeout(r, 200));
  onValue(ref(db, `rooms/${code}/players`), s => { players = s.val() || {}; onPlayers(); });
  onValue(ref(db, `rooms/${code}/state`), s => { const prev = state; state = s.val(); if (state) onState(prev, state); });
})();
