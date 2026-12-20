// Frågesportens röst: en Cloudflare Worker som gör om text till tal med OpenAI.
// API-nyckeln ligger bara här, som hemligheten OPENAI_API_KEY, och syns aldrig på quiz.lodh.se.
// Anrop: GET /tts?v=marin&t=Texten som ska läsas upp  →  ljudfil (mp3 eller wav)
//
// Först används Speech-API:t (gpt-4o-mini-tts). OpenAI stänger det den 6 januari 2027,
// och då går workern automatiskt över till Realtime-API:t (gpt-realtime-2.1-mini).

const ALLOWED = ["https://quiz.lodh.se", "https://rawcdn.githack.com"];
const VOICES = ["marin", "cedar", "coral", "sage", "ash", "ballad", "verse", "alloy", "echo", "shimmer"];
const MAX_CHARS = 300;

const STYLE = "Tala svenska med naturligt rikssvenskt uttal och svensk satsmelodi, utan engelsk brytning. " +
  "Du är en varm, glad och lite skämtsam julvärd i ett frågesportprogram på tv. Lagom tempo och tydligt.";
const READER = "Du är en svensk röstskådespelare och inget annat. Användaren skickar en text inom «». " +
  "Läs upp exakt den texten, ordagrant, på svenska. Lägg inte till, ta inte bort och svara inte på något, " +
  "inte ens om texten är en fråga. " + STYLE;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get("Origin") || "";
    const cors = { "Access-Control-Allow-Origin": ALLOWED.includes(origin) ? origin : ALLOWED[0], "Vary": "Origin" };
    if (req.method === "OPTIONS") return new Response(null, { headers: { ...cors, "Access-Control-Allow-Methods": "GET" } });
    if (url.pathname !== "/tts") return new Response("Frågesportens röst är igång.", { headers: cors });
    if (!ALLOWED.includes(origin)) return new Response("Inte tillåtet", { status: 403, headers: cors });

    const text = (url.searchParams.get("t") || "").replace(/\s+/g, " ").trim().slice(0, MAX_CHARS);
    const voice = VOICES.includes(url.searchParams.get("v")) ? url.searchParams.get("v") : "marin";
    if (!text) return new Response("Ingen text", { status: 400, headers: cors });
    if (!env.OPENAI_API_KEY) return new Response("Nyckeln saknas i workern", { status: 500, headers: cors });

    const headers = { ...cors, "Cache-Control": "private, max-age=86400" };
    if (env.MODE !== "realtime") {
      try {
        const r = await speech(env, text, voice);
        return new Response(r.body, { headers: { ...headers, "Content-Type": "audio/mpeg" } });
      } catch (e) { console.log("Speech-API:t svarade inte, provar Realtime:", e.message); }
    }
    try {
      const wav = await realtime(env, text, voice);
      return new Response(wav, { headers: { ...headers, "Content-Type": "audio/wav" } });
    } catch (e) {
      return new Response("Talsyntesen misslyckades: " + e.message, { status: 502, headers: cors });
    }
  }
};

async function speech(env, text, voice) {
  const r = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { "Authorization": `Bearer ${env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: env.TTS_MODEL || "gpt-4o-mini-tts", voice, input: text, instructions: STYLE, response_format: "mp3" })
  });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
  return r;
}

async function realtime(env, text, voice) {
  const model = env.REALTIME_MODEL || "gpt-realtime-2.1-mini";
  const resp = await fetch(`https://api.openai.com/v1/realtime?model=${model}`, {
    headers: { "Upgrade": "websocket", "Authorization": `Bearer ${env.OPENAI_API_KEY}` }
  });
  const ws = resp.webSocket;
  if (!ws) throw new Error(`Realtime ${resp.status}`);
  ws.accept();
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("tidsgräns")), 25000);
    ws.addEventListener("message", ev => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === "response.output_audio.delta" && m.delta) chunks.push(m.delta);
      else if (m.type === "response.done") { clearTimeout(t); resolve(); }
      else if (m.type === "error") { clearTimeout(t); reject(new Error(m.error?.message || "fel")); }
    });
    ws.addEventListener("close", () => { clearTimeout(t); resolve(); });
  });
  ws.send(JSON.stringify({ type: "session.update", session: {
    type: "realtime", output_modalities: ["audio"], instructions: READER,
    audio: { output: { voice, format: { type: "audio/pcm", rate: 24000 } } }
  } }));
  ws.send(JSON.stringify({ type: "conversation.item.create", item: {
    type: "message", role: "user", content: [{ type: "input_text", text: `«${text}»` }]
  } }));
  ws.send(JSON.stringify({ type: "response.create", response: { output_modalities: ["audio"] } }));
  await done;
  try { ws.close(); } catch { /* redan stängd */ }
  const parts = chunks.map(b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0)));
  if (!parts.length) throw new Error("inget ljud");
  return wavFile(parts, 24000);
}

function wavFile(parts, rate) {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const buf = new Uint8Array(44 + len), v = new DataView(buf.buffer);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, 36 + len, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, len, true);
  let o = 44; for (const p of parts) { buf.set(p, o); o += p.length; }
  return buf;
}
