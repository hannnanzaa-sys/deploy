// api/verify-key.js
// Letakkan file ini di: /api/verify-key.js di repo Vercel kamu

import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

export default async function handler(req, res) {
  // CORS headers — biar bisa dipanggil dari executor Roblox
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ valid: false, message: 'Method not allowed' });
  }

  try {
    const { key, userId, username, placeId } = req.body;

    if (!key || typeof key !== 'string') {
      return res.status(400).json({ valid: false, message: 'Key tidak boleh kosong.' });
    }

    const keyCode = key.trim().toUpperCase();

    // Cari key di tabel hanx_vip_keys
    const { data, error } = await supabase
      .from('hanx_vip_keys')
      .select('*')
      .eq('key_code', keyCode)
      .single();

    if (error || !data) {
      return res.status(200).json({ valid: false, message: 'Key tidak ditemukan.' });
    }

    // Cek status
    if (data.status !== 'active' && data.status !== 'unused') {
      return res.status(200).json({ valid: false, message: 'Key sudah tidak aktif.' });
    }

    // Cek apakah sudah expired
    if (data.expires_at) {
      const expiry = new Date(data.expires_at);
      if (expiry < new Date()) {
        // Update status jadi expired
        await supabase
          .from('hanx_vip_keys')
          .update({ status: 'expired' })
          .eq('id', data.id);
        return res.status(200).json({ valid: false, message: 'Key sudah expired.' });
      }
    }

    // Cek max_uses
    if (data.max_uses && data.use_count >= data.max_uses) {
      return res.status(200).json({ valid: false, message: 'Key sudah mencapai batas penggunaan.' });
    }

    // Hitung expires_at kalau belum ada (key baru pertama kali dipakai)
    let expiresAt = data.expires_at;
    const durationDays = data.duration_days || 1;

    if (!expiresAt) {
      const now = new Date();
      now.setDate(now.getDate() + durationDays);
      expiresAt = now.toISOString();
    }

    // Update: catat siapa yang pakai, kapan, dan increment use_count
    await supabase
      .from('hanx_vip_keys')
      .update({
        status: 'active',
        used_by_username: username || null,
        used_by_userid: userId ? String(userId) : null,
        used_at: data.used_at || new Date().toISOString(),
        expires_at: expiresAt,
        use_count: (data.use_count || 0) + 1,
      })
      .eq('id', data.id);

    // Hitung sisa detik
    const durationSeconds = Math.max(
      0,
      Math.floor((new Date(expiresAt) - new Date()) / 1000)
    );

    return res.status(200).json({
      valid: true,
      durationSeconds,
      expiresAt,
      message: `VIP aktif selama ${durationDays} hari.`,
    });

  } catch (err) {
    console.error('[verify-key] error:', err);
    return res.status(500).json({ valid: false, message: 'Server error.' });
  }
}
