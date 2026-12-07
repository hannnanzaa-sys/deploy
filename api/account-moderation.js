// api/account-moderation.js
export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-admin-secret");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed. Use POST." });
  }

  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
  const ADMIN_SECRET = process.env.MODERATION_ADMIN_SECRET;

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(500).json({ ok: false, error: "SUPABASE_URL atau key belum diatur." });
  }

  if (ADMIN_SECRET) {
    const providedSecret = req.headers["x-admin-secret"] || req.body?.adminSecret;
    if (!providedSecret || providedSecret !== ADMIN_SECRET) {
      return res.status(401).json({ ok: false, error: "Token admin tidak valid." });
    }
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const action = String(body.action || "").toLowerCase().trim();
    const targetId = body.id || body.account_id || body.user_id;
    const targetUsername = body.username;
    const targetKey = body.key;
    const reason = body.reason || "Moderasi akun oleh admin";

    if (!["ban", "unban", "delete"].includes(action)) {
      return res.status(400).json({ ok: false, error: "Aksi harus 'ban', 'unban', atau 'delete'." });
    }

    if (!targetId && !targetUsername && !targetKey) {
      return res.status(400).json({ ok: false, error: "Wajib sertakan id, username, atau key." });
    }

    const filters = [];
    if (targetId !== undefined && targetId !== null && String(targetId).trim() !== "") {
      filters.push(`id=eq.${encodeURIComponent(String(targetId).trim())}`);
    } else if (targetUsername) {
      filters.push(`username=eq.${encodeURIComponent(String(targetUsername).trim())}`);
    } else if (targetKey) {
      filters.push(`key=eq.${encodeURIComponent(String(targetKey).trim())}`);
    }

    const filterQuery = filters.join("&");
    const baseHeaders = {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    };

    // 1. BAN
    if (action === "ban") {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/hanx_accounts?${filterQuery}`, {
        method: "PATCH",
        headers: baseHeaders,
        body: JSON.stringify({
          is_banned: true,
          status: "banned",
          ban_reason: reason,
          banned_at: new Date().toISOString()
        })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) return res.status(response.status).json({ ok: false, error: data?.message || "Gagal ban." });
      return res.status(200).json({ ok: true, action: "ban", force_logout: true, affected: data });
    }

    // 2. UNBAN
    if (action === "unban") {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/hanx_accounts?${filterQuery}`, {
        method: "PATCH",
        headers: baseHeaders,
        body: JSON.stringify({
          is_banned: false,
          status: "active",
          ban_reason: null,
          banned_at: null
        })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) return res.status(response.status).json({ ok: false, error: data?.message || "Gagal unban." });
      return res.status(200).json({ ok: true, action: "unban", affected: data });
    }

    // 3. DELETE (HAPUS AKUN)
    if (action === "delete") {
      const delRes = await fetch(`${SUPABASE_URL}/rest/v1/hanx_accounts?${filterQuery}`, {
        method: "DELETE",
        headers: baseHeaders
      });
      const delJson = await delRes.json().catch(() => null);
      if (!delRes.ok) {
        return res.status(delRes.status).json({
          ok: false,
          error: delJson?.message || "Gagal menghapus akun dari database."
        });
      }
      return res.status(200).json({ ok: true, action: "delete", force_logout: true, affected: delJson });
    }
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || "Internal server error." });
  }
}
