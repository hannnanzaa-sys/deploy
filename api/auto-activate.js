const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ACCOUNT_LINK_SECRET = process.env.HANX_LINK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

function getSupabaseAdmin() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

function verifyLinkSignature(userId, linkToken) {
  if (!linkToken || typeof linkToken !== "string" || !ACCOUNT_LINK_SECRET) {
    return false;
  }
  const parts = linkToken.split(".");
  if (parts.length !== 2) return false;
  const [nonce, sig] = parts;
  if (!nonce || !sig) return false;
  const expected = crypto
    .createHmac("sha256", ACCOUNT_LINK_SECRET)
    .update(`${String(userId)}:${nonce}`)
    .digest("hex");
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

function parseUnixSec(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 1e12 ? Math.floor(value / 1000) : Math.floor(value);
  }
  if (typeof value === "string" && value.trim() !== "") {
    const num = Number(value);
    if (Number.isFinite(num)) {
      return num > 1e12 ? Math.floor(num / 1000) : Math.floor(num);
    }
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) {
      return Math.floor(parsed / 1000);
    }
  }
  return null;
}

module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      valid: false,
      role: "FREE",
      isVip: false,
      error: "METHOD_NOT_ALLOWED",
      message: "Gunakan metode POST."
    });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch (_) {
      return res.status(400).json({
        success: false,
        valid: false,
        role: "FREE",
        isVip: false,
        error: "INVALID_JSON",
        message: "Format JSON tidak valid."
      });
    }
  }

  const rawUserId = body && (body.userId !== undefined ? body.userId : body.robloxUserId);
  const userIdStr = String(rawUserId || "").trim();
  const linkToken = body && typeof body.linkToken === "string" ? body.linkToken.trim() : "";

  if (!/^\d+$/.test(userIdStr)) {
    return res.status(400).json({
      success: false,
      valid: false,
      role: "FREE",
      isVip: false,
      error: "INVALID_USER_ID",
      message: "Roblox User ID wajib berupa angka yang valid."
    });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return res.status(500).json({
      success: false,
      valid: false,
      role: "FREE",
      isVip: false,
      error: "SERVER_MISCONFIGURED",
      message: "Konfigurasi database Supabase belum lengkap di server."
    });
  }

  try {
    const nowSec = Math.floor(Date.now() / 1000);

    // Cari lisensi yang terikat ke roblox_user_id ini
    const { data: rows, error } = await supabase
      .from("licenses")
      .select("*")
      .eq("roblox_user_id", userIdStr)
      .order("expires_at", { ascending: false })
      .limit(5);

    if (error) {
      return res.status(500).json({
        success: false,
        valid: false,
        role: "FREE",
        isVip: false,
        error: "DB_QUERY_FAILED",
        message: "Gagal memeriksa lisensi di database."
      });
    }

    const list = Array.isArray(rows) ? rows : [];
    for (const lic of list) {
      const status = String(lic.status || "active").toLowerCase();
      if (status === "revoked" || status === "banned" || status === "disabled") {
        continue;
      }

      // Pastikan lisensi memang terikat ke userId yang sama
      if (String(lic.roblox_user_id || "") !== userIdStr) {
        continue;
      }

      // Jika kolom link_token / account_linked ada di record, verifikasi kecocokannya
      const dbToken = typeof lic.link_token === "string" ? lic.link_token.trim() : "";
      const hasValidSig = verifyLinkSignature(userIdStr, linkToken);
      if (dbToken && linkToken && dbToken !== linkToken && !hasValidSig) {
        continue;
      }
      if (lic.require_link_token === true && !hasValidSig && (!dbToken || dbToken !== linkToken)) {
        continue;
      }

      const expSec = parseUnixSec(lic.expires_at ?? lic.expiresAt);
      const actSec = parseUnixSec(lic.activated_at ?? lic.activatedAt) || nowSec;
      const durSec =
        Number(lic.duration_seconds ?? lic.durationSeconds) ||
        (expSec && expSec > actSec ? expSec - actSec : 0);

      if (expSec !== null && nowSec >= expSec) {
        await supabase
          .from("licenses")
          .update({ status: "expired" })
          .eq("id", lic.id)
          .eq("roblox_user_id", userIdStr);
        continue;
      }

      const remainingSec = expSec !== null ? Math.max(1, expSec - nowSec) : Math.max(1, durSec || 86400);
      const finalDuration = durSec > 0 ? durSec : remainingSec;
      const daysVal = Number((finalDuration / 86400).toFixed(4));

      return res.status(200).json({
        success: true,
        valid: true,
        role: "VIP",
        isVip: true,
        linked: true,
        key: String(lic.key_code || lic.key || ""),
        days: daysVal,
        durationSeconds: finalDuration,
        activatedAt: actSec,
        expiresAt: expSec || (nowSec + remainingSec),
        linkToken: dbToken || linkToken || undefined,
        message: "Lisensi VIP aktif untuk Roblox User ID."
      });
    }

    return res.status(200).json({
      success: true,
      valid: false,
      role: "FREE",
      isVip: false,
      linked: false,
      message: "Tidak ada lisensi VIP aktif."
    });
  } catch (_) {
    return res.status(500).json({
      success: false,
      valid: false,
      role: "FREE",
      isVip: false,
      error: "INTERNAL_ERROR",
      message: "Terjadi kesalahan internal saat auto-activate."
    });
  }
};
