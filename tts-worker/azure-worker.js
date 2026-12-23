// Frågesportens röst via Microsoft Azure: en Cloudflare Worker som gör om text till tal.
// Nyckeln ligger bara här, som hemligheten AZURE_KEY, och syns aldrig på quiz.lodh.se.
// Anrop: GET /tts?v=sofie&t=Texten som ska läsas upp  →  mp3
// Röster: sofie, mattias, hillevi (svenska neurala röster).
// Svar som redan hämtats sparas i Cloudflares cache i 30 dagar, så samma fråga kostar bara en gång.

const ALLOWED = ["https://quiz.lodh.se"];
const VOICES = { sofie: "sv-SE-SofieNeural", mattias: "sv-SE-MattiasNeural", hillevi: "sv-SE-HilleviNeural" };
const MAX_CHARS = 400;

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const origin = req.headers.get("Origin") || "";
    const cors = { "Access-Control-Allow-Origin": ALLOWED.includes(origin) ? origin : ALLOWED[0], "Vary": "Origin" };
    if (req.method === "OPTIONS") return new Response(null, { headers: { ...cors, "Access-Control-Allow-Methods": "GET" } });
    if (url.pathname !== "/tts") return new Response("Frågesportens röst är igång.", { headers: cors });

    // Ljud som spelas med <audio> skickar ingen Origin, så kolla även Referer
    const from = origin || (req.headers.get("Referer") || "");
    if (!ALLOWED.some(a => from.startsWith(a))) return new Response("Inte tillåtet", { status: 403, headers: cors });

    const text = (url.searchParams.get("t") || "").replace(/\s+/g, " ").trim().slice(0, MAX_CHARS);
    const key = (url.searchParams.get("v") || "sofie").toLowerCase();
    const voice = VOICES[key] || VOICES.sofie;
    if (!text) return new Response("Ingen text", { status: 400, headers: cors });
    if (!env.AZURE_KEY || !env.AZURE_REGION) return new Response("AZURE_KEY eller AZURE_REGION saknas i workern", { status: 500, headers: cors });

    // Cache: samma röst och text ger samma ljud
    const cache = caches.default;
    const cacheKey = new Request(`https://cache.fragesport/${key}/${encodeURIComponent(text)}`);
    const hit = await cache.match(cacheKey);
    if (hit) return new Response(hit.body, { headers: { ...cors, "Content-Type": "audio/mpeg", "X-Cache": "HIT" } });

    const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const ssml = `<speak version="1.0" xml:lang="sv-SE"><voice name="${voice}"><prosody rate="+5%">${esc(text)}</prosody></voice></speak>`;
    const r = await fetch(`https://${env.AZURE_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": env.AZURE_KEY,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
        "User-Agent": "fragesport-rost"
      },
      body: ssml
    });
    if (!r.ok) return new Response(`Azure svarade ${r.status}: ${(await r.text()).slice(0, 200)}`, { status: 502, headers: cors });

    const audio = await r.arrayBuffer();
    ctx.waitUntil(cache.put(cacheKey, new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "public, max-age=2592000" } })));
    return new Response(audio, { headers: { ...cors, "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400" } });
  }
};
