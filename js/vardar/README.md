# Programledare för Frågesport – överlämning

Den här filen beskriver allt som behövs för att skapa eller göra om programledaren på TV:n i spelet **Frågesport** (quiz.lodh.se). Den är skriven så att en annan AI eller utvecklare kan ta över utan att känna till resten av spelet.

## Kort om spelet

- Ett Kahoot-liknande frågesportspel för sällskap. Statiska filer på GitHub Pages (repo `D3nnisl73/fragesport`, adress `https://quiz.lodh.se`) och Firebase Realtime Database för spelläget.
- Tre sidor:
  - `index.html` – spelarnas mobiler
  - `host.html` – värdsidan (skapar spelet, inloggning krävs)
  - `tv.html` – det som visas på TV:n (Chromecast eller en dator kopplad till TV:n)
- Spellägen:
  - **Frågor** – flervalsfrågor med poäng.
  - **Tidslinje** – spelarna placerar kort (låtar, ljud, händelser) i rätt år. Två varianter: alla samtidigt, eller en i taget där andra kan "sno" kortet.
- Programledaren visas bara på TV:n och bara när värden har slagit på den (rutan "🎙️ Programledare på TV:n" eller knappen "🎙️ Programledare: på/av" på värdsidan). Värdsidan går då automatiskt vidare till nästa fråga ungefär 11 sekunder efter att svaret visats.

## Arkitektur – motor + tillägg

```
tv.html
 └─ js/vardar/motor.js      MOTORN – rör normalt inte
      ├─ läser speltillståndet ur Firebase
      ├─ gör om det till händelser (se listan nedan)
      ├─ pratbubbla, uppläsning, kö, sänker klippens volym medan figuren pratar
      └─ laddar ETT tillägg:
          js/vardar/rolf.js   nuvarande programledare "Rolf"
          js/vardar/mall.js   mall att utgå från
          js/vardar/<nytt>.js ditt nya tillägg
```

**Ett nytt tillägg är en enda fil.** Den behöver inte känna till Firebase, spelreglerna eller resten av koden. Den bestämmer bara:

1. hur figuren ser ut och rör sig (SVG/HTML + CSS),
2. vad den säger vid varje händelse,
3. vilken röst den har.

### Vilket tillägg som används

- Standard är `rolf` (konstanten `STANDARD` överst i `motor.js`).
- Med adressen `tv.html?vard=<namn>` används `js/vardar/<namn>.js` i stället.
- Går tillägget inte att ladda faller motorn tillbaka på `rolf`.
- Vill man byta permanent ändrar man `STANDARD` i `motor.js` (den enda ändringen i motorn som behövs).

### Testläge

Öppna `tv.html?vardtest&vard=<namn>` (eller via raw.githack.com om sidan inte är publicerad än). Figuren visas direkt, och varje klick på skärmen spelar nästa händelse med exempeldata, så att man hör och ser alla repliker utan att starta ett spel. Webbläsaren kräver ett klick innan den får tala.

## Tilläggets format

Filen är en ES-modul som exporterar ett objekt (`export default { ... }`). Se `mall.js` för ett komplett, kommenterat exempel och `rolf.js` för ett färdigt.

| Fält | Krävs | Beskrivning |
|---|---|---|
| `id` | ja | Samma som filnamnet, t.ex. `"rolf"`. |
| `name` | nej | Visningsnamn. |
| `voice` | nej | `{ lang: "sv-SE", rate: 1, pitch: 1, enabled: true, prefer: /Alva/ }`. `rate`/`pitch` styr talsyntesen. `enabled: false` = bara pratbubbla. `prefer` väljer en viss röst om den finns. |
| `layout` | nej | CSS-längder: `width` (figurens bredd), `right`, `bottom` (placering), `bubbleRight`, `bubbleBottom` (pratbubblans plats), `reserve` (hur mycket spelytan flyttas in från höger). Standard: `24vh`, `1.5vh`, `0`, `25vh`, `18vh`, `26vh`. |
| `background` | nej | Studiobakgrund bakom hela TV-bilden: `{ image: "img/studio.webp", dim: 0.45, position: "center" }`. `image` är sökvägen räknat från `tv.html`. `dim` (0–1) mörkar ner bilden så att text och rutor ovanpå syns; standard 0.45. Visas bara när programledaren är på. Bilden bör vara 1920×1080, WebP eller JPG, helst under 300 kB. |
| `css` | nej | CSS-text som läggs in på sidan. Rotelementet heter `#vard` och får klassen `.talk` medan figuren pratar. Ge `@keyframes` unika namn. |
| `mount(root, api)` | ja | Bygger figuren i `root` (ett tomt `<div id="vard">`). `api` ger `say(text)` (lägg en replik i kön), `isSpeaking()` och `sinceActivity()` (ms sedan senaste händelse eller replik – för att hitta på hyss när det är tyst). Ska returnera `{ talk(on), mood(namn) }`. `talk(true/false)` anropas när figuren börjar/slutar prata. `mood` är valfri och anropas bara av tillägget självt via `onEvent`. |
| `onEvent(event, data, f)` | nej | Anropas vid varje händelse innan repliken sägs. `f` är objektet från `mount`. Används för t.ex. glad/besviken min, konfetti eller en gest. |
| `onSpeak(text, { rate, ms })` | nej | Anropas när en replik börjar läsas upp, med ungefärlig längd i ms. Används för läppsynk i 3D-figurer. |
| `onStop()` | nej | Anropas när uppläsningen avbryts. |
| `gags` | nej | Objekt med hyss: `{ knock() {...}, snowball() {...} }`. Hyssen läggs sist i testlägets klickvarv så att de går att prova. Tillägget bestämmer själv när de körs (t.ex. med `api.sinceActivity()`). |
| `lines` | ja* | Repliker per händelse: en lista med mallar (`"Fråga {n}. {text}"`) eller en funktion `(data) => text`. Motorn slumpar en mall, undviker samma två gånger i rad och fyller i `{fält}`. Saknas en händelse säger figuren ingenting. |
| `line(event, data)` | nej | Tar över repliksvalet helt. Returnera text, lista med texter (sägs i följd), `null` (tyst) eller `undefined` (använd `lines`). |

