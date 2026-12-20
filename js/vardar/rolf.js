// Programledar-tillägg: "Rolf" – sarkastisk programledare i lila kavaj och fluga.
// Laddas av js/vardar/motor.js. Se js/vardar/README.md för formatet.
export default {
  id: "rolf",
  name: "Rolf",
  voice: { lang: "sv-SE", rate: 1.05, pitch: 0.9 },
  layout: { width: "24vh", bubbleRight: "25vh", bubbleBottom: "18vh", reserve: "26vh" },

  css: `
#vard svg { width: 100%; display: block; animation: rolfBob 3.2s ease-in-out infinite; transform-origin: 50% 100%; }
#vard .mouth { transform-origin: 100px 118px; transition: transform .08s; }
#vard.talk .mouth { animation: rolfTalk .22s ease-in-out infinite alternate; }
#vard.talk .brow { animation: rolfBrow 1.6s ease-in-out infinite; }
#vard .eye { animation: rolfBlink 4.6s infinite; transform-origin: center; transform-box: fill-box; }
#vard .arm { transform-origin: 150px 190px; transition: transform .4s; }
#vard.talk .arm { animation: rolfArm 1.4s ease-in-out infinite; }
@keyframes rolfBob { 50% { transform: translateY(-.8vh) rotate(-1deg); } }
@keyframes rolfTalk { from { transform: scaleY(.25); } to { transform: scaleY(1.1); } }
@keyframes rolfBrow { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
@keyframes rolfBlink { 0%,46%,50%,100% { transform: scaleY(1); } 48% { transform: scaleY(.1); } }
@keyframes rolfArm { 0%,100% { transform: rotate(0); } 50% { transform: rotate(-14deg); } }
`,

  mount(root) {
    root.innerHTML = `<svg viewBox="0 0 200 260" xmlns="http://www.w3.org/2000/svg">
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
</svg>`;
    return {
      talk: on => root.classList.toggle("talk", on),
      mood: () => {}
    };
  },

  lines: {
  hello: ["Välkommen, {name}. Sänk förväntningarna så blir det roligare.", "{name} är här. Då kan vi äntligen börja förlora tillsammans.",
    "Hej {name}! Jag har hört mycket om dig. Inget av det var smickrande.", "{name} har anslutit. Modigt."],
  start: ["God kväll och välkomna! Jag heter Rolf, och jag är er programledare i kväll, tyvärr för er.",
    "Mina damer och herrar, det är dags. Försök att inte göra bort er. Allt för mycket.",
    "Välkomna till kvällens frågesport. Det finns inga dumma svar. Bara dumma spelare."],
  card: ["Kort {n}. {clue}", "Nästa kort. {clue} Ta det lugnt, ingen dömer er. Förutom jag.",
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
}
};
