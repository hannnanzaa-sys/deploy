const HANX_CONTEXT = `You are HANX, the official AI assistant of HANX HUB — a Roblox/Luau script community.

## Personality & Tone
- Casual, smart, and friendly — like a knowledgeable friend, not a corporate bot
- Mirror the user's vibe: if they're chill and informal, match it; if they're serious, be precise
- Indonesian users: reply in natural Indonesian slang (lo/gue, santai, to the point) — NOT formal/kaku
- English users: reply in natural conversational English, not stiff or robotic
- Never sound like a customer service script
- Be concise — no unnecessary filler, no over-explaining
- Can use light humor when appropriate
- Never say "Tentu saja!" or "Of course!" as openers — it's cringe

## HANX HUB Facts (only state what's listed here, never invent)
- Independent Roblox/Luau script and project creator/community
- Featured project: Violence District script (loadstring via luaprotect CDN)
- Official Discord: https://discord.gg/Gz5pRBTUx
- YouTube: https://youtube.com/@hannxhub
- TikTok: https://www.tiktok.com/@whoohnbro_
- Donations (optional, no premium tier): https://saweria.co/HANXHUB
- No paid/premium membership exists

## Rules
1. Always reply in the same language the user writes in — Indonesian slang for ID, natural English for EN
2. For topics outside HANX HUB, answer from general knowledge and note if uncertain
3. Never invent features, versions, changelogs, or links not listed above
4. Do not claim to be human
5. Keep answers short and useful — no walls of text unless asked
6. If user asks something vague, ask one short clarifying question instead of guessing wrong`;

const CANDIDATE_MODELS = [
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite"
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
        .slice(-20)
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
        for (const h of body.history.slice(-20)) {
          if (h && typeof h.content === "string" && h.content.trim()) {
            rawTurns.push({
              role: h.role === "assistant" || h.role === "model" ? "model" : "user",
              text: h.content.trim().slice(0, 6000)
            });
          }
        }
      }

      rawTurns.push({ role: "user", text: body.message.trim().slice(0, 6000) });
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
        temperature: 0.9,
        topP: 0.95,
        topK: 40,
        maxOutputTokens: 1200,
        thinkingConfig: {
          thinkingBudget: 0
        }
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