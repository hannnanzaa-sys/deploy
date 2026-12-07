import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE;

const supabase = createClient(supabaseUrl, supabaseServiceKey);

function generateKey(days) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  for (let i = 0; i < 8; i++) {
    rand += chars[Math.floor(Math.random() * chars.length)];
  }
  return `HANX-${days}D-${rand}`;
}

function collectStrings(val, out = [], depth = 0) {
  if (depth > 4 || val == null) return out;
  if (typeof val === 'string' || typeof val === 'number') {
    out.push(String(val));
    return out;
  }
  if (Array.isArray(val)) {
    for (const item of val) collectStrings(item, out, depth + 1);
    return out;
  }
  if (typeof val === 'object') {
    for (const k of Object.keys(val)) {
      collectStrings(val[k], out, depth + 1);
    }
  }
  return out;
}

function extractAmount(body) {
  const candidates = [
    body?.amount,
    body?.amount_raw,
    body?.donation_amount,
    body?.total,
    body?.data?.amount,
    body?.data?.amount_raw,
  ];
  for (const c of candidates) {
    if (c === undefined || c === null || c === '') continue;
    const cleaned = Number(String(c).replace(/[^\d.-]/g, ''));
    if (!Number.isNaN(cleaned) && cleaned > 0) {
      return cleaned;
    }
  }
  return 0;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    if (!supabaseUrl || !supabaseServiceKey) {
      return res.status(500).json({
        ok: false,
        stage: 'config',
        error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY',
      });
    }

    const body =
      typeof req.body === 'string'
        ? JSON.parse(req.body || '{}')
        : req.body || {};

    const amount = extractAmount(body);
    const allText = collectStrings(body).join(' | ');
    const codeMatch = allText.match(/HXORD-[A-Z0-9-]+/i);
    const targetOrderId = codeMatch ? codeMatch[0].trim().toUpperCase() : null;

    let orderRow = null;

    // 1. Cari langsung berdasarkan targetOrderId di seluruh tabel hanx_orders
    if (targetOrderId) {
      const { data: exactMatches, error: exactErr } = await supabase
        .from('hanx_orders')
        .select('*')
        .ilike('order_id', targetOrderId)
        .limit(1);

      if (exactErr) {
        return res.status(500).json({
          ok: false,
          stage: 'select_by_order_id',
          error: exactErr.message,
        });
      }

      if (Array.isArray(exactMatches) && exactMatches.length > 0) {
        orderRow = exactMatches[0];
      }
    }

    // 2. Fallback: cari order PENDING terbaru dengan nominal yang cocok
    if (!orderRow && amount > 0) {
      const { data: pendingRows, error: pendErr } = await supabase
        .from('hanx_orders')
        .select('*')
        .eq('status', 'PENDING')
        .eq('amount', amount)
        .order('created_at', { ascending: false })
        .limit(1);

      if (pendErr) {
        return res.status(500).json({
          ok: false,
          stage: 'select_pending_amount',
          error: pendErr.message,
        });
      }

      if (Array.isArray(pendingRows) && pendingRows.length > 0) {
        orderRow = pendingRows[0];
      }
    }

    if (!orderRow) {
      const { data: recentRows } = await supabase
        .from('hanx_orders')
        .select('order_id, status, amount, days, key_code, created_at')
        .order('created_at', { ascending: false })
        .limit(5);

      return res.status(200).json({
        ok: true,
        matched: false,
        message: 'No matching order found',
        debug_target_order_id: targetOrderId,
        debug_amount: amount,
        debug_recent_orders: recentRows || [],
      });
    }

    const currentStatus = String(orderRow.status || '').trim().toUpperCase();
    if (currentStatus === 'PAID' && orderRow.key_code) {
      return res.status(200).json({
        ok: true,
        matched: true,
        already_paid: true,
        order_id: orderRow.order_id,
        key_code: orderRow.key_code,
        days: Number(orderRow.days || 1) || 1,
      });
    }

    if (amount > 0 && Number(orderRow.amount || 0) > 0 && amount < Number(orderRow.amount)) {
      return res.status(200).json({
        ok: true,
        matched: false,
        message: 'Paid amount is lower than order total',
      });
    }

    const days = Math.max(1, parseInt(orderRow.days || 1, 10) || 1);
    const keyCode = orderRow.key_code || generateKey(days);
    const nowIso = new Date().toISOString();

    const { data: updated, error: updErr } = await supabase
      .from('hanx_orders')
      .update({
        status: 'PAID',
        key_code: keyCode,
        paid_at: nowIso,
        expires_at: null,
        is_redeemed: false,
      })
      .eq('order_id', orderRow.order_id)
      .select()
      .single();

    if (updErr) {
      return res.status(500).json({
        ok: false,
        stage: 'update_paid',
        error: updErr.message,
      });
    }

    return res.status(200).json({
      ok: true,
      matched: true,
      order_id: updated.order_id,
      key_code: updated.key_code,
      days,
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err?.message || 'Webhook error',
    });
  }
}
