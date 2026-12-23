// Roliga fraser som TV:n läser upp (bara när Uppläsning är på).
// 30 fraser per spel, uppdelade efter när de används. {n} = namn, {t} = tid, {m} = antal.
// Nya fraser kan läggas till direkt i listorna – de slumpas och samma fras kommer inte två gånger i rad.

export const GAME_KEY = { "Frågesport": "quiz", "Händelser": "handelser", "Ljud": "ljud", "Låtar": "latar" };

export const FRASER = {
  quiz: {
    welcome: [
      "Välkommen {n}! Nu blir det tuffare för alla andra.",
      "{n} är här. Ryktet säger att du vet allt!",
      "Där kom {n}! Hoppas du har pluggat.",
      "Applåder för {n}, kvällens mörka häst kanske?",
      "Hej {n}! Snabba fingrar vinner, kom ihåg det.",
      "Välkommen {n}. Det är bara på skoj. Nästan."
    ],
    lead: [
      "Nästa fråga!",
      "Här kommer en klurig en.",
      "Håll i er nu.",
      "Den här borde alla kunna. Eller?"
    ],
    half: ["Halvvägs! Nu börjar det på riktigt.", "Halva frågorna avklarade. Det är långt kvar till mål!"],
    blitz: ["Nu börjar blixtfinalen! Dubbla poäng och kortare tid.", "Blixtfinal! Nu kan allt hända."],
    last: ["Sista frågan!", "Sista chansen, det här avgör!"],
    allRight: ["Alla hade rätt, imponerande!", "Hundra procent rätt. Ni är ju geniala!", "Alla visste det. För lätt?"],
    noneRight: ["Ingen visste det. Svår fråga!", "Noll rätt. Den får vi nog skylla på frågemakaren.", "Oj, ingen alls. Den var lurig!"],
    fastest: ["Snabbast var {n}, bara {t} sekunder!", "{n} var snabbast av alla, {t} sekunder!", "Blixtsnabbt av {n}!"],
    newLeader: ["Ny ledare: {n}!", "{n} tar över toppen!", "Vi har en ny etta, {n}!"],
    climb: ["{n} klättrar {m} placeringar!", "Se upp, {n} kommer underifrån!"],
    tight: ["Det är jämnt i toppen!", "Bara några poäng skiljer i toppen. Spännande!"],
    winner: ["Grattis {n}, kvällens frågesportmästare!", "Och vinnaren är {n}! Stort grattis!"]
  },
  handelser: {
    welcome: [
      "Välkommen {n}, vår egen tidsresenär!",
      "{n} har anslutit. Har du läst på historieboken?",
      "Där kom {n}! Hoppas du har koll på årtalen.",
      "Hej {n}! Nu reser vi i tiden.",
      "Välkommen {n}. Tidsmaskinen är redo!",
      "{n} är här. Historikern i sällskapet, kanske?"
    ],
    turn: ["Din tur, {n}!", "{n}, nu är det du!", "Över till {n}!", "{n}, var hamnar den här?"],
    lead: ["Nästa händelse!", "Vilket år var det här, då?", "Den här är lite lurig.", "Tänk efter nu!"],
    okAll: ["Alla placerade rätt. Ni är ju levande uppslagsverk!", "Fullträff för alla!"],
    okSome: ["Snyggt placerat!", "Rätt i tidslinjen!", "Prick rätt!", "Historiskt korrekt!"],
    miss: ["Aj, fel år!", "Nära, men inte riktigt.", "Den hamnade lite fel i tiden.", "Tidsmaskinen krånglade visst.", "Historien skrevs visst om där."],
    oneLeft: ["{n} behöver bara ett kort till!", "Se upp, {n} är ett kort från vinst!", "Nu krävs det bara ett kort till för {n}!"],
    winner: ["Grattis {n}, kvällens mästare i historia!", "{n} vinner! Tidslinjen är komplett."]
  },
  ljud: {
    welcome: [
      "Välkommen {n}! Spetsa öronen.",
      "{n} är här. Hoppas hörseln är på topp!",
      "Där kom {n}! Nu ska vi lyssna noga.",
      "Hej {n}! Känner du igen ljudet av seger?",
      "Välkommen {n}, kvällens ljudexpert!",
      "{n} har anslutit. Öronen redo?"
    ],
    turn: ["Din tur, {n}! Lyssna noga.", "{n}, nu gäller det öronen!", "Över till {n}!", "{n}, vad hör du?"],
    lead: ["Nästa ljud!", "Lyssna nu…", "Den här är lite knepig.", "Tyst i salongen!"],
    okAll: ["Alla hade rätt. Vilka öron!", "Fullträff för alla!"],
    okSome: ["Snyggt lyssnat!", "Rätt placerat!", "Bra öra!", "Prick rätt!"],
    miss: ["Aj, fel år!", "Nära, men inte riktigt.", "Den lurade öronen.", "Lyssna igen nästa gång!"],
    extra: ["Rätt ljud! {n} får ett kort till!", "Bra öra, {n}! Extra tur!"],
    oneLeft: ["{n} behöver bara ett kort till!", "{n} är ett kort från vinst!"],
    winner: ["Grattis {n}, kvällens ljudmästare!", "{n} vinner med öronen i topp!"]
  },
  latar: {
    welcome: [
      "Där kom {n}, hoppas du har övat i duschen!",
      "Välkommen {n}! Musiken är redo.",
      "{n} är här. Kvällens musiknörd?",
      "Hej {n}! Dags att visa vad du kan om hitlåtar.",
      "Välkommen {n}. Sjung gärna med, men tyst!",
      "{n} har anslutit. Nu blir det musik!"
    ],
    turn: ["Din tur, {n}!", "{n}, vilket år kom låten?", "Över till {n}!", "{n}, lyssna och placera!"],
    lead: ["Nästa låt!", "Känner ni igen den här?", "Lyssna noga nu.", "Den här kanske väcker minnen."],
    okAll: ["Alla hade rätt. Ni är ju levande topplistor!", "Fullträff för alla!"],
    okSome: ["Snyggt placerat!", "Rätt år!", "Musikkunskap på hög nivå!", "Prick rätt!"],
    miss: ["Aj, fel år!", "Nära, men inte riktigt.", "Den låten lurade dig.", "Den kom faktiskt ett annat år.", "Fel decennium, men bra försök!"],
    oneLeft: ["{n} behöver bara ett kort till!", "Se upp, {n} är ett kort från vinst!", "Ett kort kvar för {n}. Håll i er!"],
    winner: ["Grattis {n}, kvällens musikmästare!", "{n} vinner! Ett ärevarv till tonerna av segern."]
  }
};

