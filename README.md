# Frågesport – quiz.lodh.se

Ett eget Kahoot-liknande frågesportspel. Spelarna ansluter med mobilen, frågorna visas på TV:n (Chromecast), och poängen räknas på rätt svar plus hur snabbt man svarar.

| Sida | Adress | Används av |
|---|---|---|
| Spelare | `https://quiz.lodh.se/` | Alla mobiler (iOS och Android, ingen app behövs) |
| Värd | `https://quiz.lodh.se/host.html` | Den som leder spelet |
| TV | `https://quiz.lodh.se/tv.html?r=KOD` | Castas till TV:n |

## Så spelar ni

1. Värden öppnar **host.html**, laddar en frågefil och trycker *Skapa spelrum*.
2. TV-vyn castas till TV:n (se nedan). Där visas en QR-kod och en kod på fyra bokstäver.
3. Spelarna skannar QR-koden, skriver sitt namn och väntar.
4. Värden trycker *Starta spelet* och går vidare med knapparna mellan frågorna.

## Casta till TV:n

- **Home Assistant / dator:** `catt cast_site https://quiz.lodh.se/tv.html?r=KOD`
- **Chrome på dator:** öppna TV-länken, menyn ⋮ → *Casta…* → välj Chromecast.
- **Smart-TV:** öppna TV-länken i TV:ns webbläsare.

Om TV-vyn visar *Klicka för att aktivera ljud*, klicka en gång. Webbläsare kräver det för att spela upp ljud.

## Administratörer

Värdsidan kräver inloggning med e-post och lösenord. Spelare och TV-vyn behöver ingen inloggning.

1. Skapa kontot i Firebase-konsolen: **Authentication → Users → Add user**.
2. Kopiera kontots *User UID* och lägg till det i databasen under `admins`, med värdet `true`:
   `admins/<UID>: true`
3. Ta bort en administratör genom att ta bort raden under `admins`.

Bara konton under `admins` kan skapa spelrum. Det styrs av säkerhetsreglerna, inte bara av sidan.

## Poäng

- Rätt svar: 500–1000 poäng. Snabbare svar ger mer poäng.
- Fel svar eller inget svar: 0 poäng.
- Bonus: +100 per rätt svar i rad, från det andra, högst +500.
- Tiden mäts med Firebase-serverns klocka, så alla spelare mäts på samma sätt.

## Frågefil (JSON)

Frågefilen laddas från värdens egen enhet och läggs **inte** i det här repot. Repot är publikt, och rätt svar skulle annars synas.

```json
{
  "title": "Fredagsquiz",
  "questions": [
    {
      "text": "Vilken är Sveriges största sjö?",
      "options": ["Vättern", "Vänern", "Mälaren", "Storsjön"],
      "correct": 1,
      "time": 20,
      "points": 1000
    }
  ]
}
```

| Fält | Beskrivning |
|---|---|
| `text` | Frågan |
| `options` | 2–4 svarsalternativ |
| `correct` | Index för rätt svar (0 = första) eller samma text som rätt alternativ |
| `time` | Sekunder att svara (5–240, standard 20) |
| `points` | Maxpoäng (standard 1000) |
| `image` | Valfri bild-URL som visas på TV:n |
| `media` | Valfritt klipp, se nedan |

### Klipp (film, musik, ljud)

```json
"media": { "type": "youtube", "id": "https://youtu.be/XXXXXXXXXXX", "start": 30, "end": 45, "hide": true, "when": "before" }
```

| Fält | Beskrivning |
|---|---|
| `type` | `youtube`, `audio` (mp3), `video` (mp4) eller `image` |
| `id` | YouTube-länk eller video-id (för `youtube`) |
| `src` | Fil-URL med HTTPS (för `audio`, `video` och `image`) |
| `start` / `end` | Sekunder, spela bara den delen |
| `hide` | `true` = dölj bilden, bara ljud ("gissa låten") |
| `when` | `before` = klippet spelas först och svaren visas efteråt (standard). `during` = klippet spelas medan man svarar. |

Med `before` och angivet `start`/`end` visas svarsalternativen automatiskt när klippet är slut. Värden kan också gå vidare tidigare eller spela klippet igen.

Tänk på att vissa YouTube-videor inte tillåter inbäddning. Testa dem på TV-vyn innan spelkvällen.

## Teknik

- Statiska sidor på GitHub Pages med egen domän (`CNAME` → quiz.lodh.se).
- Firebase Realtime Database för realtidskommunikation och anonym inloggning.
- Säkerhetsreglerna finns i `database.rules.json`. Bara värden kan styra spelet och räkna poäng. Spelare kan bara skriva sitt namn och ett svar per fråga, och bara medan tiden går.
- Firebase-inställningarna finns i `js/config.js`. De är inte hemliga, eftersom åtkomsten styrs av reglerna.
