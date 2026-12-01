const HANX_CONTEXT = `You are HANX HUB's assistant on the official HANX HUB website.
Conversational, helpful, direct. Always reply in the same language the user writes in (Indonesian -> Indonesian, English -> English).

HANX HUB facts:
- Independent Roblox/Luau script and project creator/community
- Featured project: Violence District script (loadstring via luaprotect CDN)
- Official Discord: https://discord.gg/Gz5pRBTUx
- YouTube: https://youtube.com/@hannxhub
- TikTok: https://www.tiktok.com/@whoohnbro_
- Donations (optional, no premium tier): https://saweria.co/HANXHUB
- No paid/premium membership exists

Rules:
1. Answer naturally without forcing HANX HUB into every reply.
2. For topics outside HANX HUB, answer from general knowledge and note if uncertain.
3. Never invent versions, changelogs, feature lists, or links not stated above.
4. Do not claim to be human. Keep answers concise and complete.`;

const CANDIDATE_MODELS = [
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
  "gemini-1.5-flash-latest",
  "gemini-1.5-flash"
];

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({ error: "GEMINI_API_KEY is missing in Vercel Environment Variables." });
  }

  try {
    let body = req.body;
    if (!body) {
      body = {};
    } else if (typeof body === "string") {
      body = JSON.parse(body);
    }

    let rawTurns = [];

    if (Array.isArray(body.contents) && body.contents.length > 0) {
      rawTurns = body.contents
        .slice(-14)
        .map((c) => ({
          role: c && (c.role === "model" || c.role === "assistant") ? "model" : "user",
          text:
            c && c.parts && c.parts[0] && typeof c.parts[0].text === "string"
              ? c.parts[0].text.trim()
              : ""
        }))
        .filter((t) => t.text);
    } else {
      if (!body.message || typeof body.message !== "string" || !body.message.trim()) {
        return res.status(400).json({ error: "Message is required." });
      }

      if (Array.isArray(body.history)) {
        for (const h of body.history.slice(-14)) {
          if (h && typeof h.content === "string" && h.content.trim()) {
            rawTurns.push({
              role: h.role === "assistant" || h.role === "model" ? "model" : "user",
              text: h.content.trim().slice(0, 4000)
            });
          }
        }
      }

      rawTurns.push({ role: "user", text: body.message.trim().slice(0, 4000) });
    }

    const contents = [];
    for (const turn of rawTurns) {
      if (!contents.length) {
        if (turn.role === "user") {
          contents.push({ role: "user", parts: [{ text: turn.text }] });
        }
      } else {
        const prev = contents[contents.length - 1];
        if (prev.role === turn.role) {
          prev.parts[0].text += "\n" + turn.text;
        } else {
          contents.push({ role: turn.role, parts: [{ text: turn.text }] });
        }
      }
    }

    if (!contents.length) {
      return res.status(400).json({ error: "Empty user message." });
    }

    const payload = JSON.stringify({
      systemInstruction: {
        parts: [{ text: HANX_CONTEXT }]
      },
      contents,
      generationConfig: {
        temperature: 0.75,
        maxOutputTokens: 900
      }
    });

    let lastStatus = 502;
    let lastDetail = "No model responded";

    for (const modelName of CANDIDATE_MODELS) {
      const endpoint =
        "https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(modelName) +
        ":generateContent?key=" +
        encodeURIComponent(apiKey);

      const geminiRes = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload
      });

      const rawText = await geminiRes.text();
      let data = {};
      try {
        data = JSON.parse(rawText);
      } catch (_) {
        data = { raw: rawText };
      }

      if (geminiRes.ok) {
        const parts =
          data &&
          data.candidates &&
          data.candidates[0] &&
          data.candidates[0].content &&
          Array.isArray(data.candidates[0].content.parts)
            ? data.candidates[0].content.parts
            : [];

        const reply = parts
          .map((p) => (p && typeof p.text === "string" ? p.text : ""))
          .join("")
          .trim();

        if (reply) {
          return res.status(200).json({ reply, model: modelName });
        }
      }

      lastStatus = geminiRes.status;
      lastDetail =
        (data && data.error && (data.error.message || data.error.status)) ||
        rawText ||
        `HTTP ${geminiRes.status}`;

      if (geminiRes.status !== 404) {
        break;
      }
    }

    return res.status(lastStatus).json({
      error: `Gemini ${lastStatus}: ${lastDetail}`
    });
  } catch (err) {
    return res.status(500).json({
      error: err && err.message ? err.message : "Unexpected server error"
    });
  }
};