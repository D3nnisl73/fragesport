import { db, ref, onValue, signIn, serverNow, $, esc, roomFromUrl, joinUrl, qrSvg, COLORS, SHAPES } from "./common.js";

const main = $("#main");
let code = roomFromUrl(), state = null, players = {}, answered = 0, tick = null, ansUnsub = null;
let media = { key: null, el: null, yt: null, av: null, replayAtQ: 0 };

// ---------- Ljudspärr (webbläsare kräver ett klick för ljud) ----------
let gateResolve = null;
function needSound(retry) {
  soundOk = false;
  $("#soundGate").classList.remove("hidden");
  gateResolve = retry;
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
  if (e?.target?.id === "beepBtn" || e?.target?.id === "musBtn") return;
  const wasOff = soundOk !== true;
  try { new Audio(SILENT).play().catch(() => {}); } catch { /* ignorera */ }
  if (wasOff && e) beep();
  $("#soundGate").classList.add("hidden");
  const r = gateResolve; gateResolve = null; r && r();
  try { media.yt?.unMute?.(); media.yt?.setVolume?.(100); } catch { /* ignorera */ }
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch { /* ignorera */ }
  setSound(true);
  music();
}
document.addEventListener("pointerdown", unlockSound, true);
document.addEventListener("keydown", unlockSound, true);
probeSound();
// ---------- Julmusik: speldosa med gamla julsånger (fria att använda), bara under julperioden ----------
// Spelas i lobbyn, på topplistan och vid slutresultatet – aldrig när låtar eller ljud ska höras.
const XMAS = (() => { const d = new Date(); return d.getMonth() === 11 && d.getDate() <= 27; })();
let musOn = (() => { try { return localStorage.getItem("quiz.jul") !== "av"; } catch { return true; } })();
const hz = n => { const m = n.match(/^([A-G])(#?)(\d)$/); return 440 * 2 ** (("C D EF G A B".indexOf(m[1]) + (m[2] ? 1 : 0) + (+m[3] + 1) * 12 - 69) / 12); };
const SONGS = [
  { u: .3, n: "E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4 F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 E5:1 D5:1 D5:1 E5:1 D5:2 G5:2 E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4 F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 G5:1 G5:1 F5:1 D5:1 C5:4" },
  { u: .36, n: "D5:1 G5:1 G5:.5 A5:.5 G5:.5 F#5:.5 E5:1 E5:1 E5:1 A5:1 A5:.5 B5:.5 A5:.5 G5:.5 F#5:1 D5:1 D5:1 B5:1 B5:.5 C6:.5 B5:.5 A5:.5 G5:1 E5:1 D5:.5 D5:.5 E5:1 A5:1 F#5:1 G5:3" },
  { u: .32, n: "G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 D5:.5 E5:.5 F5:.5 D5:.5 E5:1.5 D5:.5 C5:1 B4:1 C5:2 G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 D5:.5 E5:.5 F5:.5 D5:.5 E5:1.5 D5:.5 C5:1 B4:1 C5:2 D5:1.5 E5:.5 F5:1 D5:1 E5:1.5 F5:.5 G5:1 D5:1 E5:.5 F#5:.5 G5:1 A5:.5 B5:.5 C6:1 B5:1 A5:1 G5:2 G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 A5:.5 A5:.5 A5:.5 A5:.5 G5:1.5 F5:.5 E5:1 D5:1 C5:2" },
  { u: .27, n: "G5:3 A5:1 G5:2 E5:6 G5:3 A5:1 G5:2 E5:6 D6:4 D6:2 B5:6 C6:4 C6:2 G5:6 A5:4 A5:2 C6:3 B5:1 A5:2 G5:3 A5:1 G5:2 E5:6 A5:4 A5:2 C6:3 B5:1 A5:2 G5:3 A5:1 G5:2 E5:6 D6:4 D6:2 F6:3 D6:1 B5:2 C6:6 E6:6 C6:3 G5:1 E5:2 G5:3 F5:1 D5:2 C5:12" }
];
let mus = null;
function musInit() {
  if (mus || !actx) return;
  const out = actx.createGain(); out.gain.value = 0; out.connect(actx.destination);
  const dry = actx.createGain(); dry.gain.value = .8; dry.connect(out);
  const rev = actx.createConvolver(), len = actx.sampleRate * 2.6, ir = actx.createBuffer(2, len, actx.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; }
  rev.buffer = ir; const wet = actx.createGain(); wet.gain.value = .45; rev.connect(wet).connect(out);
  const bus = actx.createGain(); bus.connect(dry); bus.connect(rev);
  mus = { out, bus, song: -1, i: 0, t: 0, timer: null, on: false };
}
function bell(f, t, d) {
  const g = actx.createGain(), end = t + Math.max(1.6, d * 1.8);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.22, t + .006); g.gain.exponentialRampToValueAtTime(.0008, end);
  g.connect(mus.bus);
  [[1, 1], [2, .32], [3, .1], [4.17, .05], [.5, .18]].forEach(([k, a]) => {
    const o = actx.createOscillator(), og = actx.createGain();
    o.frequency.value = f * k; og.gain.value = a; o.connect(og).connect(g); o.start(t); o.stop(end);
  });
}
function musTick() {
  if (!mus?.on) return;
  if (mus.t < actx.currentTime) mus.t = actx.currentTime + .1;          // fliken har sovit: hoppa inte ikapp
  while (mus.t < actx.currentTime + 1.2) {
    if (mus.song < 0 || mus.i >= SONGS[mus.song].n.length) {
      let k; do { k = Math.floor(Math.random() * SONGS.length); } while (SONGS.length > 1 && k === mus.song);
      if (mus.song >= 0) mus.t += 2.5;
      mus.song = k; mus.i = 0; if (typeof SONGS[k].n === "string") SONGS[k].n = SONGS[k].n.split(" ").map(x => x.split(":"));
    }
    const sg = SONGS[mus.song], [nt, b] = sg.n[mus.i++], d = +b * sg.u;
    bell(hz(nt), mus.t, d); mus.t += d;
  }
}
// Slå på eller av musiken efter fas, säsong, ljudspärr och värdens val
function music() {
  const want = XMAS && musOn && soundOk === true && ["lobby", "leaderboard", "final"].includes(state?.phase || "lobby");
  if (!want && !mus?.on) return;
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === "suspended") actx.resume(); } catch { return; }
  musInit(); if (!mus) return;
  const now = actx.currentTime;
  mus.out.gain.cancelScheduledValues(now); mus.out.gain.setValueAtTime(mus.out.gain.value, now);
  if (want && !mus.on) {
    mus.on = true; mus.t = Math.max(mus.t, now + .2);
    mus.out.gain.linearRampToValueAtTime(.55, now + 1.5);
    clearInterval(mus.timer); mus.timer = setInterval(musTick, 250); musTick();
  } else if (!want && mus.on) {
    mus.on = false; clearInterval(mus.timer);
    mus.out.gain.linearRampToValueAtTime(0, now + .8);
    mus.song = -1; mus.t = now + 1;
  }
}
function toggleMusic() {
  musOn = !musOn; try { localStorage.setItem("quiz.jul", musOn ? "på" : "av"); } catch { /* ignorera */ }
  music(); if (state?.phase === "lobby") render();
}
function soundBox() {
  if (soundOk === false) return `<div class="soundwarn">🔇 <b>Ljudet är avstängt</b> i den här webbläsaren.<br>Klicka en gång var som helst på TV-bilden (eller tryck OK på fjärrkontrollen) innan ni börjar.</div>`;
  if (soundOk === true) return `<div class="muted" style="font-size:2.4vh;margin-top:2vh">🔊 Ljudet är på · <button class="ghost" id="beepBtn" style="font-size:2vh;padding:.6vh 1.6vh">Testa ljudet</button>${XMAS ? ` · <button class="ghost" id="musBtn" style="font-size:2vh;padding:.6vh 1.6vh">🎄 Julmusik: ${musOn ? "på" : "av"}</button>` : ""}</div>`;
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
function ytPlayer() {
  if (yt.ready) return yt.ready;
  const host = document.createElement("div");
  host.id = "ythost"; host.className = "parked"; host.innerHTML = '<div id="ytframe"></div>';
  document.body.append(host);
  yt.ready = loadYT().then(() => new Promise(res => {
    yt.p = new YT.Player("ytframe", {
      width: "100%", height: "100%",
      playerVars: { autoplay: 1, controls: 0, rel: 0, playsinline: 1, modestbranding: 1, iv_load_policy: 3, disablekb: 1 },
      events: { onReady: () => res(yt.p), onError: ytError }
    });
  }));
  return yt.ready;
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
  if ([2, 5, 100, 101, 150].includes(e.data) && yt.idx < yt.ids.length - 1) { yt.idx++; ytLoad(); return; }
  const note = document.createElement("div");
  note.className = "ytblocked";
  note.innerHTML = `🚫 YouTube låter inte låten spelas här<br><small>Spelledaren kan spela den från mobilen eller gå vidare</small>`;
  document.querySelectorAll(".ytblocked").forEach(n => n.remove());
  document.body.append(note);
}
function placeYt() {
  const host = document.getElementById("ythost"); if (!host) return;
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
      yt.key = key; yt.m = m; yt.ids = [].concat(m.id || [], m.alt || []); yt.idx = 0;
      media.yt = p;
      ytLoad(); placeYt();
      setTimeout(() => checkYtPlaying(key), 2500);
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
function checkYtPlaying(key) {
  if (media.key !== key || !media.yt?.getPlayerState) return;
  // YouTube startar ofta tyst (mutad) när webbläsaren inte tillåter ljud – då behövs ett klick
  let muted = false; try { muted = media.yt.isMuted(); } catch { /* ignorera */ }
  if (media.yt.getPlayerState() !== 1 || muted) needSound(() => { try { media.yt?.unMute(); media.yt?.setVolume(100); media.yt?.playVideo(); } catch { /* ignorera */ } });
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
  onValue(ref(db, `rooms/${code}/players`), s => { players = s.val() || {}; if (!state || state.phase === "lobby") render(); else { updateCounts(); refreshBoard(); } });
  let lastReplay = 0;
  onValue(ref(db, `rooms/${code}/state`), s => {
    const prev = state; state = s.val();
    if (!state) return;
    const sameQ = prev && prev.qKey === state.qKey;
    if (sameQ && (state.replay || 0) > lastReplay) { lastReplay = state.replay; if (media.el) replayMedia(); }
    if (!sameQ) { lastReplay = state.replay || 0; media.replayAtQ = lastReplay; }
    if (prev && prev.phase === state.phase && sameQ && state.phase !== "question") return;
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
#ythost.parked { left: auto; top: auto; right: 0; bottom: 0; width: 220px; height: 220px; opacity: .01; }
#ythost iframe { width: 100%; height: 100%; border: 0; }
.ytslot { width: 100%; height: 100%; background: #000; }
.ytbox:has(> .cover) > iframe { position: absolute !important; left: 0 !important; top: 0; width: 100% !important; height: 100% !important; opacity: .01; pointer-events: none; }
.ytblocked { position: fixed; left: 50%; bottom: 4vh; transform: translateX(-50%); z-index: 50; padding: 2vh 4vh; border-radius: 2vh; background: rgba(127,29,29,.92); border: 2px solid #f87171; font-size: 3vh; font-weight: 800; text-align: center; line-height: 1.35; }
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

function render() {
  clearInterval(tick);
  if (ansUnsub) { ansUnsub(); ansUnsub = null; }
  const ph = state?.phase || "lobby";
  music();
  ms.classList.toggle("away", isTL());
  $("#hdrRight").textContent = state?.qKey && ph !== "lobby" && ph !== "final" ? `${isTL() ? "Kort" : "Fråga"} ${state.qIndex + 1} / ${state.total}` : `Kod ${code}`;
  if (ph === "lobby") { destroyMedia(); return renderLobby(); }
  if (ph === "spin") { destroyMedia(); return renderSpin(); }
  if (ph === "question" && state.step === "cat") { destroyMedia(); return renderCatPick(); }
  if (ph === "media") return renderMedia();
  if (ph === "question") return renderQuestion();
  if (ph === "reveal") return renderReveal();
  if (ph === "leaderboard") { destroyMedia(); return renderBoard(); }
  if (ph === "final") { destroyMedia(); return renderFinal(); }
}

function renderLobby() {
  useQ(false);
  ytPlayer();                                     // skapa YouTube-spelaren redan i lobbyn
  const url = joinUrl(code);
  const names = playerList().map(p => `<span>${esc(p.name)}</span>`).join("");
  ov.innerHTML = `<div class="lobby">
    <div class="qrbox">${qrSvg(url, 10)}</div>
    <div>
      <div class="muted" style="font-size:3vh">Skanna QR-koden eller gå till</div>
      <div style="font-size:4.5vh;font-weight:800;margin:.5vh 0 2vh">${esc(url.replace(/^https?:\/\//, "").split("?")[0])}</div>
      <div class="muted" style="font-size:3vh">och skriv koden</div>
      <div class="code">${esc(code)}</div>
      <div class="muted" style="font-size:2.6vh;margin-top:3vh">${playerList().length} spelare anslutna</div>
      <div class="names">${names}</div>
      ${soundBox()}
      ${isTL() ? `<div class="muted" style="font-size:2.6vh;margin-top:3vh">⏳ Tidslinje – placera varje kort i rätt ordning efter årtal. Först till ${state.target} kort vinner!${state.tokens ? "<br>🪙 Alla börjar med 2 polletter. Gissa rätt låt = +1. Pollett används för att gissa på någon annans tur (🙋), hoppa över en låt, eller 3 st för att köpa ett kort." : ""}${state.extraTurn ? "<br>🔁 Känner du igen ljudet får du ett kort till!" : ""}</div>` : ""}
    </div></div>`;
  const b = $("#beepBtn"); if (b) b.onclick = beep;
  const mb = $("#musBtn"); if (mb) mb.onclick = toggleMusic;
}

// Kategorihjulet (som När då då-tärningen): snurrar och landar på state.cat
let spunFor = null;
function renderSpin() {
  useQ(false);
  const cats = state.cats || [], n = cats.length || 1, seg = 360 / n;
  const grad = cats.map((c, i) => `${CATC[i % CATC.length]} ${i * seg}deg ${(i + 1) * seg}deg`).join(",");
  const who = isTurn() ? `<div style="text-align:center;font-size:4vh;font-weight:800">🎯 ${esc(state.activeName)}s tur</div>` : "";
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
  ov.innerHTML = `<div style="text-align:center;font-size:5vh;font-weight:900;margin-top:4vh">🎯 ${esc(state.chooserName || state.activeName)} väljer kategori åt ${esc(state.activeName)}</div>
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
  qt.textContent = (state.catLabel ? state.catLabel + "  ·  " : "") + q.text;
  setMedia(m, m && (m.when === "during" || m.type === "image" || media.key === mk()));
  // Klipp som visades före frågan pausas när svarstiden börjar (värden kan spela det igen)
  if (m && m.when === "before" && media.key === mk() && (state.replay || 0) === media.replayAtQ && pausedFor !== state.qKey) {
    pausedFor = state.qKey;
    try { media.yt?.pauseVideo(); } catch { /* */ }
    try { media.av?.pause(); } catch { /* */ }
  }
  qb.innerHTML = `<div class="qmeta" style="margin:2vh 0">
    <div class="ring"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" stroke="#2a3450" stroke-width="10" fill="none"/>
    <circle id="arc" cx="50" cy="50" r="44" stroke="url(#g)" stroke-width="10" fill="none" stroke-linecap="round" stroke-dasharray="276.5" stroke-dashoffset="0"/>
    <defs><linearGradient id="g"><stop offset="0" stop-color="#22d3ee"/><stop offset="1" stop-color="#7c5cff"/></linearGradient></defs></svg><div class="n" id="secs"></div></div>
    <div style="text-align:right"><div style="font-size:5vh;font-weight:900;color:var(--text)" id="ansN">0</div><div>svar</div></div></div>` + (state.step === "bonus" ? bonusHtml(q) + `<div id="tlb">${tlBoard()}</div>` : isTurn() ? turnHtml() + `<div id="tlb">${tlBoard()}</div>` : isTL() ? `<div id="tlb">${tlBoard()}</div>` : optsHtml(q, false));
  ansUnsub = onValue(ref(db, `rooms/${code}/answers/${state.qKey}`), s => {
    answered = s.size;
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
    ? `🙋 <b>${esc(state.stealerName)}</b> gissar på ${esc(state.activeName)}s tidslinje`
    : `🎯 <b>${esc(state.activeName)}</b>s tur <span class="muted" style="font-size:2.6vh">· 🙋 <span id="bidN">0</span> vill gissa</span>`;
  return `<div style="text-align:center;font-size:4vh;margin-bottom:1.5vh">${who}</div>`;
}
function tlHint(q) {
  const bonus = q.options ? `<div class="muted" style="text-align:center;font-size:2.8vh;margin-top:1.5vh">${state.tokens ? "🪙" : "⭐"} Bonus: ${q.options.map(o => esc(o)).join(" · ")}</div>` : "";
  return `<div style="text-align:center;font-size:4vh;font-weight:800">📲 Placera kortet i din tidslinje</div>${bonus}`;
}
function updateCounts() {
  const el = $("#ansN"); if (el) el.textContent = `${answered}/${playerList().length}`;
}

function renderReveal() {
  useQ(true);
  const q = state.question, m = mediaFor(q);
  qt.textContent = q.text;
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
  qb.innerHTML = `<div class="qmeta" style="justify-content:center;margin:2vh 0">${state.answered ?? 0} av ${playerList().length} svarade</div>` + optsHtml(q, true);
}

function renderBoard() {
  useQ(false);
  const lb = state.leaderboard || [];
  ov.innerHTML = `<h1 style="text-align:center;font-size:6vh;margin-bottom:3vh">Topplista</h1><div class="board">${
    lb.slice(0, 6).map(r => `<div class="item"><span class="pos">${r.rank}</span><span class="nm">${esc(r.name)}</span>
      <span class="dl">${r.delta ? "+" + r.delta : ""}</span><span class="sc">${isTL() ? unitTxt(r) : r.score}</span></div>`).join("")
  }</div>`;
}

function renderFinal() {
  useQ(false);
  const lb = state.leaderboard || [];
  const pod = [lb[1], lb[0], lb[2]];
  const h = [28, 40, 20], col = ["#9aa4bf", "#f5b301", "#c0793c"], medal = ["🥈", "🥇", "🥉"];
  ov.innerHTML = `<h1 style="text-align:center;font-size:6vh">Vinnare 🎉</h1><div class="podium">${pod.map((r, i) => r ? `
    <div class="p"><div class="nm">${esc(r.name)}</div><div class="sc">${unitTxt(r)}</div>
    <div class="blk" style="height:${h[i]}vh;background:linear-gradient(180deg,${col[i]},${col[i]}55)">${medal[i]}</div></div>` : `<div class="p"></div>`).join("")}
  </div>${lb.length > 3 ? `<div class="muted" style="text-align:center;font-size:2.6vh">${lb.slice(3, 10).map(r => `${r.rank}. ${esc(r.name)} (${r.score})`).join(" · ")}</div>` : ""}`;
}
