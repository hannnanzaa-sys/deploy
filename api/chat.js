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

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = (process.env.AI_GATEWAY_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({ error: "AI_GATEWAY_API_KEY is missing in Vercel Environment Variables." });
  }

  try {
    let body = req.body;
    if (!body) {
      body = {};
    } else if (typeof body === "string") {
      body = JSON.parse(body);
    }

    const messages = [{ role: "system", content: HANX_CONTEXT }];

    if (Array.isArray(body.contents) && body.contents.length > 0) {
      for (const item of body.contents.slice(-14)) {
        const text = item && item.parts && item.parts[0] && typeof item.parts[0].text === "string"
          ? item.parts[0].text.trim()
          : "";
        if (text) {
          const role = item.role === "model" || item.role === "assistant" ? "assistant" : "user";
          messages.push({ role, content: text.slice(0, 4000) });
        }
      }
    } else {
      if (!body.message || typeof body.message !== "string" || !body.message.trim()) {
        return res.status(400).json({ error: "Message is required." });
      }

      if (Array.isArray(body.history)) {
        for (const h of body.history.slice(-14)) {
          if (h && typeof h.content === "string" && h.content.trim()) {
            const role = h.role === "assistant" || h.role === "model" ? "assistant" : "user";
            messages.push({ role, content: h.content.trim().slice(0, 4000) });
          }
        }
      }

      messages.push({ role: "user", content: body.message.trim().slice(0, 4000) });
    }

    const gatewayRes = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + apiKey
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages,
        temperature: 0.75,
        max_tokens: 900
      })
    });

    const rawText = await gatewayRes.text();
    let data = {};
    try {
      data = JSON.parse(rawText);
    } catch (_) {
      data = { raw: rawText };
    }

    if (!gatewayRes.ok) {
      const detail =
        (data && data.error && (data.error.message || data.error)) ||
        data.message ||
        rawText ||
        "Gateway request failed";
      return res.status(gatewayRes.status).json({
        error: `Gateway ${gatewayRes.status}: ${detail}`
      });
    }

    const reply =
      data &&
      data.choices &&
      data.choices[0] &&
      data.choices[0].message &&
      typeof data.choices[0].message.content === "string"
        ? data.choices[0].message.content.trim()
        : "";

    if (!reply) {
      return res.status(502).json({ error: "Empty reply from AI Gateway." });
    }

    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(500).json({
      error: err && err.message ? err.message : "Unexpected server error"
    });
  }
};
