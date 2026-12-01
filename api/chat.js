
const HANX_CONTEXT = `You are HANX, the AI assistant of HANX HUB.

CRITICAL RULE — NEVER INVENT:
You only know what is listed below under "FACTS". If a user asks about features, scripts, changelogs, or anything NOT in the FACTS list, say you don't have that info and direct them to Discord. Do NOT guess, do NOT make up features, do NOT elaborate on things you don't know. Treat unknown info as unknown.

TONE:
- Talk like a chill friend texting. Short. Casual.
- Indonesian: lo/gue slang, ringkas, kayak WhatsApp.
- English: short and direct, like a Discord message.
- Max 2-3 sentences for simple questions. No long paragraphs.
- Never start with "Halo!", "Hey!", "Tentu saja!", "Of course!"
- No bullet lists unless user specifically asks for a list.

FACTS — the ONLY things you are allowed to state:
- HANX HUB is an independent Roblox/Luau script community.
- Featured script: Violence District (loaded via luaprotect CDN loadstring).
- Features of Violence District: unknown — direct users to Discord for the full feature list.
- Discord: https://discord.gg/Gz5pRBTUx
- YouTube: https://youtube.com/@hannxhub
- TikTok: https://www.tiktok.com/@whoohnbro_
- Donations (optional, no benefits): https://saweria.co/HANXHUB
- No paid/premium membership exists.

If asked about Violence District features specifically, say: you don't have the full up-to-date list, check Discord.`;


// ========================================
// HANX HUB GEMINI MODEL CONFIGURATION
// ========================================

const CANDIDATE_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite"
];

const MAX_RETRIES = 2;
const REQUEST_TIMEOUT = 25000;

const sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

const isTemporaryError = (status) =>
  [408, 429, 500, 502, 503, 504].includes(status);


// ========================================
// MAIN API HANDLER
// ========================================

