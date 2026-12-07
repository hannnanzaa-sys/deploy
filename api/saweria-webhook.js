import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE
);

function generateKey(days) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  for (let i = 0; i < 8; i++) {
    rand += chars[Math.floor(Math.random() * chars.length)];
  }
  return `HANX-${days}D-${rand}`;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const amount = Number(
      body?.amount ??
      body?.amount_raw ??
      body?.donation_amount ??
      body?.data?.amount ??
      0
    );
    const message = String(
      body?.message ??
      body?.note ??
      body?.comment ??
      body?.data?.message ??
      ''
    );

    let orderRow = null;

    // 1. Prioritas utama: cari Order ID (format HXORD-...) di pesan Saweria
    const codeMatch = message.match(/HXORD-[A-Z0-9-]+/i);
    if (codeMatch) {
      const targetOrderId = codeMatch[0].toUpperCase();
      const { data } = await supabase
        .from('hanx_orders')
        .select('*')
        .eq('order_id', targetOrderId)
        .eq('status', 'PENDING')
        .limit(1);
      orderRow = data?.[0] || null;
    }

    // 2. Fallback: cari order PENDING sesuai nominal dalam 30 menit terakhir
    if (!orderRow && amount > 0) {
      const sinceIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();
      const { data } = await supabase
        .from('hanx_orders')
        .select('*')
        .eq('status', 'PENDING')
        .eq('amount', amount)
        .gte('created_at', sinceIso)
        .order('created_at', { ascending: false })
        .limit(1);
      orderRow = data?.[0] || null;
    }

    if (!orderRow) {
      return res.status(200).json({ ok: true, matched: false, message: 'No matching PENDING order' });
    }

    if (amount > 0 && Number(orderRow.amount || 0) > 0 && amount < Number(orderRow.amount)) {
      return res.status(200).json({
        ok: true,
        matched: false,
        message: 'Paid amount is lower than order total'
      });
    }

    const days = Math.max(1, parseInt(orderRow.days || 1, 10) || 1);
    const keyCode = generateKey(days);
    const expiresAt = new Date(Date.now() + days * 86400000).toISOString();

    const { data: updated, error } = await supabase
      .from('hanx_orders')
      .update({
        status: 'PAID',
        key_code: keyCode,
        expires_at: expiresAt,
        is_used: false
      })
      .eq('order_id', orderRow.order_id)
      .eq('status', 'PENDING')
      .select()
      .single();

    if (error) {
      return res.status(500).json({ ok: false, error: error.message });
    }

    return res.status(200).json({
      ok: true,
      matched: true,
      order_id: updated.order_id,
      key_code: updated.key_code,
      expires_at: updated.expires_at
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Webhook error' });
  }
}
