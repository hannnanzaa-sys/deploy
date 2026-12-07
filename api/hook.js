// api/hook.js

import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE || process.env.SUPABASE_SERVICE_ROLE_KEY
);

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ valid: false, isVip: false, message: 'Method not allowed' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch (_) {
      return res.status(400).json({ valid: false, isVip: false, message: 'JSON tidak valid.' });
    }
  }

  const rawUserId = body && (body.userId !== undefined ? body.userId : body.robloxUserId);
  const userIdStr = String(rawUserId || '').trim();
  const usernameStr = String((body && (body.username || body.robloxUsername)) || '').trim();
  const keyCode = body && typeof body.key === 'string' ? body.key.trim().toUpperCase() : '';

  if (!/^\d+$/.test(userIdStr)) {
    return res.status(400).json({
      valid: false,
      isVip: false,
      message: 'Roblox UserId wajib valid.'
    });
  }

  try {
    const now = new Date();
    let row = null;

    if (keyCode) {
      const { data, error } = await supabase
        .from('hanx_vip_keys')
        .select('*')
        .eq('key_code', keyCode)
        .single();

      if (error || !data) {
        return res.status(200).json({ valid: false, isVip: false, message: 'Key tidak ditemukan.' });
      }

      if (
        data.used_by_username &&
        usernameStr &&
        data.used_by_username.toLowerCase() !== usernameStr.toLowerCase() &&
        (!data.locked_to_userid || String(data.locked_to_userid) !== userIdStr)
      ) {
        return res.status(200).json({
          valid: false,
          isVip: false,
          message: `Key khusus untuk username ${data.used_by_username}.`
        });
      }

      if (data.locked_to_userid && String(data.locked_to_userid) !== userIdStr) {
        return res.status(200).json({
          valid: false,
          isVip: false,
          message: 'Key sudah terkunci ke akun Roblox lain.'
        });
      }

      row = data;
    } else {
      let { data: rows } = await supabase
        .from('hanx_vip_keys')
        .select('*')
        .eq('locked_to_userid', userIdStr)
        .in('status', ['active', 'unused'])
        .order('expires_at', { ascending: false })
        .limit(1);

      if ((!rows || rows.length === 0) && usernameStr) {
        const byName = await supabase
          .from('hanx_vip_keys')
          .select('*')
          .ilike('used_by_username', usernameStr)
          .in('status', ['active', 'unused'])
          .order('created_at', { ascending: false })
          .limit(1);
        if (Array.isArray(byName.data)) rows = byName.data;
      }

      row = Array.isArray(rows) && rows[0] ? rows[0] : null;
      if (!row) {
        return res.status(200).json({
          valid: false,
          isVip: false,
          role: 'FREE',
          message: 'Belum ada key VIP untuk akun ini.'
        });
      }
    }

    if (row.expires_at && new Date(row.expires_at) <= now) {
      await supabase.from('hanx_vip_keys').update({ status: 'expired' }).eq('id', row.id);
      return res.status(200).json({ valid: false, isVip: false, message: 'Key sudah expired.' });
    }

    const durationDays = Number(row.duration_days) > 0 ? Number(row.duration_days) : 1;
    const expiresAt = row.expires_at
      ? row.expires_at
      : new Date(now.getTime() + durationDays * 86400000).toISOString();

    const { data: updated } = await supabase
      .from('hanx_vip_keys')
      .update({
        status: 'active',
        locked_to_userid: row.locked_to_userid || userIdStr,
        used_by_userid: userIdStr,
        used_by_username: usernameStr || row.used_by_username || null,
        used_at: row.used_at || now.toISOString(),
        expires_at: expiresAt,
        use_count: (row.use_count || 0) + 1
      })
      .eq('id', row.id)
      .select()
      .single();

    const finalRow = updated || row;
    const durationSeconds = Math.max(
      1,
      Math.floor((new Date(finalRow.expires_at) - now) / 1000)
    );

    return res.status(200).json({
      success: true,
      valid: true,
      isVip: true,
      role: 'VIP',
      key: finalRow.key_code,
      days: durationDays,
      durationSeconds,
      expiresAt: finalRow.expires_at,
      message: 'VIP aktif.'
    });
  } catch (err) {
    console.error('[hook] error:', err);
    return res.status(500).json({ valid: false, isVip: false, message: 'Server error.' });
  }
}
