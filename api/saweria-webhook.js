// api/saweria-webhook.js
// Menerima webhook PAID dari Saweria
// Saweria kirim POST ke URL ini setiap transaksi masuk
//
// Setup di Saweria:
//   Dashboard Saweria → Settings → Webhook
//   URL: https://hanxhub.vercel.app/api/saweria-webhook
//   Secret: isi SAWERIA_WEBHOOK_SECRET di env Vercel
//
// Flow: PAID masuk → cari Order ID di pesan → generate key → update order → kirim notif Discord

import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';

const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE
);

const SAWERIA_SECRET      = process.env.SAWERIA_WEBHOOK_SECRET || '';
const DISCORD_WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL    || '';
const DAILY_RATE          = 3000;

// Generate key format: HANX-{DAYS}D-{RANDOM8}
function generateKeyCode(days) {
    const rand = crypto.randomBytes(5).toString('hex').toUpperCase();
    return `HANX-${days}D-${rand}`;
}

function calcDiscount(days) {
    if (days >= 14) return 30;
    if (days >= 7)  return 20;
    if (days >= 3)  return 10;
    return 0;
}

function calcDaysFromAmount(amount) {
    // Coba hitung hari dari nominal dengan diskon
    for (let d = 365; d >= 1; d--) {
        const normal = d * DAILY_RATE;
        const disc   = Math.round((normal * calcDiscount(d)) / 100);
        if (normal - disc === amount) return d;
    }
    // Fallback: hitung tanpa diskon
    return Math.max(1, Math.round(amount / DAILY_RATE));
}

// Verifikasi signature Saweria (HMAC-SHA256)
function verifySaweriaSignature(rawBody, signatureHeader) {
    if (!SAWERIA_SECRET || !signatureHeader) return true; // skip jika secret belum diset
    try {
        const expected = crypto
            .createHmac('sha256', SAWERIA_SECRET)
            .update(rawBody)
            .digest('hex');
        return crypto.timingSafeEqual(
            Buffer.from(expected, 'hex'),
            Buffer.from(signatureHeader.replace('sha256=', ''), 'hex')
        );
    } catch (_) {
        return false;
    }
}

