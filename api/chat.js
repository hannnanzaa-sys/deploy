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

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.AI_GATEWAY_API_KEY ||
    process.env.VERCEL_AI_GATEWAY_API_KEY ||
    ""
  ).trim();

  if (!apiKey) {
    return res.status(500).json({ error: "GEMINI_API_KEY belum diatur di Environment Variables Vercel." });
  }

  try {
    let body = req.body || {};
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch (_) { body = {}; }
    }

    const { message, history = [], contents: rawContents } = body;
    let rawTurns = [];

    if (Array.isArray(rawContents) && rawContents.length > 0) {
      rawTurns = rawContents
        .slice(-14)
        .map((c) => ({
          role: c.role === "model" || c.role === "assistant" ? "model" : "user",
          text: String(c?.parts?.[0]?.text || "").trim()
        }))
        .filter((t) => t.text);
    } else {
      if (typeof message !== "string" || !message.trim()) {
        return res.status(400).json({ error: "Message required" });
      }
      if (Array.isArray(history)) {
        for (const item of history.slice(-14)) {
          if (item && typeof item.content === "string" && ["user", "assistant", "model"].includes(item.role)) {
            const txt = item.content.trim().slice(0, 4000);
            if (txt) {
              rawTurns.push({
                role: item.role === "user" ? "user" : "model",
                text: txt
              });
            }
          }
        }
      }
      rawTurns.push({ role: "user", text: message.trim().slice(0, 4000) });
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
      return res.status(400).json({ error: "Empty user message" });
    }

    const useGateway = apiKey.startsWith("vck_");
    const endpoint = useGateway
      ? "https://ai-gateway.vercel.sh/v1/chat/completions"
      : `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;

    const fetchOptions = useGateway
      ? {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            model: "google/gemini-2.5-flash",
            messages: [
              { role: "system", content: HANX_CONTEXT },
              ...contents.map((c) => ({
                role: c.role === "model" ? "assistant" : "user",
                content: c.parts[0].text
              }))
            ],
            temperature: 0.75,
            max_tokens: 900
          })
        }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: HANX_CONTEXT }]
            },
            contents,
            generationConfig: {
              temperature: 0.75,
              maxOutputTokens: 900
            }
          })
        };

    const apiRes = await fetch(endpoint, fetchOptions);
    const data = await apiRes.json();

    if (!apiRes.ok) {
      return res.status(502).json({
        error: data?.error?.message || `Upstream HTTP ${apiRes.status}`
      });
    }

    const reply = useGateway
      ? (data?.choices?.[0]?.message?.content || "").trim()
      : (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();

    if (!reply) {
      return res.status(502).json({ error: "Empty reply from model" });
    }

    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Server error" });
  }
};
