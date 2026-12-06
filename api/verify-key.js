const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");

const supabase = createClient(
  process.env.SUPABASE_URL,          // https://hmfmhraaoowaclkjgoyo.supabase.co
  process.env.SUPABASE_SERVICE_ROLE  // service role key (jangan pakai anon key)
);

function getDurationSeconds(daysValue, secondsValue) {
  const sec = Number(secondsValue);
  if (Number.isFinite(sec) && sec > 0) return Math.floor(sec);
  const days = Number(daysValue);
  if (Number.isFinite(days) && days > 0) return Math.floor(days * 86400);
  return 86400;
}

function signToken(payloadObj, secret) {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payloadB64).digest("base64url");
  return `${payloadB64}.${sig}`;
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Hanx-Hub, X-Hanx-UserId");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") {
    return res.status(405).json({
      valid: false,
      success: false,
      message: "Method not allowed. Gunakan POST.",
    });
  }

  try {
    let body = req.body;
    if (typeof body === "string") body = body.trim() ? JSON.parse(body) : {};
    if (!body || typeof body !== "object") body = {};

    const rawKey = String(body.key || "").trim().toUpperCase();
    const userId = body.userId != null ? String(body.userId) : null;
    const username = String(body.username || "");
    const placeId = body.placeId ?? null;

    if (!rawKey) {
      return res.status(400).json({
        valid: false,
        success: false,
        message: "Key tidak boleh kosong.",
      });
    }

    // Ambil key dari database
    const { data: row, error } = await supabase
      .from("vip_keys")
      .select("*")
      .eq("key_code", rawKey)
      .maybeSingle();

    if (error) {
      return res.status(500).json({
        valid: false,
        success: false,
        message: "Gagal cek key di database.",
      });
    }

    if (!row) {
      return res.status(404).json({
        valid: false,
        success: false,
        message: "Key tidak ditemukan atau sudah tidak berlaku.",
      });
    }

    if (row.status !== "active") {
      return res.status(404).json({
        valid: false,
        success: false,
        message: "Key sudah dipakai / expired / dicabut.",
      });
    }

    // Cek expires_at kalau sudah pernah di-set
    if (row.expires_at) {
      const exp = new Date(row.expires_at).getTime();
      if (Number.isFinite(exp) && Date.now() > exp) {
        await supabase.from("vip_keys").update({ status: "expired" }).eq("id", row.id);
        return res.status(404).json({
          valid: false,
          success: false,
          message: "Key sudah expired.",
        });
      }
    }

    const durationSeconds = getDurationSeconds(row.days, row.duration_seconds);
    const expiresAtUnix = Math.floor(Date.now() / 1000) + durationSeconds;
    const expiresAtIso = new Date(expiresAtUnix * 1000).toISOString();

    // Single-use: tandai dipakai saat pertama kali verify berhasil
    if (row.single_use) {
      await supabase
        .from("vip_keys")
        .update({
          status: "used",
          used_by_user_id: userId,
          used_at: new Date().toISOString(),
          expires_at: expiresAtIso,
        })
        .eq("id", row.id)
        .eq("status", "active");
    } else if (!row.expires_at) {
      await supabase
        .from("vip_keys")
        .update({ expires_at: expiresAtIso })
        .eq("id", row.id);
    }

    const secret = process.env.HANX_KEY_SECRET || "hanx-hub-default-secret";
    const token = signToken(
      { key: rawKey, userId, username, placeId, expiresAt: expiresAtUnix },
      secret
    );

    return res.status(200).json({
      valid: true,
      success: true,
      key: rawKey,
      durationSeconds,
      days: Number((durationSeconds / 86400).toFixed(4)),
      expiresAt: expiresAtUnix,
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
