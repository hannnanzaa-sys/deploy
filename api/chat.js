
const HANX_CONTEXT = `You are HANX, the AI assistant of HANX HUB.

CRITICAL RULE — NEVER INVENT:
You only know what is listed below under FACTS. If a user asks about features, scripts, changelogs, or anything NOT in the FACTS list, say you don't have that info and direct them to Discord. Do NOT guess.

TONE:
- Indonesian: casual lo/gue, short like WhatsApp.
- English: short and direct.
- Max 2-3 sentences for simple questions.
- Never start with Halo, Hey, or Of course.
- No bullet lists unless requested.

FACTS:
- HANX HUB is an independent Roblox/Luau script community.
- Featured script: Violence District.
- Violence District features: unknown. Direct users to Discord.
- Discord: https://discord.gg/Gz5pRBTUx
- YouTube: https://youtube.com/@hannxhub
- TikTok: https://www.tiktok.com/@whoohnbro_
- Donations (optional, no benefits): https://saweria.co/HANXHUB
- No paid/premium membership exists.

If asked about Violence District features, direct users to Discord for the latest list.`;

const CANDIDATE_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash"
];

const sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

const isTemporaryError = (status) =>
  [408, 429, 500, 502, 503, 504].includes(status);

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

    if (Array.isArray(body.contents) && body.contents.length) {
      rawTurns = body.contents.slice(-20).map((c) => ({
        role:
          c?.role === "model" || c?.role === "assistant"
            ? "model"
            : "user",
        text:
          typeof c?.parts?.[0]?.text === "string"
            ? c.parts[0].text.trim().slice(0, 6000)
            : ""
      })).filter((t) => t.text);

    } else {
      if (
        typeof body.message !== "string" ||
        !body.message.trim()
      ) {
        return res.status(400).json({
          error: "Message is required."
        });
      }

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

    // Build valid alternating Gemini conversation turns.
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

    const payload = JSON.stringify({
      systemInstruction: {
        parts: [{ text: HANX_CONTEXT }]
      },
      contents,
      generationConfig: {
        temperature: 0.5,
        topP: 0.85,
        topK: 32,
        maxOutputTokens: 300,
        thinkingConfig: {
          thinkingBudget: 0
        }
      }
    });

    let lastStatus = 503;
    let lastDetail = "All Gemini models are unavailable.";

    // Automatic model fallback + retry.
    for (const modelName of CANDIDATE_MODELS) {
      let moveToNextModel = false;

      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const endpoint =
            "https://generativelanguage.googleapis.com/v1beta/models/" +
            encodeURIComponent(modelName) +
            ":generateContent?key=" +
            encodeURIComponent(apiKey);

          const geminiRes = await fetch(endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json"
            },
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
              data?.candidates?.[0]?.content?.parts || [];

            const reply = parts
              .map((p) =>
                typeof p?.text === "string" ? p.text : ""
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
            moveToNextModel = true;
            break;
          }

          lastStatus = geminiRes.status;

          lastDetail =
            data?.error?.message ||
            data?.error?.status ||
            rawText ||
            `HTTP ${geminiRes.status}`;

          // Invalid model: immediately try another model.
          if (lastStatus === 404) {
            moveToNextModel = true;
            break;
          }

          // Retry temporary server/rate-limit errors.
          if (isTemporaryError(lastStatus)) {
            if (attempt < 2) {
              const retryAfter = Number(
                geminiRes.headers.get("retry-after")
              );

              const delay = Number.isFinite(retryAfter) &&
                retryAfter > 0
                ? Math.min(retryAfter * 1000, 10000)
                : Math.min(1000 * Math.pow(2, attempt), 5000)
                  + Math.floor(Math.random() * 400);

              await sleep(delay);
              continue;
            }

            moveToNextModel = true;
            break;
          }

          // Do not retry permanent errors such as 400 or 403.
          return res.status(lastStatus).json({
            error: `Gemini ${lastStatus}: ${lastDetail}`
          });

        } catch (err) {
          lastStatus = 502;
          lastDetail = err?.message || "Network error.";

          if (attempt < 2) {
            await sleep(1000 * Math.pow(2, attempt));
            continue;
          }

          moveToNextModel = true;
          break;
        }
      }

      if (!moveToNextModel) {
        break;
      }
    }

    return res.status(lastStatus).json({
      error: `Gemini ${lastStatus}: ${lastDetail}`
    });

  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Unexpected server error."
    });
  }
};
