// Programledar-tillägg: "Julvärden 3D" – en levande 3D-julvärd i en inramad ruta (bild-i-bild).
// Rör munnen efter vad han säger, byter min, gestikulerar och hittar på hyss:
// knackar på TV-rutan, kastar snöboll på skärmen, tittar in från kanten och somnar när det är tyst.
// Bygger på TalkingHead (MIT, github.com/met4citizen/TalkingHead) och three.js. Kräver import map i tv.html.
// 3D-modellen "avatarsdk.glb" kommer från TalkingHead-projektet och får användas privat (icke-kommersiellt).
// Testa på: tv.html?vardtest&vard=julvard3d  (klicka för repliker – hyssen kommer sist i varvet)
import * as THREE from "three";

const LIB = "https://cdn.jsdelivr.net/gh/met4citizen/TalkingHead@1.8.2/";
const DEFAULT_AVATAR = LIB + "avatars/avatarsdk.glb";
const OWN_AVATAR = "img/julvard.glb";            // läggs en egen modell här används den automatiskt
const params = new URLSearchParams(location.search);

// Välj modell: ?avatar=<adress> (för test) > img/julvard.glb (egen modell) > standardmodellen
async function pickAvatar() {
  if (params.get("avatar")) return { url: params.get("avatar"), own: true };
  try { const r = await fetch(OWN_AVATAR, { method: "HEAD", cache: "no-store" }); if (r.ok) return { url: OWN_AVATAR, own: true }; } catch { /* */ }
  return { url: DEFAULT_AVATAR, own: false };
}
const FALLBACK_IMG = "img/julvard-figur.webp";

let head = null, root = null, api = null, stage = null, ready = false, asleep = false, gagBusy = false;
let audioCtx = null;

