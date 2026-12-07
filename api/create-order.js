// api/create-order.js
// Dipanggil dari web saat user klik "Buat Tagihan"
// POST { order_id, roblox_username, email, days, amount, finalTotal }
// Return { ok: true, order_id, amount, roblox_username }

import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE
);

const DAILY_RATE = 3000;

function calcDiscount(days) {
    if (days >= 14) return 30;
    if (days >= 7) return 20;
    if (days >= 3) return 10;
    return 0;
}

function calcAmount(days) {
    const normal = days * DAILY_RATE;
    const disc = Math.round((normal * calcDiscount(days)) / 100);
    return normal - disc;
}

function isValidRobloxUsername(name) {
    return /^[A-Za-z0-9_]{3,20}$/.test(String(name || '').trim());
}

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') {
        return res.status(405).json({ ok: false, message: 'Method not allowed' });
    }

    try {
        const {
            order_id,
            roblox_username,
            email,
            days: rawDays,
            amount: rawAmount
        } = req.body || {};

        const days = Math.max(1, Math.min(365, parseInt(rawDays, 10) || 1));
        const robloxUser = String(roblox_username || '').trim();

        if (!order_id || typeof order_id !== 'string') {
            return res.status(400).json({ ok: false, message: 'Order ID tidak valid.' });
        }

        if (!isValidRobloxUsername(robloxUser)) {
            return res.status(400).json({
                ok: false,
                message: 'Username Roblox tidak valid (3-20 karakter, huruf/angka/_).'
            });
        }

        const amount = calcAmount(days);

        // Cek duplikat order_id
        const { data: existing } = await supabase
            .from('hanx_orders')
            .select('order_id')
            .eq('order_id', order_id)
            .maybeSingle();

        if (existing) {
            // Order sudah ada, return existing
            return res.status(200).json({
                ok: true,
                order_id,
                amount,
                roblox_username: robloxUser,
                days,
                message: 'Order sudah terdaftar.'
            });
        }

        // Insert order baru
        const { error } = await supabase.from('hanx_orders').insert({
            order_id,
            roblox_username: robloxUser,
            email: email || null,
            days,
            amount,
            payment_method: 'SAWERIA',
            status: 'PENDING',
            is_used: false,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        });

        if (error) {
            console.error('[create-order] Insert error:', error.message);
            return res.status(500).json({ ok: false, message: 'Gagal membuat order.' });
        }

        console.log(`[create-order] Order ${order_id} created: ${robloxUser} ${days}d ${amount}`);

        return res.status(200).json({
            ok: true,
            order_id,
            amount,
            roblox_username: robloxUser,
            days,
            message: 'Order berhasil dibuat. Bayar ke Saweria dengan nominal tepat & tempel Order ID di pesan.'
        });

    } catch (err) {
        console.error('[create-order] Exception:', err.message);
        return res.status(500).json({ ok: false, message: 'Internal server error.' });
    }
}
