// api/verify-key.js

import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE || process.env.SUPABASE_SERVICE_ROLE_KEY
);

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ valid: false, message: 'Method not allowed' });
  }

  try {
    const { key, userId, username } = req.body || {};

    if (!key || typeof key !== 'string') {
      return res.status(400).json({ valid: false, message: 'Key tidak boleh kosong.' });
    }

    const userIdStr = userId ? String(userId).trim() : '';
    const usernameStr = username ? String(username).trim() : '';

    if (!userIdStr) {
      return res.status(400).json({
        valid: false,
        message: 'UserId Roblox wajib dikirim.'
      });
    }

    const keyCode = key.trim().toUpperCase();

    const { data, error } = await supabase
      .from('hanx_vip_keys')
      .select('*')
      .eq('key_code', keyCode)
      .single();

    if (error || !data) {
      return res.status(200).json({ valid: false, message: 'Key tidak ditemukan.' });
    }

    if (data.expires_at && new Date(data.expires_at) <= new Date()) {
      await supabase.from('hanx_vip_keys').update({ status: 'expired' }).eq('id', data.id);
      return res.status(200).json({ valid: false, message: 'Key sudah expired.' });
    }

    if (data.status !== 'active' && data.status !== 'unused') {
      return res.status(200).json({ valid: false, message: 'Key sudah tidak aktif.' });
    }

    // 1. Jika key didaftarkan khusus untuk username tertentu saat beli, cek kecocokannya
    if (
      data.used_by_username &&
      usernameStr &&
      data.used_by_username.toLowerCase() !== usernameStr.toLowerCase() &&
      (!data.locked_to_userid || String(data.locked_to_userid) !== userIdStr)
    ) {
      return res.status(200).json({
        valid: false,
        message: `Key ini khusus untuk username Roblox: ${data.used_by_username}.`
      });
    }

    // 2. Kunci 1 key = 1 akun Roblox (UserId)
    if (data.locked_to_userid && String(data.locked_to_userid) !== userIdStr) {
      return res.status(200).json({
        valid: false,
        message: 'Key ini sudah dipakai dan terkunci ke akun Roblox lain.'
      });
    }

    const durationDays = Number(data.duration_days) > 0 ? Number(data.duration_days) : 1;
    const expiresAt = data.expires_at
      ? data.expires_at
      : new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();

    let updateQuery = supabase
      .from('hanx_vip_keys')
      .update({
        status: 'active',
        used_by_username: usernameStr || data.used_by_username || null,
        used_by_userid: userIdStr,
        locked_to_userid: userIdStr,
        used_at: data.used_at || new Date().toISOString(),
        expires_at: expiresAt,
        use_count: (data.use_count || 0) + 1
      })
      .eq('id', data.id);

    if (data.locked_to_userid) {
      updateQuery = updateQuery.eq('locked_to_userid', String(data.locked_to_userid));
    } else {
      updateQuery = updateQuery.is('locked_to_userid', null);
    }

    const { data: updated, error: updateError } = await updateQuery.select().single();
    if (updateError || !updated) {
      return res.status(200).json({
        valid: false,
        message: 'Key sudah dipakai akun lain.'
      });
    }

    const durationSeconds = Math.max(
      0,
      Math.floor((new Date(updated.expires_at) - new Date()) / 1000)
    );

    return res.status(200).json({
      valid: true,
      durationSeconds,
      expiresAt: updated.expires_at,
      durationDays,
      message: `VIP aktif selama ${durationDays} hari.`
    });
  } catch (err) {
    console.error('[verify-key] error:', err);
    return res.status(500).json({ valid: false, message: 'Server error.' });
  }
}