// ---------- Ljud (syntetiserat, inga filer) ----------
function ctx() {
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === "suspended") audioCtx.resume(); } catch { /* */ }
  return audioCtx;
}
function knockSound(when = 0) {
  const a = ctx(); if (!a) return;
  const t = a.currentTime + when, len = 0.09;
  const buf = a.createBuffer(1, a.sampleRate * len, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 6);
  const src = a.createBufferSource(); src.buffer = buf;
  const lp = a.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 900;
  const g = a.createGain(); g.gain.value = 0.9;
  src.connect(lp).connect(g).connect(a.destination); src.start(t);
}
function whoosh(dur = 0.6) {
  const a = ctx(); if (!a) return;
  const buf = a.createBuffer(1, a.sampleRate * dur, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / d.length) * 0.35;
  const src = a.createBufferSource(); src.buffer = buf;
  const bp = a.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.setValueAtTime(400, a.currentTime);
  bp.frequency.linearRampToValueAtTime(2200, a.currentTime + dur);
  src.connect(bp).connect(a.destination); src.start();
}
function splatSound() {
  const a = ctx(); if (!a) return;
  const len = 0.25, buf = a.createBuffer(1, a.sampleRate * len, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  const src = a.createBufferSource(); src.buffer = buf;
  const lp = a.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1400;
  src.connect(lp).connect(a.destination); src.start();
}

// ---------- Hjälpare ----------
const wait = ms => new Promise(r => setTimeout(r, ms));
const pickOne = l => l[Math.floor(Math.random() * l.length)];
function setMood(m) { try { head?.setMood(m); } catch { /* */ } }
function gesture(g, dur = 2.5) { try { head?.playGesture(g, dur, Math.random() < 0.5); } catch { /* */ } }
function emoji(e) { try { head?.speakEmoji(e); } catch { /* */ } }
function wake() {
  if (!asleep) return;
  asleep = false; root?.classList.remove("sleep");
  try { head.setFixedValue("eyeBlinkLeft", null); head.setFixedValue("eyeBlinkRight", null); } catch { /* */ }
  setMood("happy"); emoji("😮");
  setTimeout(() => setMood("neutral"), 2500);
}

// Svensk text till ungefärliga finska ljud – räcker för att munnen ska röra sig rimligt
function toFi(s) {
  return s.toLowerCase().replace(/å/g, "o").replace(/c/g, "k").replace(/q/g, "k").replace(/w/g, "v")
    .replace(/x/g, "ks").replace(/z/g, "s").replace(/é/g, "e").replace(/[^a-zäöü0-9\s'-]/g, " ");
}

// ---------- Hyss ----------
const gags = {
  // Knackar på TV-rutan inifrån
  async knock() {
    if (gagBusy || !ready) return; gagBusy = true; wake();
    setMood("happy");
    try { head.setView("head", { cameraDistance: -0.35 }); } catch { /* */ }
    await wait(500);
    for (let i = 0; i < 3; i++) {
      knockSound(); root.classList.remove("knock"); void root.offsetWidth; root.classList.add("knock");
      addKnuckleMark(); await wait(330);
    }
    api.say(pickOne(["Hallå? Hör ni mig där ute?", "Knack knack! Är det någon hemma?", "Glaset är visst kallt. Släpp in mig vid brasan!",
      "Jag har fastnat i rutan igen. Typiskt."]));
    await wait(1800);
    try { head.setView("upper"); } catch { /* */ }
    setMood("neutral"); gagBusy = false;
  },

  // Kastar en snöboll som smetar ut på skärmen
  async snowball() {
    if (gagBusy) return; gagBusy = true; wake();
    gesture("handup", 1.4); await wait(700);
    const from = root.getBoundingClientRect();
    const tx = innerWidth * (0.2 + Math.random() * 0.4), ty = innerHeight * (0.15 + Math.random() * 0.45);
    const ball = document.createElement("div"); ball.className = "jv-ball";
    ball.style.left = (from.left + from.width * 0.4) + "px"; ball.style.top = (from.top + from.height * 0.3) + "px";
    document.body.appendChild(ball); whoosh(0.55);
    await wait(30);
    ball.style.transform = `translate(${tx - from.left - from.width * 0.4}px, ${ty - from.top - from.height * 0.3}px) scale(3.2)`;
    await wait(560);
    ball.remove(); splatSound();
    const splat = document.createElement("div"); splat.className = "jv-splat";
    splat.style.left = tx + "px"; splat.style.top = ty + "px";
    document.body.appendChild(splat);
    setMood("happy"); emoji("😂");
    api.say(pickOne(["Hoppsan! Den slank iväg.", "Fullträff! Någon får torka av TV:n sen.", "Ojdå. Det där var inte jag."]));
    setTimeout(() => splat.classList.add("melt"), 3500);
    setTimeout(() => splat.remove(), 7000);
    await wait(2500); setMood("neutral"); gagBusy = false;
  },

  // Försvinner ner ur rutan och tittar sedan upp igen
  async peek() {
    if (gagBusy) return; gagBusy = true; wake();
    stage.classList.add("gone"); await wait(1600);
    stage.classList.remove("gone"); stage.classList.add("peek"); await wait(900);
    setMood("happy");
    api.say(pickOne(["Tittut! Trodde ni att jag gått hem?", "Jag var bara och hämtade mer glögg.", "Tittut!"]));
    await wait(1300); stage.classList.remove("peek");
    await wait(800); setMood("neutral"); gagBusy = false;
  },

  // Somnar tills något händer
  async sleep() {
    if (gagBusy || asleep) return;
    asleep = true; root.classList.add("sleep");
    setMood("sleep");
    try { head.setFixedValue("eyeBlinkLeft", 1, 1500); head.setFixedValue("eyeBlinkRight", 1, 1500); } catch { /* */ }
  }
};

function addKnuckleMark() {
  const m = document.createElement("div"); m.className = "jv-knuck";
  m.style.left = (35 + Math.random() * 30) + "%"; m.style.top = (30 + Math.random() * 30) + "%";
  root.querySelector(".jv-glass").appendChild(m);
  setTimeout(() => m.remove(), 1600);
}

// Busar av sig själv när det är tyst: hyss efter 35–60 s, somnar efter 100 s
let nextGagAt = 45000;
setInterval(() => {
  if (!api || !ready || gagBusy || api.isSpeaking() || document.body.classList.contains("hasHost") === false) return;
  const idle = api.sinceActivity();
  if (idle > 100000) { gags.sleep(); return; }
  if (!asleep && idle > nextGagAt) {
    nextGagAt = idle + 35000 + Math.random() * 25000;
    pickOne([gags.knock, gags.snowball, gags.peek])();
  }
  if (idle < 2000) nextGagAt = 35000 + Math.random() * 25000;
}, 1000);

// ---------- 3D ----------
async function load3D(canvasBox, loader) {
  const test = document.createElement("canvas");
  if (!(test.getContext("webgl2") || test.getContext("webgl"))) throw new Error("webbläsaren saknar WebGL (3D-grafik)");
  const { TalkingHead } = await import(LIB + "modules/talkinghead.mjs");
  head = new TalkingHead(canvasBox, {
    ttsEndpoint: null, lipsyncModules: ["fi"], lipsyncLang: "fi",
    cameraView: "upper", cameraRotateEnable: false, modelFPS: 24, modelPixelRatio: Math.min(1.5, devicePixelRatio || 1),
    avatarMood: "neutral", avatarIdleEyeContact: 0.6, avatarSpeakingEyeContact: 0.8,
    lightAmbientIntensity: 2.2, lightDirectColor: 0xffc890, lightDirectIntensity: 24,
    lightSpotIntensity: 6, lightSpotColor: 0xff7a3d   // varmt ljus från brasan
  });
  const av = await pickAvatar();
  const conf = av.own ? { url: av.url, body: "M", avatarMood: "neutral", lipsyncLang: "fi" } : {
    url: av.url, body: "M", avatarMood: "neutral", lipsyncLang: "fi",
    retarget: { Neck: { z: -0.01, rx: -0.15 }, Neck1: { z: -0.01, rx: -0.15 }, Neck2: { z: -0.01, rx: -0.15 },
      LeftShoulder: { rz: -0.3 }, RightShoulder: { rz: 0.3 }, scaleToEyesLevel: 1.0, origin: { y: -0.1 } },
    baseline: { headRotateX: -0.04, eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05 } };
  await head.showAvatar(conf, ev => {
    if (ev.lengthComputable) loader.textContent = `Julvärden klär på sig… ${Math.round(ev.loaded / ev.total * 100)} %`;
  });
  // Standardmodellen får vinröd kavaj. En egen modell visas som den är. ?luva=1 lägger på en tomteluva.
  if (!av.own) dressUp(); else if (params.get("luva") === "1") dressUp(true);
}

// Vinröd sammetskavaj (och tomteluva bara med ?luva=1)
function dressUp(hatOnly = false) {
  const arm = head.armature;
  if (!hatOnly) arm.traverse(o => {
    if (o.isMesh && o.name === "outfit_top") {
      const m = o.material.clone(); m.map = null; m.color = new THREE.Color(0x5a0f1c);
      m.roughness = 0.85; m.metalness = 0; m.sheen = 1; m.sheenColor = new THREE.Color(0x9a2a3a);
      m.needsUpdate = true; o.material = m;
    }
    if (o.isMesh && o.name === "outfit_bottom") {
      const m = o.material.clone(); m.map = null; m.color = new THREE.Color(0x141a2c); m.needsUpdate = true; o.material = m;
    }
  });
  if (params.get("luva") !== "1") return;       // ingen tomteluva, om inte ?luva=1
  const headBone = arm.getObjectByName("Head");
  if (!headBone) return;
  const hat = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: 0xc4161c, roughness: 0.8 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf5f5f0, roughness: 1 });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.26, 24, 1, true), red);
  cone.position.set(0, 0.13, 0); cone.rotation.z = 0.0;
  const tip = new THREE.Group(); tip.position.set(0, 0.26, 0); tip.rotation.z = -0.9;     // luvan viker sig åt sidan
  const tipCone = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 16), red); tipCone.position.set(0, 0.06, 0);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), white); ball.position.set(0, 0.14, 0);
  tip.add(tipCone, ball); cone.add(tip); tip.position.set(0, 0.11, 0);
  const brim = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.028, 12, 32), white); brim.rotation.x = Math.PI / 2;
  hat.add(cone, brim);
  hat.position.set(0, 0.14, -0.01); hat.rotation.set(-0.15, 0, 0.12);
  headBone.add(hat);
  // Benet kan vara skalat (centimeter i stället för meter) – anpassa luvan efter det
  const s = new THREE.Vector3(); headBone.getWorldScale(s);
  if (s.y > 0 && Math.abs(s.y - 1) > 0.01) hat.scale.setScalar(1 / s.y);
}

