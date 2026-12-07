// HANX HUB - Vercel Serverless & Local Hook Handler (api/hook.js)
const accounts = globalThis.__HANX_HOOK_ACCOUNTS__ || new Map();
const keys = globalThis.__HANX_HOOK_KEYS__ || new Map();
globalThis.__HANX_HOOK_ACCOUNTS__ = accounts;
globalThis.__HANX_HOOK_KEYS__ = keys;

function parseBody(req) {
  return new Promise((resolve) => {
    if (req.body && typeof req.body === "object") {
      resolve(req.body);
      return;
    }
    if (typeof req.body === "string" && req.body.length > 0) {
      try {
        resolve(JSON.parse(req.body));
        return;
      } catch (_) {
        resolve({});
        return;
      }
    }
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk.toString("utf8");
    });
    req.on("end", () => {
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        resolve({});
      }
    });
    req.on("error", () => resolve({}));
  });
}

function resolveDurationSeconds(key, requestedDays) {
  if (key === "HANX-TEST10S-VIP") return 10;
  if (key === "HANX-TEST1D-VIP") return 86400;
  const match = key.match(/^HANX-(\d+)D-[A-Z0-9]+$/);
  if (match) {
    const days = Math.max(1, Number(match[1]));
    return days * 86400;
  }
  const reqDays = Number(requestedDays);
  if (Number.isFinite(reqDays) && reqDays > 0) {
    return Math.max(1, Math.floor(reqDays)) * 86400;
  }
  return 0;
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Hanx-Hub, X-Hanx-UserId");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  const url = new URL(req.url || "/", "http://localhost");
  const body = await parseBody(req);
  const nowSec = Math.floor(Date.now() / 1000);
  const userId = Number(body.userId || req.headers["x-hanx-userid"] || url.searchParams.get("userId") || 0);
  const key = String(body.key || url.searchParams.get("key") || "").trim().toUpperCase();
  const action = String(body.action || url.searchParams.get("action") || "verify").trim().toLowerCase();

  if (!userId) {
    res.statusCode = 400;
    res.end(JSON.stringify({ valid: false, message: "userId wajib ada" }));
    return;
  }

  if (action === "status" || url.searchParams.get("status") === "1") {
    const rec = accounts.get(userId);
    res.statusCode = 200;
    if (rec && rec.expiresAt > nowSec) {
      const rem = Math.max(0, rec.expiresAt - nowSec);
      res.end(JSON.stringify({
        valid: true,
        paid: true,
        key: rec.key,
        days: rec.days,
        durationSeconds: rec.durationSeconds,
        expiresAt: rec.expiresAt,
        remainingSeconds: rem,
        serverTime: nowSec
      }));
    } else {
      res.end(JSON.stringify({
        valid: false,
        expired: Boolean(rec),
        serverTime: nowSec
      }));
    }
    return;
  }

  const durationSeconds = resolveDurationSeconds(key, body.requestedDays || body.days);
  if (durationSeconds <= 0) {
    res.statusCode = 200;
    res.end(JSON.stringify({ valid: false, message: "Format key tidak valid" }));
    return;
  }

  const acc = accounts.get(userId);
  if (acc && acc.expiresAt > nowSec && acc.key !== key) {
    res.statusCode = 409;
    res.end(JSON.stringify({
      valid: false,
      locked: true,
      message: "1 Akun 1 Key: tidak boleh double key"
    }));
    return;
  }

  const kRec = keys.get(key);
  if (kRec && kRec.userId !== userId && kRec.expiresAt > nowSec) {
    res.statusCode = 409;
    res.end(JSON.stringify({
      valid: false,
      alreadyUsed: true,
      message: "Key sudah dipakai akun lain"
    }));
    return;
  }

  const days = Math.max(1, Math.ceil(durationSeconds / 86400));
  const expiresAt = nowSec + durationSeconds;
  const entry = { key, days, durationSeconds, expiresAt, userId };
  accounts.set(userId, entry);
  keys.set(key, entry);

  res.statusCode = 200;
  res.end(JSON.stringify({
    valid: true,
    paid: true,
    key,
    days,
    durationSeconds,
    expiresAt,
    remainingSeconds: durationSeconds,
    serverTime: nowSec
  }));
};
