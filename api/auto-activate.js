// api/auto-activate.js
// Dipanggil dari script Roblox saat startup — cek apakah userId/username punya VIP aktif
// POST { userId, username, placeId }
// Return { activated: true, durationSeconds, expiresAt, key, message }

import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE
);

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Hanx-Hub, X-Hanx-UserId');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') {
        return res.status(405).json({ activated: false });
    }

    try {
        const { userId, username } = req.body || {};

        if (!username && !userId) {
            return res.status(400).json({ activated: false, message: 'Username atau userId diperlukan.' });
        }

        const now = new Date().toISOString();

        // Cari key aktif berdasarkan roblox_username
        let query = supabase
            .from('hanx_keys')
            .select('*')
            .eq('is_used', false)
            .gt('expires_at', now)
            .order('expires_at', { ascending: false })
            .limit(1);

        if (username) {
            query = query.ilike('roblox_username', username.trim());
        }

        const { data: keys, error } = await query;

        if (error) {
            console.error('[auto-activate] Query error:', error.message);
            return res.status(500).json({ activated: false });
        }

        if (!keys || keys.length === 0) {
            return res.status(200).json({
                activated: false,
                message: 'Tidak ada VIP aktif untuk akun ini.'
            });
        }

        const key = keys[0];
        const expiresAt = new Date(key.expires_at).getTime() / 1000;
        const remaining = Math.max(0, Math.floor(new Date(key.expires_at) - new Date()));
        const durationSeconds = Math.floor(remaining / 1000);

        console.log(`[auto-activate] VIP found for ${username}: ${key.key_code} exp=${key.expires_at}`);

        return res.status(200).json({
            activated:       true,
            key:             key.key_code,
            durationSeconds,
            expiresAt,
            robloxUsername:  key.roblox_username,
            days:            key.days,
            message:         `VIP aktif ${key.days} hari untuk ${key.roblox_username}.`
        });

    } catch (err) {
        console.error('[auto-activate] Exception:', err.message);
        return res.status(500).json({ activated: false });
    }
}
