// api/verify-key.js
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE || process.env.SUPABASE_SERVICE_ROLE_KEY
);

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Hanx-Hub, X-Hanx-UserId');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(200).json({ valid: false, message: 'Method not allowed.' });
  }

  try {
    let body = req.body || {};
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        body = {};
      }
    }

    const cleanKey = String(body.key || '').trim().toUpperCase();
    const cleanUser = String(body.username || '').trim();

    if (!cleanKey) {
      return res.status(200).json({ valid: false, message: 'Key tidak boleh kosong.' });
    }

    const { data, error } = await supabase.rpc('hanx_redeem_key', {
      p_key_code: cleanKey,
      p_roblox_username: cleanUser || null,
      p_single_use: true
    });

    if (error || !data || data.ok !== true) {
      return res.status(200).json({
        valid: false,
        message: (data && data.error) || (error && error.message) || 'Key tidak valid atau sudah dipakai.'
      });
    }

    const days = Math.max(1, parseInt(data.days || 1, 10) || 1);
    let durationSeconds = days * 86400;

    if (data.expires_at) {
      const diff = Math.floor((new Date(data.expires_at).getTime() - Date.now()) / 1000);
      if (diff > 0) durationSeconds = diff;
    }

    return res.status(200).json({
      valid: true,
      durationSeconds,
      expiresAt: data.expires_at || null,
      durationDays: days,
      message: `VIP aktif selama ${days} hari.`
    });
  } catch (err) {
    console.error('[verify-key] error:', err);
    return res.status(200).json({ valid: false, message: 'Server error.' });
  }
}
