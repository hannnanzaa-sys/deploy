// /api/auto-activate.js
// Vercel Serverless Function
// User beli key di web → web simpan roblox_user_id ke vip_keys
// Script Roblox poll endpoint ini pakai userId → auto aktif VIP

import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE
);

export default async function handler(req, res) {
  // CORS headers
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Hanx-Hub, X-Hanx-UserId");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = {}; }
  }

  const userId = body?.userId || req.headers["x-hanx-userid"];

  if (!userId) {
    return res.status(400).json({
      success: false,
      activated: false,
      message: "userId tidak ditemukan.",
    });
  }

  try {
    const now = Math.floor(Date.now() / 1000);

    // Cari key aktif yang di-assign ke userId ini
    // Key harus: status=active, roblox_user_id=userId, belum expired
    const { data: rows, error } = await supabase
      .from("vip_keys")
      .select("*")
      .eq("roblox_user_id", String(userId))
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(1);

    if (error) {
      console.error("[auto-activate] Supabase error:", error.message);
      return res.status(500).json({
        success: false,
        activated: false,
        message: "Database error.",
      });
    }

    if (!rows || rows.length === 0) {
      return res.status(200).json({
        success: true,
        activated: false,
        message: "Tidak ada key aktif untuk userId ini.",
      });
    }

    const keyRow = rows[0];

    // Cek apakah sudah expired
    if (keyRow.expires_at) {
      const expTs = typeof keyRow.expires_at === "number"
        ? keyRow.expires_at
        : Math.floor(new Date(keyRow.expires_at).getTime() / 1000);

      if (now >= expTs) {
        // Update status jadi expired
        await supabase
          .from("vip_keys")
          .update({ status: "expired" })
          .eq("key_code", keyRow.key_code);

        return res.status(200).json({
          success: true,
          activated: false,
          message: "Key sudah expired.",
        });
      }

      // Key masih aktif — return info VIP
      const durationSeconds = expTs - now;
      return res.status(200).json({
        success: true,
        activated: true,
        key: keyRow.key_code,
        durationSeconds: durationSeconds,
        days: Math.ceil(durationSeconds / 86400),
        expiresAt: expTs,
        message: "VIP aktif otomatis!",
      });
    }

    // Key tidak punya expires_at — berarti baru dibeli, belum di-activate
    // Hitung expires_at sekarang berdasarkan duration_seconds
    const durationSeconds = keyRow.duration_seconds || (keyRow.days || 1) * 86400;
    const expiresAt = now + durationSeconds;

    // Update row: set expires_at, used_at, used_by_user_id
    const { error: updateErr } = await supabase
      .from("vip_keys")
      .update({
        expires_at: expiresAt,
        used_at: new Date().toISOString(),
        used_by_user_id: String(userId),
        // kalau single_use, langsung mark used
        ...(keyRow.single_use ? { status: "used" } : {}),
      })
      .eq("key_code", keyRow.key_code);

    if (updateErr) {
      console.error("[auto-activate] Update error:", updateErr.message);
    }

    return res.status(200).json({
      success: true,
      activated: true,
      key: keyRow.key_code,
      durationSeconds: durationSeconds,
      days: Math.ceil(durationSeconds / 86400),
      expiresAt: expiresAt,
      message: "VIP aktif otomatis!",
    });

  } catch (err) {
    console.error("[auto-activate] Unexpected error:", err);
    return res.status(500).json({
      success: false,
      activated: false,
      message: "Server error.",
    });
  }
}
