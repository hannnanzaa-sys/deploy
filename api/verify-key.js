const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ACCOUNT_LINK_SECRET = process.env.HANX_LINK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

function getSupabaseAdmin() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return null;
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

function issueLinkToken(userId) {
  const nonce = crypto.randomBytes(12).toString("hex");
  const baseSecret = ACCOUNT_LINK_SECRET || "hanxhub-fallback-secret";
  const sig = crypto
    .createHmac("sha256", baseSecret)
    .update(`${String(userId)}:${nonce}`)
    .digest("hex");
  return `${nonce}.${sig}`;
}

function parseUnixSec(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 1e12 ? Math.floor(value / 1000) : Math.floor(value);
  }
  if (typeof value === "string" && value.trim() !== "") {
    const num = Number(value);
    if (Number.isFinite(num)) return num > 1e12 ? Math.floor(num / 1000) : Math.floor(num);
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return Math.floor(parsed / 1000);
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
        message: "JSON tidak valid."
      });
    }
  }

  const keyCode = String((body && body.key) || "").trim().toUpperCase();
  const userIdStr = String((body && body.userId) || "").trim();
  const usernameStr = String((body && body.username) || "").trim();
  const requestedDays = Math.max(1, Math.min(365, Number(body && body.requestedDays) || 1));

  if (!keyCode) {
    return res.status(400).json({
      success: false,
      valid: false,
      role: "FREE",
      isVip: false,
      message: "Key wajib diisi."
    });
  }

  if (!/^\d+$/.test(userIdStr)) {
    return res.status(400).json({
      success: false,
      valid: false,
      role: "FREE",
      isVip: false,
      message: "Roblox User ID tidak valid."
    });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return res.status(500).json({
      success: false,
      valid: false,
      role: "FREE",
      isVip: false,
      message: "Konfigurasi Supabase belum tersedia di server."
    });
  }

  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const { data: lic, error } = await supabase
      .from("licenses")
      .select("*")
      .eq("key_code", keyCode)
      .maybeSingle();

    if (error || !lic) {
      return res.status(404).json({
        success: false,
        valid: false,
        role: "FREE",
        isVip: false,
        message: "Key tidak ditemukan atau tidak valid."
      });
    }

    const status = String(lic.status || "unused").toLowerCase();
    if (status === "revoked" || status === "banned") {
      return res.status(403).json({
        success: false,
        valid: false,
        role: "FREE",
        isVip: false,
        message: "Key telah dicabut."
      });
    }

    // Cegah akun berbeda memakai lisensi yang sudah terikat ke User ID lain
    const boundUserId = lic.roblox_user_id ? String(lic.roblox_user_id).trim() : "";
    if (boundUserId && boundUserId !== userIdStr) {
      return res.status(403).json({
        success: false,
        valid: false,
        role: "FREE",
        isVip: false,
        message: "Lisensi ini sudah terikat ke akun Roblox lain."
      });
    }

    // Cek expiration jika key sudah pernah diaktifkan
    const existingExp = parseUnixSec(lic.expires_at);
    if (existingExp !== null && nowSec >= existingExp) {
      await supabase
        .from("licenses")
        .update({ status: "expired" })
        .eq("id", lic.id);
      return res.status(400).json({
        success: false,
        valid: false,
        role: "FREE",
        isVip: false,
        message: "Key sudah expired."
      });
    }

    // Jika single-use dan sudah dipakai oleh user lain atau tidak aktif lagi
    if (lic.single_use !== false && status === "used" && boundUserId && boundUserId !== userIdStr) {
      return res.status(409).json({
        success: false,
        valid: false,
        role: "FREE",
        isVip: false,
        message: "Key single-use sudah digunakan."
      });
    }

    const durationSeconds =
      Number(lic.duration_seconds) ||
      (Number(lic.days) > 0 ? Number(lic.days) * 86400 : requestedDays * 86400);
    const activatedAt = parseUnixSec(lic.activated_at) || nowSec;
    const expiresAt = existingExp && existingExp > nowSec ? existingExp : nowSec + durationSeconds;
    const linkToken =
      typeof lic.link_token === "string" && lic.link_token.length > 10
        ? lic.link_token
        : issueLinkToken(userIdStr);

    const nextStatus = lic.single_use !== false ? "used" : "active";
    const { error: updErr } = await supabase
      .from("licenses")
      .update({
        status: nextStatus,
        roblox_user_id: userIdStr,
        roblox_username: usernameStr || lic.roblox_username || null,
        activated_at: activatedAt,
        expires_at: expiresAt,
        duration_seconds: durationSeconds,
        link_token: linkToken,
        linked_at: new Date().toISOString()
      })
      .eq("id", lic.id);

    if (updErr) {
      return res.status(500).json({
        success: false,
        valid: false,
        role: "FREE",
        isVip: false,
        message: "Gagal memperbarui status lisensi."
      });
    }

    return res.status(200).json({
      success: true,
      valid: true,
      role: "VIP",
      isVip: true,
      key: keyCode,
      days: Number((durationSeconds / 86400).toFixed(4)),
      durationSeconds,
      activatedAt,
      expiresAt,
      linkToken,
      message: "Key terverifikasi dan terhubung ke akun."
    });
  } catch (_) {
    return res.status(500).json({
      success: false,
      valid: false,
      role: "FREE",
      isVip: false,
      message: "Kesalahan server saat verifikasi key."
    });
  }
};