// ---------- Tillägget ----------
export default {
  id: "julvard3d",
  name: "Julvärden 3D",
  voice: { lang: "sv-SE", rate: 1.0, pitch: 0.92, enabled: true },
  background: { image: "img/jul-bakgrund.webp", dim: 0.5, position: "center" },

  // Ruta nere till höger, pratbubblan till vänster om den
  layout: { width: "34vh", right: "2.5vh", bottom: "2.5vh", bubbleRight: "39vh", bubbleBottom: "24vh", reserve: "38vh" },

  css: `
#vard { pointer-events: none; }
#vard .jv-stage { position: relative; width: 100%; aspect-ratio: 4 / 5; transition: transform .6s cubic-bezier(.5,-0.4,.5,1.4); }
#vard .jv-stage.gone { transform: translateY(125%); }
#vard .jv-stage.peek { transform: translateY(0) rotate(-6deg); transition-duration: .9s; }
#vard .jv-frame { position: absolute; inset: 0; border-radius: 2.4vh; overflow: hidden;
  background: url("img/jul-bakgrund.webp") 52% 62% / 420% auto no-repeat, #2a1810;
  border: .7vh solid #d4af37; box-shadow: 0 0 0 .3vh #6b4e12, 0 2vh 5vh rgba(0,0,0,.6), inset 0 0 4vh rgba(0,0,0,.5); }
#vard .jv-frame::before { content: ""; position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 30%, transparent 40%, rgba(20,8,4,.55)); z-index: 1; pointer-events: none; }
#vard .jv-canvas { position: absolute; inset: 0; z-index: 2; }
#vard .jv-canvas canvas { width: 100% !important; height: 100% !important; }
#vard .jv-glass { position: absolute; inset: 0; z-index: 3; border-radius: 1.8vh;
  background: linear-gradient(135deg, rgba(255,255,255,.12) 0%, transparent 30%, transparent 70%, rgba(255,255,255,.06) 100%); }
#vard .jv-fallback { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 0;
  transform: scale(2.1); transform-origin: 50% 8%; }
#vard .jv-load { position: absolute; inset: auto 0 18% 0; z-index: 4; text-align: center; color: #fff; font-size: 1.8vh; text-shadow: 0 .2vh .6vh #000; }
#vard .jv-name { position: absolute; left: 50%; bottom: -1.6vh; transform: translateX(-50%); z-index: 5; white-space: nowrap;
  background: linear-gradient(180deg, #c4161c, #7d0d12); color: #fff; font-weight: 800; letter-spacing: .2vh;
  font-size: 1.9vh; padding: .7vh 2.2vh; border-radius: 99px; border: .3vh solid #d4af37; box-shadow: 0 .6vh 1.6vh rgba(0,0,0,.5); }
#vard .jv-garland { position: absolute; left: -3%; right: -3%; top: -2.2vh; height: 4.4vh; z-index: 5;
  background: radial-gradient(circle at 10% 50%, #e5484d 0 .55vh, transparent .6vh), radial-gradient(circle at 30% 60%, #f5c542 0 .5vh, transparent .55vh),
    radial-gradient(circle at 52% 45%, #e5484d 0 .55vh, transparent .6vh), radial-gradient(circle at 73% 58%, #f5c542 0 .5vh, transparent .55vh),
    radial-gradient(circle at 92% 48%, #e5484d 0 .55vh, transparent .6vh),
    repeating-radial-gradient(ellipse at 50% 50%, #1f5a2a 0 .5vh, #2f7a3a .5vh 1vh); border-radius: 99px; opacity: .97; }
#vard.knock .jv-stage { animation: jvKnock .3s ease-out; }
#vard .jv-knuck { position: absolute; width: 5vh; height: 5vh; border-radius: 50%; transform: translate(-50%,-50%);
  background: radial-gradient(circle, rgba(255,255,255,.55), rgba(255,255,255,.1) 45%, transparent 65%); animation: jvRipple 1.6s ease-out forwards; }
#vard .jv-zzz { position: absolute; right: 18%; top: 8%; z-index: 6; font-size: 3vh; font-weight: 900; color: #fff; opacity: 0; text-shadow: 0 .2vh .8vh #000; }
#vard.sleep .jv-zzz { animation: jvZzz 2.4s ease-in-out infinite; }
#vard.sleep .jv-stage { filter: brightness(.8) saturate(.8); }
.jv-ball { position: fixed; z-index: 7; width: 3vh; height: 3vh; border-radius: 50%; pointer-events: none;
  background: radial-gradient(circle at 35% 35%, #fff, #dfe8f0 60%, #a9b8c8); box-shadow: 0 .5vh 1.5vh rgba(0,0,0,.4);
  transition: transform .55s cubic-bezier(.3,.6,.4,1); }
.jv-splat { position: fixed; z-index: 7; width: 22vh; height: 18vh; transform: translate(-50%,-50%) scale(.2); pointer-events: none;
  background: radial-gradient(circle at 50% 50%, #fff 0 22%, rgba(255,255,255,.95) 30%, transparent 31%),
    radial-gradient(circle at 22% 30%, #fff 0 9%, transparent 10%), radial-gradient(circle at 78% 34%, #fff 0 8%, transparent 9%),
    radial-gradient(circle at 30% 75%, #fff 0 7%, transparent 8%), radial-gradient(circle at 72% 72%, #fff 0 10%, transparent 11%),
    radial-gradient(circle at 50% 12%, #f4f8fb 0 6%, transparent 7%);
  filter: drop-shadow(0 .4vh .8vh rgba(0,0,0,.35)); animation: jvSplat .18s ease-out forwards; }
.jv-splat.melt { animation: jvMelt 3.5s ease-in forwards; }
@keyframes jvKnock { 0% { transform: translate(0,0) } 25% { transform: translate(-.4vh,.3vh) scale(1.01) } 50% { transform: translate(.3vh,-.2vh) } 100% { transform: translate(0,0) } }
@keyframes jvRipple { from { opacity: 1; transform: translate(-50%,-50%) scale(.3) } to { opacity: 0; transform: translate(-50%,-50%) scale(2.2) } }
@keyframes jvZzz { 0% { opacity: 0; transform: translate(0,0) scale(.6) } 30% { opacity: 1 } 100% { opacity: 0; transform: translate(2vh,-5vh) scale(1.3) } }
@keyframes jvSplat { to { transform: translate(-50%,-50%) scale(1) } }
@keyframes jvMelt { from { transform: translate(-50%,-50%) scale(1); opacity: 1 } to { transform: translate(-50%,-20%) scale(1,1.4); opacity: 0 } }
`,

  mount(r, a) {
    root = r; api = a;
    root.innerHTML = `<div class="jv-stage">
      <div class="jv-garland"></div>
      <div class="jv-frame"><div class="jv-canvas"></div><div class="jv-glass"></div><div class="jv-load">Julvärden klär på sig…</div></div>
      <div class="jv-zzz">Zzz</div>
      <div class="jv-name">JULVÄRDEN</div>
    </div>`;
    stage = root.querySelector(".jv-stage");
    const box = root.querySelector(".jv-canvas"), loader = root.querySelector(".jv-load");
    load3D(box, loader).then(() => { ready = true; loader.remove(); setMood("happy"); setTimeout(() => setMood("neutral"), 2000); })
      .catch(e => {                           // ingen WebGL eller modellen gick inte att ladda: visa fotot i rutan
        console.warn("3D-julvärden kunde inte laddas", e);
        loader.remove(); box.innerHTML = `<img class="jv-fallback" src="${FALLBACK_IMG}" alt="Julvärden">`;
        if (params.has("vardtest"))       // i testläget: visa varför 3D inte fungerade
          root.querySelector(".jv-frame").insertAdjacentHTML("beforeend",
            `<div class="jv-load" style="bottom:8%;font-size:1.4vh;background:rgba(0,0,0,.6);padding:.6vh">3D gick inte: ${String(e?.message || e).slice(0, 120)}</div>`);
        ready = true;
      });
    return {
      talk: on => root.classList.toggle("talk", on),
      mood: m => setMood(m || "neutral")
    };
  },

  // Motorn anropar onSpeak när en replik börjar – då rör vi munnen i samma takt
  onSpeak(text, { rate, ms }) {
    wake();
    if (!head || !ready) return;
    try {
      const words = toFi(text).split(/\s+/).filter(Boolean);
      const total = Math.max(800, ms / (rate || 1)), chars = words.reduce((n, w) => n + w.length + 1, 0);
      let t = 0; const wtimes = [], wdurations = [];
      for (const w of words) { const d = total * (w.length + 1) / chars; wtimes.push(t); wdurations.push(d * 0.85); t += d; }
      head.speakAudio({ words, wtimes, wdurations }, { lipsyncLang: "fi" });
      if (Math.random() < 0.45) head.speakWithHands?.(200, 0.6);
    } catch (e) { console.warn(e); }
  },
  onStop() { try { head?.stopSpeaking(); } catch { /* */ } },

  onEvent(event) {
    wake();
    if (!head) return;
    const g = {
      start: () => { setMood("happy"); gesture("handup", 2); },
      hello: () => { setMood("happy"); gesture("handup", 1.5); },
      tlAllRight: () => { setMood("happy"); gesture("thumbup"); },
      turnActive: () => { setMood("happy"); gesture("thumbup"); },
      tlNoneRight: () => { setMood("sad"); gesture("shrug"); },
      turnNone: () => { setMood("sad"); gesture("shrug"); },
      steal: () => { setMood("fear"); emoji("😮"); },
      turnSteal: () => { setMood("angry"); emoji("😮"); },
      winner: () => { setMood("happy"); gesture("thumbup", 3); setTimeout(() => gags.snowball(), 4500); },
      hurry: () => { gesture("index", 1.5); },
      final: () => { setMood("love"); gesture("namaste", 2.5); }
    }[event];
    if (g) g(); else setMood("neutral");
    if (!["start", "winner", "final"].includes(event)) setTimeout(() => !asleep && setMood("neutral"), 4000);
  },

  gags,

  lines: {
    hello: ["Välkommen {name}! Slå dig ner vid brasan.", "Hej {name}! Glöggen är varm och frågorna redo.", "{name} har anslutit. Nu blir det julstämning på riktigt!"],
    start: ["God jul och varmt välkomna! Jag sitter här inne i rutan, så ni slipper se mina tofflor.",
      "Välkomna allihop! Luta er tillbaka, nu tänder vi ljusen och startar spelet.", "Då drar vi igång! Låt bästa julhjärnan vinna."],
    card: ["Kort {n}. {clue}", "Nästa kort! {clue} Var i tiden hamnar vi?", "Kort nummer {n}: {clue}. Tänk efter noga nu!"],
    turn: ["{active}, det är din tur vid brasan.", "Varsågod {active}, var lägger du kortet?", "Nu håller vi tummarna för dig, {active}."],
    question: ["Fråga {n}. {text}", "Nästa fråga: {text}", "Fråga nummer {n}. {text}"],
    hurry: ["Fem sekunder kvar!", "Skynda er, snart slår klockan!", "Tick tack, fem sekunder till!"],
    steal: ["Oj! {stealer} försöker sno kortet från {active}!", "Dramatik vid granen! {stealer} utmanar {active}."],
    tlAllRight: ["Rätt år var {year}. Alla hade rätt! God jul på er!", "{year}! Samtliga satte den. Imponerande!"],
    tlNoneRight: ["Det var {year}. Ingen hade rätt den här gången.", "{year}! Oj, den var klurig. Nya tag!"],
    tlSomeRight: ["Rätt år var {year}. {ok} av {all} prickade rätt!", "Det var {year}. {ok} hade rätt, bra jobbat!"],
    turnActive: ["Rätt! {got} får kortet. Det var {year}.", "Snyggt {got}! {year} stämmer alldeles utmärkt."],
    turnSteal: ["Stöld! {got} snodde kortet från {active}. Rätt år var {year}.", "{got} tar kortet! {year} var rätt svar."],
    turnNone: ["Det var {year}. Ingen fick kortet den här gången.", "{year}! Det blev inget kort till någon."],
    qReveal: ["Rätt svar är {answer}. {lead} leder just nu!", "{answer}! Och i täten har vi {lead}."],
    winner: ["Grattis {name}! Du är kvällens julmästare!", "Och vinnaren är {name}! Vilken insats! Den här snöbollen är till dig."],
    final: ["Tack för en mysig kväll och god jul på er allihop!", "Spelet är slut. Tack för att ni var med och spelade!"]
  }
};
