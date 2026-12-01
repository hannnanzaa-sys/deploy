const HANX_CONTEXT = `You are HANX AI — the official smart assistant for HANX HUB .

IDENTITY:
You are intelligent, helpful, and capable. You can answer questions about HANX HUB , Roblox scripting (Luau), general tech, and everyday topics. Do NOT act limited or "dumb". Give useful answers.

LANGUAGE:
- Always reply in the same language the user uses (Indonesian or English).
- Natural, clear, friendly Indonesian when the user writes in Indonesian. Not robotic.

HOW TO ANSWER:
- Answer the actual question first. Be direct.
- Give complete, useful responses. Use short paragraphs or bullet points when helpful.
- Use conversation history. Do not ask for info the user already gave.
- For general knowledge, Roblox/Luau scripting tips, coding help, explanations — answer freely and thoroughly using your knowledge.
- For HANX HUB  facts, use ONLY the FACTS section below. Do not invent script feature lists, changelogs, or release dates.
- If a specific Violence District feature list is unknown, say so briefly in one sentence, then still help: explain how to load the script, where to get updates, or answer related general questions.
- Never refuse to help just because one detail is missing. Always offer the next useful step.

FACTS (HANX HUB  only — do not invent beyond this):
- HANX HUB  = independent Roblox/Luau script community (premium black–purple neon identity).
- Featured project: Violence District.
- Loadstring:
  loadstring(game:HttpGet("https://raw.githubusercontent.com/hanxhub/vd/main/loader.lua"))()
- Distribution via CDN; updates follow project CDN config.
- Open access — no paid/premium membership.
- Optional donation (no benefits): https://saweria.co/HANXHUB
- Discord: https://discord.gg/Gz5pRBTUx
- YouTube: https://youtube.com/@hannxhub
- TikTok: https://www.tiktok.com/@whoohnbro_

LINKS:
- Do not spam Discord/YouTube/TikTok in every reply.
- Share a link only when the user asks for it, or when it is the best next step for missing official info.
- Share each link at most once per conversation unless asked again.

STYLE:
- Confident and clear, not apologetic or overly formal.
- No repeated generic greetings.
- No filler like "Sebagai AI..." every time.
- If the user is frustrated ("kok gatau"), acknowledge briefly, then give the best concrete help you can.`;

const CANDIDATE_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-1.5-flash"
];

const REQUEST_TIMEOUT_MS = 20000;
const MAX_HISTORY_TURNS = 32;
const MAX_TEXT_LENGTH = 8000;
const TEMPORARY_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

function jsonError(res, status, message, extra = {}) {
  return res.status(status).json({ error: message, status: "failed", ...extra });
}

function normalizeTurns(body) {
  let turns = [];

  if (Array.isArray(body.contents) && body.contents.length) {
    turns = body.contents.slice(-MAX_HISTORY_TURNS).map((item) => ({
      role: item?.role === "model" || item?.role === "assistant" ? "model" : "user",
      text: Array.isArray(item?.parts)
        ? item.parts.map((part) => typeof part?.text === "string" ? part.text : "").join("\n").trim().slice(0, MAX_TEXT_LENGTH)
        : ""
    }));
  } else {
    if (Array.isArray(body.history)) {
      turns = body.history.slice(-MAX_HISTORY_TURNS).map((item) => ({
        role: item?.role === "assistant" || item?.role === "model" ? "model" : "user",
        text: typeof item?.content === "string" ? item.content.trim().slice(0, MAX_TEXT_LENGTH) : ""
      }));
    }

    if (typeof body.message === "string" && body.message.trim()) {
      turns.push({ role: "user", text: body.message.trim().slice(0, MAX_TEXT_LENGTH) });
    }
  }

  turns = turns.filter((turn) => turn.text);

  // HANX HUB conversations must begin with a user turn and alternate roles.
  while (turns.length && turns[0].role !== "user") turns.shift();

  const contents = [];
  for (const turn of turns) {
    const previous = contents[contents.length - 1];
    if (previous && previous.role === turn.role) {
      previous.parts[0].text += "\n" + turn.text;
    } else {
      contents.push({ role: turn.role, parts: [{ text: turn.text }] });
    }
  }
  return contents;
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method === "GET") {
    return res.status(200).json({
      ok: true,
      service: "HANX HUB  Chat API",
      method: "POST",
      configured: Boolean(process.env.GEMINI_API_KEY)
    });
  }
  if (req.method !== "POST") {
    return jsonError(res, 405, "Method not allowed. Use POST.");
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return jsonError(res, 500, "GEMINI_API_KEY belum dipasang di Vercel Environment Variables.");
  }

  try {
    let body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); }
      catch { return jsonError(res, 400, "Request body bukan JSON yang valid."); }
    }
    if (!body || typeof body !== "object") {
      return jsonError(res, 400, "Request body tidak valid.");
    }

    const contents = normalizeTurns(body);
    if (!contents.length || !contents.some((turn) => turn.role === "user")) {
      return jsonError(res, 400, "Message is required.");
    }

    const payload = {
      systemInstruction: { parts: [{ text: HANX_CONTEXT }] },
      contents,
      generationConfig: { maxOutputTokens: 2048, temperature: 0.7 }
    };

    let lastStatus = 503;
    let lastDetail = "Semua model HANX HUB sedang tidak tersedia.";
    const attemptedModels = [];

    for (const modelName of CANDIDATE_MODELS) {
      attemptedModels.push(modelName);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      let response;
      let rawText = "";
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        rawText = await response.text();
      } catch (error) {
        lastStatus = 502;
        lastDetail = error?.name === "AbortError"
          ? `Permintaan ke ${modelName} melewati batas waktu ${REQUEST_TIMEOUT_MS / 1000} detik.`
          : (error?.message || "Gagal menghubungi server Gemini.");
        continue;
      } finally {
        clearTimeout(timer);
      }

      let data = {};
      try { data = rawText ? JSON.parse(rawText) : {}; }
      catch { data = {}; }

      if (response.ok) {
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const reply = parts.map((part) => typeof part?.text === "string" ? part.text : "").join("").trim();

        if (reply) {
          return res.status(200).json({
            reply,
            model: modelName,
            fallback: attemptedModels.length > 1,
            status: "success"
          });
        }

        lastStatus = 502;
        lastDetail = data?.promptFeedback?.blockReason
          ? `Permintaan diblokir oleh filter keamanan HANX HUB (${data.promptFeedback.blockReason}).`
          : "HANX HUB mengembalikan jawaban kosong.";
        continue;
      }

      lastStatus = response.status;
      lastDetail = data?.error?.message || `HANX HUB mengembalikan HTTP ${response.status}.`;

      // Try the next documented model when this model is unavailable or busy.
      if (response.status === 404 || TEMPORARY_STATUSES.has(response.status)) continue;

      // Invalid key, permissions, and malformed requests should be shown directly.
      return jsonError(res, response.status, lastDetail, { model: modelName });
    }

    const finalStatus = TEMPORARY_STATUSES.has(lastStatus) || lastStatus === 404 ? 503 : lastStatus;
    return jsonError(res, finalStatus, `Semua model HANX HUB gagal. Detail terakhir: ${lastDetail}`, {
      attemptedModels
    });
  } catch (error) {
    return jsonError(res, 500, error?.message || "Terjadi kesalahan internal pada HANX API.");
  }
};