// Kirim notif Discord
async function sendDiscordNotif(payload) {
    if (!DISCORD_WEBHOOK_URL) return;
    try {
        await fetch(DISCORD_WEBHOOK_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                username: 'HANX HUB Payment Bot',
                embeds: [{
                    title: '✅ PAID — Key VIP Dikirim',
                    color: 0x34d399,
                    fields: [
                        { name: 'Order ID',    value: payload.order_id      || '-', inline: true },
                        { name: 'Roblox',      value: payload.roblox_username || '-', inline: true },
                        { name: 'Key VIP',     value: `\`${payload.key_code}\``,    inline: false },
                        { name: 'Paket',       value: `${payload.days} Hari`,        inline: true },
                        { name: 'Nominal',     value: `Rp ${payload.amount?.toLocaleString('id-ID') || '-'}`, inline: true },
                        { name: 'Exp',         value: payload.expires_at    || '-', inline: true },
                        { name: 'Saweria Ref', value: payload.saweria_ref   || '-', inline: false },
                    ],
                    timestamp: new Date().toISOString()
                }]
            })
        });
    } catch (_) {}
}

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Saweria-Signature');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') {
        return res.status(405).json({ ok: false, message: 'Method not allowed' });
    }

    try {
        // Ambil raw body untuk verifikasi signature
        const rawBody = JSON.stringify(req.body);
        const signature = req.headers['x-saweria-signature'] || '';

        if (!verifySaweriaSignature(rawBody, signature)) {
            console.warn('[saweria-webhook] Invalid signature');
            return res.status(401).json({ ok: false, message: 'Invalid signature' });
        }

        const body = req.body || {};
        console.log('[saweria-webhook] Incoming:', JSON.stringify(body));

        // Saweria payload fields (bisa beda tergantung versi API Saweria)
        // Field umum: type, data.id, data.amount_raw, data.donator_name, data.message
        const eventType = String(body.type || body.event || '').toLowerCase();

        // Skip event selain donation/transaction
        if (eventType && !eventType.includes('donat') && !eventType.includes('transact') && eventType !== '') {
            return res.status(200).json({ ok: true, message: 'Event ignored: ' + eventType });
        }

        const data = body.data || body;

        // Amount (Saweria kirim dalam Rupiah, kadang string)
        const amount = parseInt(
            data.amount_raw || data.amount || data.total || body.amount_raw || body.amount || 0,
            10
        );

        // Pesan dari donatur — kita cari Order ID di sini
        const message = String(
            data.message || data.note || data.catatan || body.message || ''
        ).trim();

        // Nama donatur (username Roblox bisa di sini juga)
        const donatorName = String(
            data.donator_name || data.name || data.username || body.donator_name || ''
        ).trim();

        // Saweria reference ID
        const saweriaRef = String(
            data.id || data.transaction_id || data.ref || body.id || ''
        ).trim();

        // --- Cari Order ID di pesan ---
        // Format Order ID: HXORD-XXXXXXXX-XXXX
        const orderIdMatch = message.match(/HXORD-[A-Z0-9]+-[A-Z0-9]+/i);
        const orderId = orderIdMatch ? orderIdMatch[0].toUpperCase() : null;

        if (!orderId) {
            console.warn('[saweria-webhook] No Order ID found in message:', message);
            // Tetap return 200 biar Saweria tidak retry terus
            await sendDiscordNotif({
                order_id: 'TIDAK ADA ORDER ID',
                roblox_username: donatorName,
                key_code: '-',
                days: calcDaysFromAmount(amount),
                amount,
                saweria_ref: saweriaRef,
                expires_at: '-'
            });
            return res.status(200).json({
                ok: false,
                message: 'Order ID tidak ditemukan di pesan Saweria. Minta user hubungi CS.'
            });
        }

        // Cek order di database
        const { data: order, error: orderErr } = await supabase
            .from('hanx_orders')
            .select('*')
            .eq('order_id', orderId)
            .maybeSingle();

        if (orderErr || !order) {
            console.warn('[saweria-webhook] Order not found:', orderId);
            return res.status(200).json({ ok: false, message: 'Order tidak ditemukan: ' + orderId });
        }

        // Sudah PAID sebelumnya → skip (idempotent)
        if (order.status === 'PAID' && order.key_code) {
            console.log('[saweria-webhook] Order already PAID:', orderId);
            return res.status(200).json({ ok: true, message: 'Order sudah PAID sebelumnya.', key_code: order.key_code });
        }

        // Hitung hari dari amount atau pakai days dari order
        const days = order.days || calcDaysFromAmount(amount);
        const keyCode = generateKeyCode(days);
        const now = new Date();
        const expiresAt = new Date(now.getTime() + days * 86400 * 1000).toISOString();
        const durationSeconds = days * 86400;

        // Insert key ke hanx_keys
        const { error: keyErr } = await supabase.from('hanx_keys').insert({
            key_code:         keyCode,
            order_id:         orderId,
            roblox_username:  order.roblox_username,
            days,
            duration_seconds: durationSeconds,
            is_used:          false,
            expires_at:       expiresAt,
            created_at:       now.toISOString()
        });

        if (keyErr) {
            console.error('[saweria-webhook] Key insert error:', keyErr.message);
            return res.status(500).json({ ok: false, message: 'Gagal generate key.' });
        }

        // Update order status → PAID
        await supabase.from('hanx_orders').update({
            status:      'PAID',
            key_code:    keyCode,
            expires_at:  expiresAt,
            saweria_ref: saweriaRef,
            updated_at:  now.toISOString()
        }).eq('order_id', orderId);

        console.log(`[saweria-webhook] Order ${orderId} PAID → Key ${keyCode} (${days}d) for ${order.roblox_username}`);

        // Kirim notif Discord
        await sendDiscordNotif({
            order_id:         orderId,
            roblox_username:  order.roblox_username,
            key_code:         keyCode,
            days,
            amount,
            saweria_ref:      saweriaRef,
            expires_at:       expiresAt
        });

        return res.status(200).json({
            ok:              true,
            order_id:        orderId,
            key_code:        keyCode,
            days,
            duration_seconds: durationSeconds,
            expires_at:      expiresAt,
            roblox_username: order.roblox_username,
            message:         `Key ${keyCode} berhasil dikirim untuk ${order.roblox_username}.`
        });

    } catch (err) {
        console.error('[saweria-webhook] Exception:', err.message);
        return res.status(500).json({ ok: false, message: 'Internal server error.' });
    }
}
