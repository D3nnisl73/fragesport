// MALL för ett nytt programledar-tillägg. Kopiera filen till js/vardar/<namn>.js och fyll i.
// Testa med tv.html?vardtest&vard=<namn> (klicka på skärmen för att gå igenom alla händelser).
export default {
  id: "mall",                 // samma som filnamnet
  name: "Mall",               // visas inte än, men bra att ha

  // Uppläsning med webbläsarens talsyntes. enabled:false = bara pratbubbla.
  // prefer: reguljärt uttryck mot röstens namn, t.ex. /Alva|Klara/ (används om rösten finns).
  voice: { lang: "sv-SE", rate: 1, pitch: 1, enabled: true },

  // Var figuren står (nere till höger) och var pratbubblan hamnar. Alla värden är CSS-längder.
  // reserve = hur mycket spelytan på TV:n flyttas in från höger så att figuren inte täcker den.
  layout: { width: "24vh", right: "1.5vh", bottom: "0", bubbleRight: "25vh", bubbleBottom: "18vh", reserve: "26vh" },

  // CSS för figuren. Rotelementet är #vard; det får klassen .talk medan figuren pratar.
  // Använd unika namn på @keyframes (t.ex. med tilläggets id som prefix).
  css: `
#vard svg { width: 100%; display: block; }
#vard.talk .mun { animation: mallPrat .2s infinite alternate; transform-origin: center; transform-box: fill-box; }
@keyframes mallPrat { from { transform: scaleY(.3); } to { transform: scaleY(1); } }
`,

  // Bygg figuren i root (ett tomt <div id="vard">). Returnera talk(on) och gärna mood(namn).
  mount(root) {
    root.innerHTML = `<svg viewBox="0 0 200 260" xmlns="http://www.w3.org/2000/svg">
      <circle cx="100" cy="110" r="60" fill="#f1c7a3"/>
      <circle cx="80" cy="100" r="6"/><circle cx="120" cy="100" r="6"/>
      <ellipse class="mun" cx="100" cy="135" rx="14" ry="8" fill="#7a2a2a"/>
    </svg>`;
    return {
      talk: on => root.classList.toggle("talk", on),
      mood: m => { root.dataset.mood = m; }        // t.ex. "glad", "chockad", "besviken"
    };
  },

  // Valfritt: reagera på händelser med animationer innan repliken sägs.
  // f är objektet från mount(). Exempel: bli besviken när ingen hade rätt.
  onEvent(event, data, f) {
    if (event === "tlNoneRight" || event === "turnNone") f.mood("besviken");
    else if (event === "winner") f.mood("glad");
    else f.mood("");
  },

  // Repliker per händelse. Motorn väljer en slumpmässig (inte samma två gånger i rad)
  // och ersätter {fält} med händelsens data. Ett värde kan också vara en funktion (data) => text.
  // Saknas en händelse här säger figuren ingenting då.
  lines: {
    hello: ["Välkommen {name}!"],
    start: ["Nu kör vi!"],
    card: ["Kort {n}. {clue}"],
    turn: ["{active}, din tur."],
    question: ["Fråga {n}. {text}"],
    hurry: ["Fem sekunder kvar!"],
    steal: ["{stealer} försöker sno kortet från {active}!"],
    tlAllRight: ["Det var {year}. Alla hade rätt!"],
    tlNoneRight: ["Det var {year}. Ingen hade rätt."],
    tlSomeRight: ["Det var {year}. {ok} av {all} hade rätt."],
    turnActive: ["Rätt! {got} får kortet. Det var {year}."],
    turnSteal: ["{got} snodde kortet! Det var {year}."],
    turnNone: ["Det var {year}. Ingen fick kortet."],
    qReveal: ["Rätt svar: {answer}. {lead} leder."],
    winner: ["Vinnaren är {name}!"],
    final: ["Tack för i kväll!"]
  }

  // Valfritt: line(event, data) tar över valet av replik helt.
  // Returnera en text, en lista med texter (sägs i följd), null (säg inget) eller undefined (använd lines).
};