\* `lines` eller `line` behövs för att figuren ska säga något.

## Händelser och data

Alla texter i data är redan klara att läsas upp. Årtal är tal.

| Händelse | När | Data |
|---|---|---|
| `hello` | En spelare ansluter i lobbyn | `name`, `count` (antal spelare nu) |
| `start` | Första frågan/kortet startar | `players` (lista med namn) |
| `card` | Nytt kort i Tidslinje | `n` (kortnummer från 1), `total` (kan saknas), `clue` (ledtråden/låten som visas) |
| `turn` | Tidslinje "en i taget": vems tur det är (direkt efter `card`) | `active` |
| `question` | Ny fråga i läget Frågor | `n`, `total` (kan saknas), `text`, `options` (svarsalternativen) |
| `hurry` | 5 sekunder kvar på en fråga | `seconds` (5) |
| `steal` | Någon försöker sno kortet ("en i taget") | `stealer`, `active` |
| `tlAllRight` | Tidslinje alla samtidigt, alla hade rätt | `year`, `ok`, `all` |
| `tlNoneRight` | … ingen hade rätt | `year`, `ok`, `all` |
| `tlSomeRight` | … några hade rätt | `year`, `ok`, `all` |
| `turnActive` | "En i taget": spelaren på tur hade rätt | `year`, `got` (vem som fick kortet), `active` |
| `turnSteal` | "En i taget": någon annan snodde kortet | `year`, `got`, `active` |
| `turnNone` | "En i taget": ingen fick kortet | `year`, `got` (tom), `active` |
| `qReveal` | Svaret visas i läget Frågor | `answer` (rätt alternativ), `lead` (den som leder) |
| `winner` | Någon har vunnit (direkt efter avslöjandet, eller vid slutet) | `name` |
| `final` | Spelet är slut | `winner`, `leaderboard` (lista `{ name, score }`) |

Ordningen under ett spel är ungefär: `hello`… → `start` → (`card` [→ `turn`] | `question`) → `hurry` → [`steal`] → avslöjande-händelse [→ `winner`] → nästa kort … → `final`.

## Tekniska regler och begränsningar

- **Bara statiska filer.** Ingen byggprocess, inga npm-paket. Vanlig JavaScript (ES-moduler), SVG, CSS. Bilder kan läggas som filer i `js/vardar/` eller `img/` om de behövs, men inbyggd SVG är att föredra (skarp på TV, inga extra filer).
- **Bilder** (figur och bakgrund) läggs i mappen `img/`. Använd WebP med genomskinlig bakgrund för figuren (ingen ram eller rundade hörn – använd `filter: drop-shadow(...)` för skugga) och håll filerna små: figuren under 100 kB, bakgrunden under 300 kB.
- **TV:n är ofta en Chromecast** med svag processor. Använd CSS-animationer (transform/opacity), inte tunga canvas-loopar eller stora bilder. Figuren ska se bra ut på 1920×1080 och 1280×720. Använd `vh`-enheter.
- **Figuren får inte täcka spelet.** Den står nere till höger; spelytan flyttas in med `layout.reserve`. Rotelementet har `pointer-events: none`.
- **Rösten** är webbläsarens talsyntes (`speechSynthesis`). Chromecast och vissa TV-apparater saknar ofta svensk röst – då visas bara pratbubblan. Håll repliker korta (helst under ~20 ord), eftersom spelet går vidare efter ca 11 sekunder.
- **Ljud från spelet** (YouTube-klipp) sänks automatiskt till 25 % medan figuren pratar. Tillägget behöver inte göra något för det.
- **Inget svar får avslöjas i förväg.** I `card` och `question` får repliken inte innehålla årtalet eller rätt svar (den datan skickas inte heller med).
- Språket är svenska. Tonen för Rolf är sarkastisk men snäll – skämta om spelarna som grupp, aldrig elakt om utseende eller liknande.

## Leverans

Lämna tillbaka:
1. filen `js/vardar/<namn>.js` (och eventuella bildfiler),
2. vilket namn den ska heta, och om den ska bli standard (då ändras `STANDARD` i `motor.js`).

Filen läggs i repot `D3nnisl73/fragesport` under `js/vardar/`. Testa sedan på `https://quiz.lodh.se/tv.html?vardtest&vard=<namn>`. GitHub Pages kan cachea i några minuter; lägg till `&vv=2` (öka siffran) för att tvinga fram den nya versionen av tillägget.

## Filer i den här mappen

- `motor.js` – motorn (händelser, röst, pratbubbla). Ändras normalt inte.
- `rolf.js` – tecknad programledare (standard).
- `julvard.js` – julvärd som foto (bild i `img/`).
- `julvard3d.js` – levande 3D-julvärd i en ruta, med läppsynk och hyss. Använder TalkingHead och three.js via import map i `tv.html`.
- `mall.js` – kommenterad mall att kopiera.
- `README.md` – den här filen.
