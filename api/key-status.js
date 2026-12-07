// api/key-status.js
// Cek status order berdasarkan order_id (dipanggil dari web saat polling)
// GET /api/key-status?order_id=HXORD-XXX
// Return { status, key_code, expires_at, roblox_username, days }

import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE
);

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET') {
        return res.status(405).json({ ok: false });
    }

    try {
        const orderId = String(req.query.order_id || '').trim().toUpperCase();
        if (!orderId) {
            return res.status(400).json({ ok: false, message: 'order_id diperlukan.' });
        }

        const { data: order, error } = await supabase
            .from('hanx_orders')
            .select('*')
            .eq('order_id', orderId)
            .maybeSingle();

        if (error || !order) {
            return res.status(404).json({ ok: false, status: 'NOT_FOUND', message: 'Order tidak ditemukan.' });
        }

        return res.status(200).json({
            ok:              true,
            order_id:        order.order_id,
            status:          order.status,
            key_code:        order.key_code || null,
            roblox_username: order.roblox_username,
            days:            order.days,
            amount:          order.amount,
            expires_at:      order.expires_at || null,
            created_at:      order.created_at
        });

    } catch (err) {
        console.error('[key-status] Exception:', err.message);
        return res.status(500).json({ ok: false, message: 'Internal server error.' });
    }
}
