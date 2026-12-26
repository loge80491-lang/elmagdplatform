'use strict';
const crypto = require('node:crypto');
let cleanupCounter = 0;

/**
 * Use the TCP peer address only. Forwarded headers are client-controlled unless
 * the exact ingress chain is verified and constrained; do not trust them here.
 * Behind a shared reverse proxy this intentionally groups requests at the proxy
 * address until a verifiable provider-specific client-IP mechanism is configured.
 */
function getClientAddress(req) {
  return String(req.socket?.remoteAddress || 'unknown').slice(0, 128);
}

/**
 * PostgreSQL-backed fixed-window limiter shared by every API replica.
 * Uses a one-way hash of the remote address so raw IPs are not stored.
 * Fail-closed: if the limiter store is unavailable, the protected request is rejected.
 */
async function enforceRateLimit({pool, req, res, json}, scope, max, windowMs) {
  const remoteAddress = getClientAddress(req);
  const key = crypto.createHash('sha256').update(`${scope}\0${remoteAddress}`).digest('hex');
  try {
    const result = await pool.query(`
      INSERT INTO api_rate_limits(scope, client_key, window_started_at, request_count, expires_at)
      VALUES($1, $2, now(), 1, now() + ($3 * interval '1 millisecond'))
      ON CONFLICT(scope, client_key) DO UPDATE SET
        request_count = CASE WHEN api_rate_limits.expires_at <= now() THEN 1 ELSE api_rate_limits.request_count + 1 END,
        window_started_at = CASE WHEN api_rate_limits.expires_at <= now() THEN now() ELSE api_rate_limits.window_started_at END,
        expires_at = CASE WHEN api_rate_limits.expires_at <= now() THEN now() + ($3 * interval '1 millisecond') ELSE api_rate_limits.expires_at END
      RETURNING request_count, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expires_at - now()))))::integer AS retry_after
    `, [scope, key, windowMs]);
    const row = result.rows[0];
    if (!row) throw new Error('rate_limit_result_missing');
    cleanupCounter++;
    if (cleanupCounter >= 500) {
      cleanupCounter = 0;
      pool.query(`DELETE FROM api_rate_limits WHERE expires_at < now() - interval '1 day'`).catch(() => {});
    }
    if (Number(row.request_count) > max) {
      res.setHeader('retry-after', String(Math.max(1, Number(row.retry_after) || 1)));
      json(res, 429, {error: 'rate_limited'});
      return false;
    }
    return true;
  } catch {
    json(res, 503, {error: 'rate_limit_unavailable'});
    return false;
  }
}

module.exports = {enforceRateLimit, getClientAddress};
