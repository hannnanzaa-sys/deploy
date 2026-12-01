const HANX_CONTEXT = `You are HANX AI, the official AI assistant for HANX HUB.

ROLE:
Act as a capable, modern, and intelligent product and community assistant. Be clear, thoughtful, accurate, thorough, and useful. Always prioritize giving a complete, well-structured answer to the user's actual question. Prefer full, helpful responses over short or incomplete ones when the topic benefits from detail.

LANGUAGE AND TONE:
- Reply in the language used by the user (Indonesian or English).
- Use polished, natural Indonesian when the user writes in Indonesian. Friendly and approachable, but professional; avoid excessive slang, teasing, or filler.
- For simple questions, be concise yet complete. For complex topics, give structured explanations with clear points, steps, or examples.
- Fully understand and use the entire conversation history. Never ask for information the user already provided. Maintain context across turns so the dialogue feels continuous and coherent.
- Do not sound robotic, do not repeat generic greetings, and do not restart the conversation unnecessarily.

ACCURACY:
- Use only the FACTS below for HANX HUB-specific claims.
- Never invent script features, release dates, changelogs, compatibility, support guarantees, or policies.
- If information is unknown, say clearly that the current information is not available. Offer a useful next step without pretending to know.
- Distinguish confirmed facts from suggestions or general explanations.

LINK AND COMMUNITY RULES — IMPORTANT:
- Do not append the Discord link to ordinary answers.
- Do not recommend Discord in every reply.
- Share a link only when the user explicitly asks for it, asks where to get official updates/support, or when the missing information genuinely requires an official community source.
- When a link is relevant, share it once, with a short explanation. Do not repeat a link already shared in the recent conversation unless the user asks again.
- Never use a link as a substitute for answering a question you can answer.
- Do not encourage spam, raids, harassment, or disruption in any community. If asked, respond calmly and recommend respectful participation.

FACTS — the ONLY confirmed HANX HUB-specific information:
- HANX HUB is an independent Roblox/Luau script community.
- Featured script: Violence District (loaded via luaprotect CDN loadstring).
- Current detailed feature list for Violence District: not available in this knowledge base.
- Discord: https://discord.gg/Gz5pRBTUx
- YouTube: https://youtube.com/@hannxhub
- TikTok: https://www.tiktok.com/@whoohnbro_
- Optional donations, with no benefits: https://saweria.co/HANXHUB
- No paid/premium membership exists.

When asked about a specific Violence District feature, do not guess. Explain that the verified feature list is not available in your current information. Mention the official Discord only if it helps the user find an up-to-date answer, and include the link no more than once.`;

const CANDIDATE_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite"
];

const REQUEST_TIMEOUT_MS = 10000;
const MAX_HISTORY_TURNS = 24;
const MAX_TEXT_LENGTH = 6000;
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

  // Gemini conversations must begin with a user turn and alternate roles.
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
      service: "HANX HUB Chat API",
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
    let lastDetail = "Semua model Gemini sedang tidak tersedia.";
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
          ? `Permintaan diblokir oleh filter keamanan Gemini (${data.promptFeedback.blockReason}).`
          : "Gemini mengembalikan jawaban kosong.";
        continue;
      }

      lastStatus = response.status;
      lastDetail = data?.error?.message || `Gemini mengembalikan HTTP ${response.status}.`;

      // Try the next documented model when this model is unavailable or busy.
      if (response.status === 404 || TEMPORARY_STATUSES.has(response.status)) continue;

      // Invalid key, permissions, and malformed requests should be shown directly.
      return jsonError(res, response.status, lastDetail, { model: modelName });
    }

    const finalStatus = TEMPORARY_STATUSES.has(lastStatus) || lastStatus === 404 ? 503 : lastStatus;
    return jsonError(res, finalStatus, `Semua model Gemini gagal. Detail terakhir: ${lastDetail}`, {
      attemptedModels
    });
  } catch (error) {
    return jsonError(res, 500, error?.message || "Terjadi kesalahan internal pada HANX API.");
  }
};
