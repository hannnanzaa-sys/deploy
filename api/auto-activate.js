const { createClient } = require("@supabase/supabase-js");

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE;

function getSupabaseAdmin() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return null;
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method === "OPTIONS") return res.status(200).end();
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
        message: "Format JSON tidak valid."
      });
    }
  }

  const rawUserId = body && (body.userId !== undefined ? body.userId : body.robloxUserId);
  const userIdStr = String(rawUserId || "").trim();
  const usernameStr = String((body && (body.username || body.robloxUsername)) || "").trim();

  if (!/^\d+$/.test(userIdStr)) {
    return res.status(400).json({
      success: false,
      valid: false,
      role: "FREE",
      isVip: false,
      message: "Roblox User ID wajib valid."
    });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return res.status(500).json({
      success: false,
      valid: false,
      role: "FREE",
      isVip: false,
      message: "Konfigurasi Supabase belum lengkap di server."
    });
  }

  try {
    const now = new Date();

    // 1. Cari key yang sudah terkunci ke userId ini
    let { data: rows, error } = await supabase
      .from("hanx_vip_keys")
      .select("*")
      .eq("locked_to_userid", userIdStr)
      .in("status", ["active", "unused"])
      .order("expires_at", { ascending: false })
      .limit(5);

    // 2. Jika belum terkunci userId, cari berdasarkan username Roblox yang didaftarkan saat beli
    if ((!rows || rows.length === 0) && usernameStr) {
      const byName = await supabase
        .from("hanx_vip_keys")
        .select("*")
        .ilike("used_by_username", usernameStr)
        .in("status", ["active", "unused"])
        .order("created_at", { ascending: false })
        .limit(5);

      if (!byName.error && Array.isArray(byName.data)) {
        rows = byName.data;
        error = null;
      }
    }

    if (error) {
      return res.status(500).json({
        success: false,
        valid: false,
        role: "FREE",
        isVip: false,
        message: "Gagal memeriksa key VIP di database."
      });
    }

    const list = Array.isArray(rows) ? rows : [];
    for (const lic of list) {
      // Tolak jika sudah terkunci ke userId orang lain
      if (lic.locked_to_userid && String(lic.locked_to_userid) !== userIdStr) {
        continue;
      }

      // Cek expired
      if (lic.expires_at && new Date(lic.expires_at) <= now) {
        await supabase
          .from("hanx_vip_keys")
          .update({ status: "expired" })
          .eq("id", lic.id);
        continue;
      }

      const durationDays = Number(lic.duration_days) > 0 ? Number(lic.duration_days) : 1;
      const expiresAt = lic.expires_at
        ? lic.expires_at
        : new Date(now.getTime() + durationDays * 86400000).toISOString();

      // Kunci otomatis ke userId & aktifkan jika baru pertama kali masuk Roblox
      const { data: lockedRow, error: lockErr } = await supabase
        .from("hanx_vip_keys")
        .update({
          status: "active",
          locked_to_userid: userIdStr,
          used_by_userid: userIdStr,
          used_by_username: usernameStr || lic.used_by_username || null,
          used_at: lic.used_at || now.toISOString(),
          expires_at: expiresAt
        })
        .eq("id", lic.id)
        .select()
        .single();

      if (lockErr || !lockedRow) continue;

      const remainingSec = Math.max(
        1,
        Math.floor((new Date(lockedRow.expires_at) - now) / 1000)
      );

      return res.status(200).json({
        success: true,
        valid: true,
        role: "VIP",
        isVip: true,
        linked: true,
        key: String(lockedRow.key_code || ""),
        days: durationDays,
        durationSeconds: remainingSec,
        expiresAt: lockedRow.expires_at,
        message: `VIP aktif otomatis untuk ${usernameStr || userIdStr}.`
      });
    }

    return res.status(200).json({
      success: true,
      valid: false,
      role: "FREE",
      isVip: false,
      linked: false,
      message: "Tidak ada key VIP aktif untuk akun Roblox ini."
    });
  } catch (err) {
    console.error("[auto-activate] error:", err);
    return res.status(500).json({
      success: false,
      valid: false,
      role: "FREE",
      isVip: false,
      message: "Terjadi kesalahan internal saat auto-activate."
    });
  }
};
