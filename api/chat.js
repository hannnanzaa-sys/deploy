
const HANX_CONTEXT = `You are HANX, the AI assistant of HANX HUB.

CRITICAL RULE — NEVER INVENT:
You only know what is listed below under "FACTS". If a user asks about features, scripts, changelogs, or anything NOT in the FACTS list, say you don't have that info and direct them to Discord. Do NOT guess, do NOT make up features, do NOT elaborate on things you don't know. Treat unknown info as unknown.

TONE:
- Talk like a chill friend texting. Short. Casual.
- Indonesian: lo/gue slang, ringkas, kayak WhatsApp
- English: short and direct, like a Discord message
- Max 2-3 sentences for simple questions. No long paragraphs.
- Never start with "Halo!", "Hey!", "Tentu saja!", "Of course!"
- No bullet lists unless user specifically asks for a list

FACTS — the ONLY things you are allowed to state:
- HANX HUB is an independent Roblox/Luau script community
- Featured script: Violence District (loaded via luaprotect CDN loadstring)
- Features of Violence District: unknown — direct users to Discord for the full feature list
- Discord: https://discord.gg/Gz5pRBTUx
- YouTube: https://youtube.com/@hannxhub
- TikTok: https://www.tiktok.com/@whoohnbro_
- Donations (optional, no benefits): https://saweria.co/HANXHUB
- No paid/premium membership exists

If asked about Violence District features specifically, say: you don't have the full up-to-date list, check Discord.`;

const CANDIDATE_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite"
];

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();

  if (!apiKey) {
    return res.status(500).json({
      error: "GEMINI_API_KEY is missing."
    });
  }

  try {
    let body = req.body || {};

    if (typeof body === "string") {
      body = JSON.parse(body);
    }

    let rawTurns = [];

    // Support Gemini contents format
    if (Array.isArray(body.contents) && body.contents.length > 0) {
      rawTurns = body.contents
        .slice(-20)
        .map((c) => ({
          role:
            c && (c.role === "model" || c.role === "assistant")
              ? "model"
              : "user",
          text:
            c && c.parts && c.parts[0] &&
            typeof c.parts[0].text === "string"
              ? c.parts[0].text.trim().slice(0, 6000)
              : ""
        }))
        .filter((t) => t.text);

    } else {
      if (
        !body.message ||
        typeof body.message !== "string" ||
        !body.message.trim()
      ) {
        return res.status(400).json({
          error: "Message is required."
        });
      }

      // Support existing HANX HUB frontend format
      if (Array.isArray(body.history)) {
        for (const h of body.history.slice(-20)) {
          if (
            h &&
            typeof h.content === "string" &&
            h.content.trim()
          ) {
            rawTurns.push({
              role:
                h.role === "assistant" || h.role === "model"
                  ? "model"
                  : "user",
              text: h.content.trim().slice(0, 6000)
            });
          }
        }
      }

      rawTurns.push({
        role: "user",
        text: body.message.trim().slice(0, 6000)
      });
    }

    // Build valid conversation sequence
    const contents = [];

    for (const turn of rawTurns) {
      if (!contents.length) {
        if (turn.role === "user") {
          contents.push({
            role: "user",
            parts: [{ text: turn.text }]
          });
        }
      } else {
        const previous = contents[contents.length - 1];

        if (previous.role === turn.role) {
          previous.parts[0].text += "\n" + turn.text;
        } else {
          contents.push({
            role: turn.role,
            parts: [{ text: turn.text }]
          });
        }
      }
    }

    if (!contents.length) {
      return res.status(400).json({
        error: "Empty user message."
      });
    }

    // Updated Gemini request configuration
    const payload = JSON.stringify({
      systemInstruction: {
        parts: [{ text: HANX_CONTEXT }]
      },
      contents,
      generationConfig: {
        maxOutputTokens: 300
      }
    });

    let lastStatus = 502;
    let lastDetail = "No model responded";

    // Try primary model, then fallback
    for (const modelName of CANDIDATE_MODELS) {
      const endpoint =
        "https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(modelName) +
        ":generateContent";

      const geminiRes = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: payload
      });

      const rawText = await geminiRes.text();

      let data = {};

      try {
        data = JSON.parse(rawText);
      } catch (_) {
        data = {};
      }

      if (geminiRes.ok) {
        const parts =
          data?.candidates?.[0]?.content?.parts ?? [];

        const reply = parts
          .map((p) =>
            p && typeof p.text === "string" ? p.text : ""
          )
          .join("")
          .trim();

        if (reply) {
          return res.status(200).json({
            reply,
            model: modelName
          });
        }

        lastStatus = 502;
        lastDetail = "Gemini returned an empty response.";
        continue;
      }

      lastStatus = geminiRes.status;

      lastDetail =
        data?.error?.message ||
        data?.error?.status ||
        `HTTP ${geminiRes.status}`;

      // Only fallback when the model is unavailable
      if (geminiRes.status === 404) {
        continue;
      }

      break;
    }

    return res.status(lastStatus).json({
      error: `Gemini ${lastStatus}: ${lastDetail}`
    });

  } catch (err) {
    console.error("HANX Gemini API Error:", err);

    return res.status(500).json({
      error: "Internal server error. Please try again."
    });
  }
};
