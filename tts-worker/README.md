# Frågesportens röst

Två varianter finns. Använd **Azure** (rekommenderas): naturliga svenska röster och 0,5 miljoner tecken gratis per månad.

- `azure-worker.js` – Microsoft Azure (Sofie, Mattias, Hillevi). Kräver hemligheten `AZURE_KEY` och variabeln `AZURE_REGION`.
- `worker.js` – OpenAI (äldre variant, kostar pengar). Kräver `OPENAI_API_KEY`.

Workerns adress läggs in som `TTS_URL` i `js/config.js`. Tom adress = webbläsarens inbyggda röst.

På TV-sidan:
- `?rost=mattias` eller `?rost=hillevi` byter röst (standard Sofie).
- `?rost=system` använder webbläsarens inbyggda röst.
- Svarar molnet inte går TV:n automatiskt över till webbläsarens röst.

---

# Frågesportens röst (OpenAI via Cloudflare Worker)

TV-sidan skickar texten som ska läsas upp till den här workern. Workern hämtar talet från OpenAI och skickar tillbaka ljudet.
API-nyckeln ligger bara i workern och syns aldrig på den publika sidan.

## Så sätter du upp den

1. **OpenAI-nyckel.** Gå till platform.openai.com, fyll på en liten summa krediter (ChatGPT-abonnemanget gäller inte API:t) och skapa en API-nyckel.
   Sätt en **månadsgräns** under Limits, till exempel 5 dollar, så kan det aldrig kosta mer.
2. **Cloudflare Worker.** Skapa ett gratiskonto på cloudflare.com. Välj Workers & Pages → Create → Worker,
   döp den till till exempel `fragesport-rost`, tryck Deploy och sedan Edit code. Ersätt koden med innehållet i `worker.js` och tryck Deploy.
3. **Lägg in nyckeln.** I workerns Settings → Variables and Secrets: lägg till en **Secret** med namnet `OPENAI_API_KEY` och nyckeln som värde.
4. **Koppla ihop.** Workerns adress ser ut som `https://fragesport-rost.<ditt-namn>.workers.dev`.
   Den läggs in som `TTS_URL` i `js/config.js`.

## Testa

`https://quiz.lodh.se/tv.html?vardtest` → klicka på sidan. Uppe till vänster står om OpenAI-rösten fungerar.

- `?rostval=cedar` provar en annan röst (marin, cedar, coral, sage, ash, ballad, verse, alloy, echo, shimmer).
- `?rost=system` använder webbläsarens inbyggda röst i stället.

## Valfria inställningar i workern (Variables)

| Namn | Betydelse |
|---|---|
| `MODE` | `realtime` = hoppa direkt till Realtime-API:t |
| `TTS_MODEL` | Modell för Speech-API:t (standard `gpt-4o-mini-tts`) |
| `REALTIME_MODEL` | Modell för Realtime-API:t (standard `gpt-realtime-2.1-mini`) |

OpenAI stänger Speech-modellerna den 6 januari 2027. Workern går då automatiskt över till Realtime-API:t.
