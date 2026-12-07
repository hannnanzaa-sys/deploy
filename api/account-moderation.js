// api/account-moderation.js
export default async function handler(req, res) {
  // CORS headers
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-admin-secret");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      ok: false,
      error: "Method not allowed. Use POST."
    });
  }

  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
  const ADMIN_SECRET = process.env.MODERATION_ADMIN_SECRET;

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(500).json({
      ok: false,
      error: "Konfigurasi SUPABASE_URL atau key belum diatur di Environment Variables."
    });
  }

  // Validasi opsional admin secret jika MODERATION_ADMIN_SECRET di-set
  if (ADMIN_SECRET) {
    const providedSecret = req.headers["x-admin-secret"] || req.body?.adminSecret;
    if (!providedSecret || providedSecret !== ADMIN_SECRET) {
      return res.status(401).json({
        ok: false,
        error: "Akses ditolak: token admin tidak valid."
      });
    }
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const action = String(body.action || "").toLowerCase().trim();
    const targetId = body.id || body.account_id || body.user_id;
    const targetUsername = body.username;
    const targetKey = body.key;
    const reason = body.reason || "Moderasi akun oleh admin";

    if (!["ban", "delete"].includes(action)) {
      return res.status(400).json({
        ok: false,
        error: "Aksi tidak valid. Gunakan 'ban' atau 'delete'."
      });
    }

    if (!targetId && !targetUsername && !targetKey) {
      return res.status(400).json({
        ok: false,
        error: "Wajib menyertakan salah satu identifier: id, username, atau key."
      });
    }

    // Bangun filter query PostgREST Supabase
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

    // 1. AKSI BAN AKUN
    if (action === "ban") {
      const endpoint = `${SUPABASE_URL}/rest/v1/hanx_accounts?${filterQuery}`;
      const response = await fetch(endpoint, {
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
      if (!response.ok) {
        return res.status(response.status).json({
          ok: false,
          action: "ban",
          error: data?.message || "Gagal melakukan ban akun di database.",
          details: data
        });
      }

      if (!Array.isArray(data) || data.length === 0) {
        return res.status(404).json({
          ok: false,
          action: "ban",
          error: "Akun target tidak ditemukan."
        });
      }

      return res.status(200).json({
        ok: true,
        action: "ban",
        force_logout: true,
        clear_local_session: true,
        message: "Akun berhasil di-ban secara permanen.",
        affected: data
      });
    }

    // 2. AKSI HAPUS AKUN (DELETE)
    if (action === "delete") {
      // Coba panggil RPC hanx_delete_account jika tersedia
      let deletedData = null;
      let rpcWorked = false;

      if (targetId) {
        const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/hanx_delete_account`, {
          method: "POST",
          headers: baseHeaders,
          body: JSON.stringify({ target_id: targetId })
        });

        if (rpcRes.ok) {
          rpcWorked = true;
          deletedData = await rpcRes.json().catch(() => ({ deleted: true }));
        }
      }

      // Fallback langsung DELETE ke tabel hanx_accounts jika RPC belum ada / tidak dipakai
      if (!rpcWorked) {
        const delEndpoint = `${SUPABASE_URL}/rest/v1/hanx_accounts?${filterQuery}`;
        const delRes = await fetch(delEndpoint, {
          method: "DELETE",
          headers: baseHeaders
        });

        const delJson = await delRes.json().catch(() => null);
        if (!delRes.ok) {
          return res.status(delRes.status).json({
            ok: false,
            action: "delete",
            error: delJson?.message || "Gagal menghapus akun dari database. Periksa RLS policy DELETE di Supabase.",
            details: delJson
          });
        }

        if (!Array.isArray(delJson) || delJson.length === 0) {
          return res.status(404).json({
            ok: false,
            action: "delete",
            error: "Akun target tidak ditemukan untuk dihapus."
          });
        }

        deletedData = delJson;
      }

      return res.status(200).json({
        ok: true,
        action: "delete",
        force_logout: true,
        clear_local_session: true,
        message: "Akun berhasil dihapus permanen.",
        affected: deletedData
      });
    }
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err?.message || "Terjadi kesalahan internal pada server."
    });
  }
}