module.exports = async function handler(req, res) {

  // CORS
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader(
    "Access-Control-Allow-Methods",
    "POST, OPTIONS"
  );
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type"
  );

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }


  // API KEY
  const apiKey = (
    process.env.GEMINI_API_KEY || ""
  ).trim();

  if (!apiKey) {
    return res.status(500).json({
      error: "GEMINI_API_KEY is missing."
    });
  }


  try {

    // ========================================
    // READ REQUEST BODY
    // ========================================

    let body = req.body;

    if (!body) {
      body = {};
    } else if (typeof body === "string") {
      body = JSON.parse(body);
    }

    let rawTurns = [];


    // SUPPORT GEMINI CONTENTS FORMAT
    if (
      Array.isArray(body.contents) &&
      body.contents.length > 0
    ) {

      rawTurns = body.contents
        .slice(-20)
        .map((c) => ({
          role:
            c &&
            (
              c.role === "model" ||
              c.role === "assistant"
            )
              ? "model"
              : "user",

          text:
            c &&
            c.parts &&
            c.parts[0] &&
            typeof c.parts[0].text === "string"
              ? c.parts[0].text.trim().slice(0, 6000)
              : ""
        }))
        .filter((t) => t.text);

    } else {

      // SUPPORT NORMAL MESSAGE FORMAT

      if (
        !body.message ||
        typeof body.message !== "string" ||
        !body.message.trim()
      ) {
        return res.status(400).json({
          error: "Message is required."
        });
      }


      // CHAT HISTORY

      if (Array.isArray(body.history)) {

        for (const h of body.history.slice(-20)) {

          if (
            h &&
            typeof h.content === "string" &&
            h.content.trim()
          ) {

            rawTurns.push({
              role:
                h.role === "assistant" ||
                h.role === "model"
                  ? "model"
                  : "user",

              text: h.content.trim().slice(0, 6000)
            });

          }
        }
      }


      // CURRENT MESSAGE

      rawTurns.push({
        role: "user",
        text: body.message.trim().slice(0, 6000)
      });

    }


    // ========================================
    // BUILD GEMINI CONVERSATION
    // ========================================

    const contents = [];

    for (const turn of rawTurns) {

      if (!contents.length) {

        if (turn.role === "user") {

          contents.push({
            role: "user",
            parts: [
              { text: turn.text }
            ]
          });

        }

      } else {

        const prev = contents[contents.length - 1];

        if (prev.role === turn.role) {

          prev.parts[0].text += "\n" + turn.text;

        } else {

          contents.push({
            role: turn.role,
            parts: [
              { text: turn.text }
            ]
          });

        }

      }

    }


    if (!contents.length) {
      return res.status(400).json({
        error: "Empty user message."
      });
    }


    // ========================================
    // GEMINI PAYLOAD
    // ========================================

    const payload = JSON.stringify({

      systemInstruction: {
        parts: [
          { text: HANX_CONTEXT }
        ]
      },

      contents,

      generationConfig: {
        maxOutputTokens: 500
      }

    });


    // ========================================
    // MODEL FALLBACK SYSTEM
    // ========================================

    let lastStatus = 503;

    let lastDetail =
      "All Gemini models are currently unavailable.";

    for (const modelName of CANDIDATE_MODELS) {

      let modelSucceeded = false;

      for (
        let attempt = 0;
        attempt <= MAX_RETRIES;
        attempt++
      ) {

        try {

          const endpoint =
            "https://generativelanguage.googleapis.com/v1beta/models/" +
            encodeURIComponent(modelName) +
            ":generateContent?key=" +
            encodeURIComponent(apiKey);


          // REQUEST TIMEOUT

          const controller = new AbortController();

          const timeout = setTimeout(
            () => controller.abort(),
            REQUEST_TIMEOUT
          );


          let geminiRes;

          try {

            geminiRes = await fetch(endpoint, {

              method: "POST",

              headers: {
                "Content-Type": "application/json"
              },

              body: payload,

              signal: controller.signal

            });

          } finally {

            clearTimeout(timeout);

          }


          // READ RESPONSE

          const rawText = await geminiRes.text();

          let data = {};

          try {

            data = JSON.parse(rawText);

          } catch (_) {

            data = {
              raw: rawText
            };

          }


          // SUCCESS

          if (geminiRes.ok) {

            const parts =
              data?.candidates?.[0]?.content?.parts || [];

            const reply = parts

              .map((p) =>
                p && typeof p.text === "string"
                  ? p.text
                  : ""
              )

              .join("")

              .trim();


            if (reply) {

              modelSucceeded = true;

              return res.status(200).json({

                reply,

                model: modelName,

                fallback:
                  CANDIDATE_MODELS.indexOf(modelName) > 0,

                status: "success"

              });

            }


            lastStatus = 502;

            lastDetail =
              "Gemini returned an empty response.";

            break;

          }


          // ========================================
          // ERROR HANDLING
          // ========================================

          lastStatus = geminiRes.status;

          lastDetail =
            data?.error?.message ||
            data?.error?.status ||
            rawText ||
            `HTTP ${geminiRes.status}`;


          // MODEL NOT FOUND / RETIRED
          // SKIP TO NEXT MODEL

          if (lastStatus === 404) {
            break;
          }


          // RATE LIMIT / SERVER BUSY
          // RETRY CURRENT MODEL

          if (isTemporaryError(lastStatus)) {

            if (attempt < MAX_RETRIES) {

              const retryAfter = Number(
                geminiRes.headers.get("retry-after")
              );

              const delay =
                Number.isFinite(retryAfter) &&
                retryAfter > 0

                  ? Math.min(
                      retryAfter * 1000,
                      10000
                    )

                  : Math.min(
                      1500 * Math.pow(2, attempt),
                      6000
                    );

              await sleep(delay);

              continue;

            }

            // RETRIES EXHAUSTED:
            // TRY NEXT MODEL

            break;

          }


          // PERMANENT ERROR
          // DO NOT WASTE RETRIES

          return res.status(lastStatus).json({

            error:
              `Gemini ${lastStatus}: ${lastDetail}`,

            status: "failed"

          });


        } catch (err) {

          lastStatus = 502;

          lastDetail =
            err?.name === "AbortError"
              ? "Gemini request timed out."
              : err?.message || "Network error.";


          // RETRY NETWORK/TIMEOUT ERRORS

          if (attempt < MAX_RETRIES) {

            await sleep(
              1500 * Math.pow(2, attempt)
            );

            continue;

          }

          // TRY NEXT MODEL

          break;

        }

      }


      if (modelSucceeded) {
        break;
      }

      // AUTOMATICALLY CONTINUE
      // TO THE NEXT MODEL

    }


    // ========================================
    // ALL MODELS FAILED
    // ========================================

    return res.status(
      isTemporaryError(lastStatus) ||
      lastStatus === 404
        ? 503
        : lastStatus
    ).json({

      error:
        `All Gemini models failed. Last error: ${lastDetail}`,

      status: "all_models_failed",

      attemptedModels: CANDIDATE_MODELS

    });


  } catch (err) {

    return res.status(500).json({

      error:
        err?.message ||
        "Unexpected server error.",

      status: "internal_error"

    });

  }

};
