// Programledar-tillägg: "Julvärden" – varm, kvick och julig programledare i vinröd sammetskavaj.
// Laddas av js/vardar/motor.js. Se js/vardar/README.md för formatet.
// Testa på: tv.html?vardtest&vard=julvard
// Bilder: img/julvard-figur.webp (frilagd, genomskinlig) och img/jul-bakgrund.webp (1920x1080).
export default {
  id: "julvard",
  name: "Julvärden",
  voice: { lang: "sv-SE", rate: 0.98, pitch: 0.95, enabled: true, cloud: "marin" },

  // Julstuga bakom hela TV-bilden, nedmörkad så att frågor och rutor syns
  background: { image: "img/jul-bakgrund.webp", dim: 0.5, position: "center" },

  // Helfigur nere till höger. Bilden är ca 1:3,2, så 21vh bred blir ca 67vh hög.
  layout: {
    width: "21vh",
    right: "2vh",
    bottom: "1vh",
    bubbleRight: "22vh",
    bubbleBottom: "52vh",
    reserve: "25vh"
  },

  // Tre lager: .jv-mood (min), .jv-bob (gungar lätt), .jv-img (rör sig när han pratar)
  css: `
#vard .jv-mood { transition: transform .35s ease, filter .35s ease; transform-origin: 50% 100%; }
#vard .jv-bob { transform-origin: 50% 100%; animation: julvardBob 3.6s ease-in-out infinite; }
#vard .jv-img { width: 100%; display: block; transform-origin: 50% 100%;
  filter: drop-shadow(0 1.2vh 1.6vh rgba(0,0,0,.55)); }
#vard.talk .jv-img { animation: julvardTalk .38s ease-in-out infinite alternate; }
#vard[data-mood="glad"] .jv-mood { animation: julvardGlad .5s ease-in-out 2; filter: brightness(1.08) saturate(1.08); }
#vard[data-mood="besviken"] .jv-mood { transform: translateY(.8vh) rotate(-2deg); filter: saturate(.75) brightness(.92); }
#vard[data-mood="chockad"] .jv-mood { transform: scale(1.05) translateY(-1vh); }
@keyframes julvardBob { 0%, 100% { transform: translateY(0) rotate(0); } 50% { transform: translateY(-.6vh) rotate(-.6deg); } }
@keyframes julvardTalk { from { transform: scale(1); } to { transform: scale(1.018) translateY(-.4vh); } }
@keyframes julvardGlad { 0%, 100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-1.6vh) scale(1.04); } }
`,

  mount(root) {
    root.innerHTML = `<div class="jv-mood"><div class="jv-bob">
      <img class="jv-img" src="img/julvard-figur.webp" alt="Julvärden">
    </div></div>`;
    return {
      talk: on => root.classList.toggle("talk", on),
      mood: m => { root.dataset.mood = m || ""; }
    };
  },

  onEvent(event, data, f) {
    if (event === "tlNoneRight" || event === "turnNone") f.mood("besviken");
    else if (event === "steal" || event === "turnSteal") f.mood("chockad");
    else if (event === "winner" || event === "tlAllRight" || event === "turnActive") f.mood("glad");
    else f.mood("");
  },

  lines: {
    hello: [
      "Välkommen {name}! Slå dig ner vid brasan.",
      "Hej {name}! Glöggen är varm och frågorna redo.",
      "{name} har anslutit. Nu blir det julstämning på riktigt!"
    ],
    start: [
      "God jul och varmt välkomna! Nu kör vi igång kvällens frågesport.",
      "Välkomna allihop! Luta er tillbaka, nu tänder vi ljusen och startar spelet.",
      "Då drar vi igång! Låt bästa julhjärnan vinna."
    ],
    card: [
      "Kort {n}. {clue}",
      "Nästa kort! {clue} Var i tiden hamnar vi?",
      "Kort nummer {n}: {clue}. Tänk efter noga nu!"
    ],
    turn: [
      "{active}, det är din tur vid brasan.",
      "Varsågod {active}, var lägger du kortet?",
      "Nu håller vi tummarna för dig, {active}."
    ],
    question: [
      "Fråga {n}. {text}",
      "Nästa fråga: {text}",
      "Fråga nummer {n}. {text}"
    ],
    hurry: [
      "Fem sekunder kvar!",
      "Skynda er, snart slår klockan!",
      "Tick tack, fem sekunder till!"
    ],
    steal: [
      "Oj! {stealer} försöker sno kortet från {active}!",
      "Dramatik vid granen! {stealer} utmanar {active}."
    ],
    tlAllRight: [
      "Rätt år var {year}. Alla hade rätt! God jul på er!",
      "{year}! Samtliga satte den. Imponerande!"
    ],
    tlNoneRight: [
      "Det var {year}. Ingen hade rätt den här gången.",
      "{year}! Oj, den var klurig. Nya tag!"
    ],
    tlSomeRight: [
      "Rätt år var {year}. {ok} av {all} prickade rätt!",
      "Det var {year}. {ok} hade rätt, bra jobbat!"
    ],
    turnActive: [
      "Rätt! {got} får kortet. Det var {year}.",
      "Snyggt {got}! {year} stämmer alldeles utmärkt."
    ],
    turnSteal: [
      "Stöld! {got} snodde kortet från {active}. Rätt år var {year}.",
      "{got} tar kortet! {year} var rätt svar."
    ],
    turnNone: [
      "Det var {year}. Ingen fick kortet den här gången.",
      "{year}! Det blev inget kort till någon."
    ],
    qReveal: [
      "Rätt svar är {answer}. {lead} leder just nu!",
      "{answer}! Och i täten har vi {lead}."
    ],
    winner: [
      "Grattis {name}! Du är kvällens julmästare!",
      "Och vinnaren är {name}! Vilken insats!"
    ],
    final: [
      "Tack för en mysig kväll och god jul på er allihop!",
      "Spelet är slut. Tack för att ni var med och spelade!"
    ]
  }
};
