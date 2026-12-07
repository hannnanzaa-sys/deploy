// api/key-status.js — HANX HUB Key Live Time & Single-Account Status Handler (hannnanzaa-sys/deploy)
const crypto = require("crypto");

const globalStore = globalThis.__HANX_KEY_STORE__ || {
  byKey: new Map(),
  byAccount: new Map()
};
globalThis.__HANX_KEY_STORE__ = globalStore;

function normalizeKey(raw) {
  return String(raw || "").trim().toUpperCase();
}

function parseDays(keyStr) {
  const match = keyStr.match(/^HANX-(\d+)D-[A-Z0-9]+$/);
  if (!match) return null;
  const days = Number(match[1]);
  return Number.isFinite(days) && days > 0 ? Math.floor(days) : null;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === "object") {
      resolve(req.body);
      return;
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
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    const query = req.query || {};
    const body = req.method === "POST" ? await readBody(req) : {};
    const nowSec = Math.floor(Date.now() / 1000);

    const userId = Number(body.userId || query.userId || 0);
    const hwid = String(body.hwid || query.hwid || "").trim();
    const key = normalizeKey(body.key || query.key || "");

    if (!Number.isFinite(userId) || userId <= 0) {
      res.statusCode = 400;
      res.end(JSON.stringify({
        valid: false,
        expired: false,
        message: "userId tidak valid",
        serverTime: nowSec
      }));
      return;
    }

    const boundAccount = globalStore.byAccount.get(userId);
    if (boundAccount) {
      if (boundAccount.expiresAt <= nowSec) {
        res.statusCode = 200;
        res.end(JSON.stringify({
          valid: false,
          expired: true,
          key: boundAccount.key,
          days: boundAccount.days,
          expiresAt: boundAccount.expiresAt,
          remainingSeconds: 0,
          message: "Masa aktif key VIP telah berakhir",
          serverTime: nowSec
        }));
        return;
      }

      if (key && key !== boundAccount.key) {
        res.statusCode = 409;
        res.end(JSON.stringify({
          valid: false,
          locked: true,
          key: boundAccount.key,
          days: boundAccount.days,
          expiresAt: boundAccount.expiresAt,
          remainingSeconds: Math.max(0, boundAccount.expiresAt - nowSec),
          message: "1 Akun 1 Key: akun sudah terikat key aktif lain",
          serverTime: nowSec
        }));
        return;
      }

      const rem = Math.max(0, boundAccount.expiresAt - nowSec);
      res.statusCode = 200;
      res.end(JSON.stringify({
        valid: true,
        paid: true,
        key: boundAccount.key,
        days: boundAccount.days,
        expiresAt: boundAccount.expiresAt,
        remainingSeconds: rem,
        userId: boundAccount.userId,
        serverTime: nowSec
      }));
      return;
    }

    if (key) {
      const days = parseDays(key);
      if (!days) {
        res.statusCode = 200;
        res.end(JSON.stringify({
          valid: false,
          expired: false,
          message: "Format key tidak dikenali",
          serverTime: nowSec
        }));
        return;
      }

      const existingKey = globalStore.byKey.get(key);
      if (existingKey && existingKey.userId !== userId && existingKey.expiresAt > nowSec) {
        res.statusCode = 409;
        res.end(JSON.stringify({
          valid: false,
          alreadyUsed: true,
          message: "Key sudah digunakan oleh akun lain",
          serverTime: nowSec
        }));
        return;
      }

      const expiresAt = nowSec + days * 86400;
      const digest = crypto.createHash("sha256").update(`${userId}:${key}`).digest("hex").slice(0, 16);
      const record = {
        key,
        days,
        expiresAt,
        userId,
        hwid,
        lockHash: digest
      };
      globalStore.byKey.set(key, record);
      globalStore.byAccount.set(userId, record);

      res.statusCode = 200;
      res.end(JSON.stringify({
        valid: true,
        paid: true,
        key,
        days,
        expiresAt,
        remainingSeconds: Math.max(0, expiresAt - nowSec),
        userId,
        serverTime: nowSec
      }));
      return;
    }

    res.statusCode = 200;
    res.end(JSON.stringify({
      valid: false,
      expired: false,
      message: "Belum ada key VIP aktif pada akun ini",
      serverTime: nowSec
    }));
  } catch (err) {
    res.statusCode = 500;
    res.end(JSON.stringify({
      valid: false,
      expired: false,
      message: "Kesalahan internal pada handler key-status",
      detail: err && err.message ? err.message : "UNKNOWN_ERROR",
      serverTime: Math.floor(Date.now() / 1000)
    }));
  }
};
