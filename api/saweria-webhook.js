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

    const codeMatch = message.match(/HXORD-[A-Z0-9-]+/i);
    const targetOrderId = codeMatch ? codeMatch[0].toUpperCase() : null;

    // Ambil 5 baris terakhir dari hanx_orders untuk cek koneksi & isi tabel asli
    const { data: recentRows, error: recentErr } = await supabase
      .from('hanx_orders')
      .select('order_id, status, amount, days, key_code, is_redeemed, created_at')
      .order('created_at', { ascending: false })
      .limit(5);

    if (recentErr) {
      return res.status(500).json({ ok: false, stage: 'select_recent', error: recentErr.message });
    }

    let orderRow = null;
    if (targetOrderId) {
      orderRow = (recentRows || []).find(
        (r) => String(r.order_id || '').trim().toUpperCase() === targetOrderId
      ) || null;
    }

    if (!orderRow && amount > 0) {
      orderRow = (recentRows || []).find(
        (r) => String(r.status || '').trim().toUpperCase() === 'PENDING' && Number(r.amount) === amount
      ) || null;
    }

    if (!orderRow) {
      return res.status(200).json({
        ok: true,
        matched: false,
        message: 'No matching PENDING order',
        debug_target_order_id: targetOrderId,
        debug_amount: amount,
        debug_recent_orders: recentRows || []
      });
    }

    if (String(orderRow.status || '').trim().toUpperCase() !== 'PENDING') {
      return res.status(200).json({
        ok: true,
        matched: false,
        message: `Order found but status is ${orderRow.status}`,
        order_id: orderRow.order_id,
        key_code: orderRow.key_code
      });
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
    const nowIso = new Date().toISOString();

    const { data: updated, error } = await supabase
      .from('hanx_orders')
      .update({
        status: 'PAID',
        key_code: keyCode,
        paid_at: nowIso,
        expires_at: null,
        is_redeemed: false
      })
      .eq('order_id', orderRow.order_id)
      .select()
      .single();

    if (error) {
      return res.status(500).json({ ok: false, stage: 'update_paid', error: error.message });
    }

    return res.status(200).json({
      ok: true,
      matched: true,
      order_id: updated.order_id,
      key_code: updated.key_code,
      days
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Webhook error' });
  }
}
