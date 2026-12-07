// api/verify-key.js
// Dipanggil dari script Roblox/Luau saat user redeem key di GUI HANX HUB
// POST { key, userId, username, placeId }
// Return { valid: true, durationSeconds: 86400, message: "Key Valid" }

import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE
);

function normalizeKey(k) {
    return String(k || '').trim().toUpperCase();
}

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Hanx-Hub, X-Hanx-UserId');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') {
        return res.status(405).json({ valid: false, message: 'Method not allowed' });
    }

    try {
        const { key, userId, username, placeId } = req.body || {};
        const cleanKey = normalizeKey(key);

        if (!cleanKey) {
            return res.status(400).json({ valid: false, message: 'Key tidak boleh kosong.' });
        }

        // Panggil RPC redeem (single_use = true, jadi key langsung dimark used)
        const { data, error } = await supabase.rpc('hanx_redeem_key', {
            p_key_code: cleanKey,
            p_roblox_username: username || null,
            p_single_use: true
        });

        if (error) {
            console.error('[verify-key] RPC error:', error.message);
            return res.status(500).json({ valid: false, message: 'Server error saat validasi key.' });
        }

        if (!data || data.ok !== true) {
            return res.status(200).json({
                valid: false,
                success: false,
                message: data?.error || 'Key tidak valid atau sudah dipakai.'
            });
        }

        // Key valid
        const durationSeconds = data.duration_seconds || (data.days * 86400) || 86400;
        const expiresAt = data.expires_at ? new Date(data.expires_at).getTime() / 1000 : null;

        console.log(`[verify-key] Key ${cleanKey} redeemed by userId=${userId} username=${username}`);

        return res.status(200).json({
            valid: true,
            success: true,
            durationSeconds,
            days: data.days || Math.floor(durationSeconds / 86400),
            expiresAt,
            robloxUsername: data.roblox_username,
            message: `Key aktif ${data.days || 1} hari untuk ${data.roblox_username || username || 'akun kamu'}.`
        });

    } catch (err) {
        console.error('[verify-key] Exception:', err.message);
        return res.status(500).json({ valid: false, message: 'Internal server error.' });
    }
}
