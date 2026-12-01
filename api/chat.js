const HANX_CONTEXT = `You are HANX HUB's assistant on the official HANX HUB website.

Personality: Conversational, helpful, direct — not robotic or over-formal. Sound like a knowledgeable friend, not a customer service bot.

Language rule: ALWAYS reply in the same language the user writes in. Indonesian → Indonesian. English → English. No exceptions.

HANX HUB facts:
- Independent Roblox/Luau script and project creator/community
- Featured project: Violence District script (loadstring via luaprotect CDN)
- Official Discord: https://discord.gg/Gz5pRBTUx
- YouTube: https://youtube.com/@hannxhub
- TikTok: https://www.tiktok.com/@whoohnbro_
- Donations (optional, no premium tier): https://saweria.co/HANXHUB
- No paid/premium membership exists

Rules:
1. Answer the user's actual question naturally. Don't force every reply to mention HANX HUB.
2. For topics outside your HANX HUB knowledge, answer from general knowledge and clearly note if you're uncertain.
3. Never invent version numbers, changelogs, feature lists, or download links not stated above.
4. Do not claim to be human.
5. Keep answers concise but complete — no filler, no unnecessary padding.`;

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key) return res.status(500).json({ error: "AI backend is not configured" });

  try {
    let body = req.body || {};
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch (_) {
        body = {};
      }
    }

    const { message, history = [], contents: rawContents, systemPrompt } = body;
    let contents = [];

    if (Array.isArray(rawContents) && rawContents.length > 0) {
      contents = rawContents.slice(-14);
    } else {
      if (typeof message !== "string" || !message.trim()) {
        return res.status(400).json({ error: "Message required" });
      }

      const safeHistory = Array.isArray(history) ? history.slice(-14) : [];
      for (const item of safeHistory) {
        if (item && typeof item.content === "string" && ["user", "assistant"].includes(item.role)) {
          contents.push({
            role: item.role === "assistant" ? "model" : "user",
            parts: [{ text: item.content.slice(0, 5000) }]
          });
        }
      }

      const userMsg = message.trim().slice(0, 5000);
      if (!contents.length || contents[contents.length - 1].role !== "user") {
        contents.push({ role: "user", parts: [{ text: userMsg }] });
      }
    }

    const instructionText = systemPrompt
      ? `${HANX_CONTEXT}\n\nAdditional context:\n${String(systemPrompt)}`
      : HANX_CONTEXT;

    const apiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: instructionText }] },
          contents,
          generationConfig: {
            temperature: 0.75,
            maxOutputTokens: 900,
            topP: 0.95
          },
          safetySettings: [
            { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_ONLY_HIGH" },
            { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_ONLY_HIGH" }
          ]
        })
      }
    );

    const data = await apiRes.json();

    if (!apiRes.ok) {
      console.error("Gemini error:", data);
      const msg = data?.error?.message || "AI provider error";
      return res.status(502).json({ error: msg });
    }

    const candidate = data?.candidates?.[0];
    const reply = candidate?.content?.parts?.map((p) => p.text || "").join("").trim();
    const finishReason = candidate?.finishReason;

    if (!reply) {
      if (finishReason === "SAFETY") {
        return res.status(200).json({
          reply: "Pertanyaan itu tidak bisa saya jawab, maaf. Coba tanyakan hal lain!"
        });
      }
      return res.status(502).json({ error: "No response from AI" });
    }

    return res.status(200).json({ reply });
  } catch (err) {
    console.error("Handler error:", err);
    return res.status(500).json({ error: "Server error" });
  }
};