// Introduktion när spelet startar: idé, antal och poäng
export function introText(g, st) {
  const n = st.total || 0, tgt = st.target, one = st.variant === "turn";
  const how = one ? "Ni turas om, och den som har turen placerar kortet." : "Alla placerar samtidigt på sin mobil.";
  if (st.night && st.night.idx === 0) {
    return `Välkomna till spelkvällen! Ikväll blir det fyra rundor: Frågesport, Händelser, Ljud och Låtar. ` +
      `Varje runda ger kvällspoäng: tio till vinnaren, åtta till tvåan och så vidare. Den som har flest kvällspoäng efter sista rundan vinner kvällen! Först ut: ` + introText(g, { ...st, night: null });
  }
  if (st.night) return `Runda ${st.night.idx + 1}: ${st.night.name}! ` + introText(g, { ...st, night: null });
  if (g === "quiz") return `Dags för frågesport! ${n} frågor väntar. Svara rätt på mobilen, och ju snabbare du svarar, desto fler poäng. ` +
    `Svarar du rätt flera gånger i rad blir det bonus.` + (st.blitzOn && n > 3 ? " De tre sista frågorna är blixtfinal med dubbla poäng, så ge inte upp!" : " Lycka till!");
  if (g === "handelser") return `Nu ska vi resa i tiden! Varje kort är en händelse. Placera den på rätt plats i din tidslinje, före eller efter dina andra kort. ${how} Först till ${tgt} kort vinner!`;
  if (g === "ljud") return `Spetsa öronen! Ni hör ett ljud. Placera det på rätt år i din tidslinje. ${how}` +
    (st.extraTurn ? " Känner du igen ljudet får du ett kort till." : "") + ` Först till ${tgt} kort vinner!`;
  if (g === "latar") return `Nu blir det musik! Ni hör en låt. Placera den på rätt år i din tidslinje. ${how}` +
    (st.bonus ? " Placerar du rätt får du gissa låten för en bonus." : "") + ` Först till ${tgt} kort vinner!`;
  return `Välkomna! ${n} frågor väntar. Lycka till!`;
}

// Kort version för TV-bilden (punkter)
export function introPoints(g, st) {
  const n = st.total || 0, tgt = st.target;
  if (g === "quiz") return ["Svara på mobilen", `${n} frågor`, "Snabbare svar = fler poäng", "Rätt flera gånger i rad = bonus"].concat(st.blitzOn && n > 3 ? ["⚡ De tre sista: dubbla poäng"] : []);
  const base = [st.variant === "turn" ? "Ni turas om" : "Alla spelar samtidigt", "Placera kortet rätt i din tidslinje", `Först till ${tgt} kort vinner`];
  if (g === "ljud" && st.extraTurn) base.push("Rätt ljud = ett kort till");
  if (g === "latar" && st.bonus) base.push("Rätt placerat = gissa låten för bonus");
  return base;
}
