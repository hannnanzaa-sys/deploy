const crypto = require("crypto");

function getDurationSeconds(daysValue, secondsValue) {
  const sec = Number(secondsValue);
  if (Number.isFinite(sec) && sec > 0) {
    return Math.floor(sec);
  }
  const days = Number(daysValue);
  if (Number.isFinite(days) && days > 0) {
    return Math.floor(days * 86400);
  }
  return 86400; // Default 1 hari (86400 detik)
}

function getConfiguredKeysMap() {
  // Format opsional di Environment Variable Vercel:
  // HANX_VALID_KEYS='{"HANX-1D-9BB08460":{"days":1,"singleUse":true}}'
  // atau daftar key dipisah koma: HANX_VALID_KEYS="KEY1:1,KEY2:7"
  const raw = process.env.HANX_VALID_KEYS || "";
  const map = new Map();

  if (!raw.trim()) {
    return map;
  }

  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const [k, v] of Object.entries(parsed)) {
        const norm = String(k || "").trim().toUpperCase();
        if (!norm) continue;
        if (typeof v === "number") {
          map.set(norm, { days: v, singleUse: true });
        } else if (v && typeof v === "object") {
          map.set(norm, {
            days: v.days,
            durationSeconds: v.durationSeconds || v.duration_seconds,
            singleUse: v.singleUse !== false,
          });
        } else {
          map.set(norm, { days: 1, singleUse: true });
        }
      }
      return map;
    }
  } catch (_) {
    // Fallback ke format string koma: KEYA:1,KEYB:7
  }

  for (const item of raw.split(",")) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const [rawKey, rawDays] = trimmed.split(":");
    const norm = String(rawKey || "").trim().toUpperCase();
    if (!norm) continue;
    const parsedDays = Number(rawDays);
    map.set(norm, {
      days: Number.isFinite(parsedDays) && parsedDays > 0 ? parsedDays : 1,
      singleUse: true,
    });
  }

  return map;
}

function signToken(payloadObj, secret) {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sig}`;
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Hanx-Hub, X-Hanx-UserId");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      valid: false,
      success: false,
      message: "Method not allowed. Gunakan POST.",
    });
  }

  try {
    let body = req.body;
    if (typeof body === "string") {
      body = body.trim() ? JSON.parse(body) : {};
    }
    if (!body || typeof body !== "object") {
      body = {};
    }

    const rawKey = String(body.key || "").trim().toUpperCase();
    const userId = body.userId ?? null;
    const username = String(body.username || "");
    const placeId = body.placeId ?? null;

    if (!rawKey) {
      return res.status(400).json({
        valid: false,
        success: false,
        message: "Key tidak boleh kosong.",
      });
    }

    const keysMap = getConfiguredKeysMap();
    const matched = keysMap.get(rawKey);

    if (!matched) {
      return res.status(404).json({
        valid: false,
        success: false,
        message: "Key tidak ditemukan atau sudah tidak berlaku.",
      });
    }

    const durationSeconds = getDurationSeconds(
      matched.days ?? body.requestedDays,
      matched.durationSeconds
    );
    const expiresAt = Math.floor(Date.now() / 1000) + durationSeconds;
    const secret = process.env.HANX_KEY_SECRET || "hanx-hub-default-secret";
    const token = signToken(
      {
        key: rawKey,
        userId,
        username,
        placeId,
        expiresAt,
      },
      secret
    );

    return res.status(200).json({
      valid: true,
      success: true,
      key: rawKey,
      durationSeconds,
      days: Number((durationSeconds / 86400).toFixed(4)),
      expiresAt,
      token,
      message: "Key valid! Akses VIP aktif.",
    });
  } catch (err) {
    return res.status(500).json({
      valid: false,
      success: false,
      message: "Terjadi kesalahan pada server verifikasi key.",
      error: err && err.message ? err.message : "Unknown error",
    });
  }
};
