// Frågesportens röst via Microsoft Azure: en Cloudflare Worker som gör om text till tal.
// Nyckeln ligger bara här, som hemligheten AZURE_KEY, och syns aldrig på quiz.lodh.se.
// Anrop: GET /tts?v=hillevi&t=Text&hd=1&m=excited&p=5&r=5  →  mp3
// Röster: sofie, mattias, hillevi (svenska neurala röster).
// hd=1 provar HD-versionen (Dragon HD Omni) som läser med känsla; m = stämning, t.ex. excited, happy, disappointed.
//   Fungerar inte HD-rösten (finns inte, fel region eller inte i gratisnivån) används vanliga rösten automatiskt.
// p och r = tonhöjd och tempo i procent (-20…20) för den vanliga rösten, ger variation i rösten.
// Svar som redan hämtats sparas i Cloudflares cache i 30 dagar, så samma fråga kostar bara en gång.

const ALLOWED = ["https://quiz.lodh.se"];
const VOICES = { sofie: "sv-SE-SofieNeural", mattias: "sv-SE-MattiasNeural", hillevi: "sv-SE-HilleviNeural" };
const MAX_CHARS = 400;
const MOODS = ["amazed", "amused", "calm", "cheerful", "confident", "curious", "disappointed", "ecstatic", "encouraging", "excited",
  "happy", "impressed", "joking", "laughing", "optimistic", "proud", "reassuring", "sad", "serious", "shocked", "surprised", "urgent"];
const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const origin = req.headers.get("Origin") || "";
    const cors = { "Access-Control-Allow-Origin": ALLOWED.includes(origin) ? origin : ALLOWED[0], "Vary": "Origin", "Access-Control-Expose-Headers": "X-Voice, X-Cache" };
    if (req.method === "OPTIONS") return new Response(null, { headers: { ...cors, "Access-Control-Allow-Methods": "GET" } });
    if (url.pathname !== "/tts") return new Response("Frågesportens röst är igång.", { headers: cors });

    // Ljud som spelas med <audio> skickar ingen Origin, så kolla även Referer
    const from = origin || (req.headers.get("Referer") || "");
    if (!ALLOWED.some(a => from.startsWith(a))) return new Response("Inte tillåtet", { status: 403, headers: cors });

    const text = (url.searchParams.get("t") || "").replace(/\s+/g, " ").trim().slice(0, MAX_CHARS);
    const key = (url.searchParams.get("v") || "sofie").toLowerCase();
    const voice = VOICES[VOICES[key] ? key : "sofie"];
    const hd = url.searchParams.get("hd") === "1";
    const mood = MOODS.includes(url.searchParams.get("m")) ? url.searchParams.get("m") : "";
    const pitch = num(url.searchParams.get("p"), -20, 20), rate = num(url.searchParams.get("r"), -20, 20);
    if (!text) return new Response("Ingen text", { status: 400, headers: cors });
    if (!env.AZURE_KEY || !env.AZURE_REGION) return new Response("AZURE_KEY eller AZURE_REGION saknas i workern", { status: 500, headers: cors });

    // Cache: samma röst och text ger samma ljud
    const cache = caches.default;
    const cacheKey = new Request(`https://cache.fragesport/${key}/${hd ? "hd" : "std"}/${mood}/${pitch}/${rate}/${encodeURIComponent(text)}`);
    const hit = await cache.match(cacheKey);
    if (hit) return new Response(hit.body, { headers: { ...cors, "Content-Type": "audio/mpeg", "X-Cache": "HIT", "X-Voice": hit.headers.get("X-Voice") || "" } });

    const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const say = async ssml => fetch(`https://${env.AZURE_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": env.AZURE_KEY,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
        "User-Agent": "fragesport-rost"
      },
      body: ssml
    });
    let r = null, used = "standard";
    if (hd) {   // HD: rösten läser med känsla själv, stämningen anges som [excited] före texten
      const hdVoice = voice.replace("Neural", "") + ":DragonHDOmniLatestNeural";
      r = await say(`<speak version="1.0" xml:lang="sv-SE"><voice name="${hdVoice}">${mood ? `[${mood}] ` : ""}${esc(text)}</voice></speak>`);
      if (r.ok) used = "hd"; else { console.log("HD svarade", r.status, (await r.text()).slice(0, 200)); r = null; }
    }
    if (!r) {
      const pr = `rate="${rate >= 0 ? "+" : ""}${rate + 5}%" pitch="${pitch >= 0 ? "+" : ""}${pitch}%"`;
      r = await say(`<speak version="1.0" xml:lang="sv-SE"><voice name="${voice}"><prosody ${pr}>${esc(text)}</prosody></voice></speak>`);
    }
    if (!r.ok) return new Response(`Azure svarade ${r.status}: ${(await r.text()).slice(0, 200)}`, { status: 502, headers: cors });

    const audio = await r.arrayBuffer();
    ctx.waitUntil(cache.put(cacheKey, new Response(audio, { headers: { "Content-Type": "audio/mpeg", "X-Voice": used, "Cache-Control": "public, max-age=2592000" } })));
    return new Response(audio, { headers: { ...cors, "Content-Type": "audio/mpeg", "X-Voice": used, "Cache-Control": "private, max-age=86400" } });
  }
};
