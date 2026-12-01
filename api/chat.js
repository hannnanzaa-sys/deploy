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

  const gwKey = (
    process.env.AI_GATEWAY_API_KEY ||
    process.env.VERCEL_AI_GATEWAY_API_KEY ||
    ""
  ).trim();

  if (!gwKey) {
    return res.status(500).json({ error: "AI_GATEWAY_API_KEY belum diatur di Environment Variables Vercel." });
  }

  if (!gwKey.startsWith("vck_")) {
    return res.status(500).json({ error: "Key harus berawalan vck_ dari Vercel AI Gateway." });
  }

  try {
    let body = req.body || {};
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch (_) { body = {}; }
    }

    const { message, history = [], contents: rawContents } = body;
    const messages = [{ role: "system", content: HANX_CONTEXT }];

    if (Array.isArray(rawContents) && rawContents.length > 0) {
      for (const c of rawContents.slice(-14)) {
        const text = String(c?.parts?.[0]?.text || "").trim();
        if (text) {
          messages.push({
            role: c.role === "model" || c.role === "assistant" ? "assistant" : "user",
            content: text.slice(0, 4000)
          });
        }
      }
    } else {
      if (typeof message !== "string" || !message.trim()) {
        return res.status(400).json({ error: "Message required" });
      }
      if (Array.isArray(history)) {
        for (const item of history.slice(-14)) {
          if (item && typeof item.content === "string" && ["user", "assistant", "model"].includes(item.role)) {
            const txt = item.content.trim().slice(0, 4000);
            if (txt) {
              messages.push({
                role: item.role === "user" ? "user" : "assistant",
                content: txt
              });
            }
          }
        }
      }
      messages.push({ role: "user", content: message.trim().slice(0, 4000) });
    }

    const apiRes = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${gwKey}`
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages,
        temperature: 0.75,
        max_tokens: 900
      })
    });

    const data = await apiRes.json();

    if (!apiRes.ok) {
      return res.status(502).json({
        error: data?.error?.message || `AI Gateway HTTP ${apiRes.status}`
      });
    }

    const reply = (data?.choices?.[0]?.message?.content || "").trim();
    if (!reply) {
      return res.status(502).json({ error: "Empty reply from AI Gateway" });
    }

    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Server error" });
  }
};
