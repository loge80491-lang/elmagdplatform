'use strict';

// OTP challenge primitives. Delivery is injected: no implicit provider,
// no development OTP, and no plaintext code persistence or logging.
const crypto = require('node:crypto');

function digest(value, pepper) {
  return crypto.createHmac('sha256', pepper).update(String(value)).digest('hex');
}
function safeEqualHex(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || !/^[a-f0-9]{64}$/i.test(left) || !/^[a-f0-9]{64}$/i.test(right)) return false;
  const a = Buffer.from(left, 'hex'), b = Buffer.from(right, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function requireConfig({ pepper, delivery }) {
  if (typeof pepper !== 'string' || pepper.length < 32) throw Object.assign(new Error('auth_challenge_pepper_not_configured'), { status: 503 });
  if (!delivery || typeof delivery.send !== 'function') throw Object.assign(new Error('auth_challenge_delivery_not_configured'), { status: 503 });
}
async function issueChallenge({ pool, actorId = null, purpose, channel, destination, pepper, delivery, ttlSeconds = 300 }) {
  requireConfig({ pepper, delivery });
  if (!['login', 'registration', 'password_recovery', 'contact_change'].includes(purpose) || !['sms', 'email'].includes(channel) || typeof destination !== 'string' || !destination.trim() || !Number.isInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > 600) throw Object.assign(new Error('invalid_auth_challenge_request'), { status: 400 });
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const destinationHash = digest(destination.trim().toLowerCase(), pepper), codeHash = digest(code, pepper);
  const client = await pool.connect(); let challengeId;
  try {
    await client.query('BEGIN');
    // Serialize issuance for the same destination/purpose/channel so concurrent
    // requests cannot leave multiple valid challenges behind.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [`${purpose}:${channel}`, destinationHash]);
    await client.query("UPDATE auth_verification_challenges SET invalidated_at=now() WHERE purpose=$1 AND channel=$2 AND destination_hash=$3 AND consumed_at IS NULL AND invalidated_at IS NULL", [purpose, channel, destinationHash]);
    const inserted = await client.query("INSERT INTO auth_verification_challenges (actor_id,purpose,channel,destination_hash,code_hash,expires_at,max_attempts,delivery_status) VALUES($1,$2,$3,$4,$5,now()+($6 * interval '1 second'),5,'pending') RETURNING id", [actorId, purpose, channel, destinationHash, codeHash, ttlSeconds]);
    challengeId = inserted.rows[0].id;
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  try {
    await delivery.send({ channel, destination: destination.trim(), code, purpose });
    const marked = await pool.query("UPDATE auth_verification_challenges SET delivery_status='sent' WHERE id=$1 AND consumed_at IS NULL AND invalidated_at IS NULL RETURNING id", [challengeId]);
    if (!marked.rowCount) throw new Error('challenge_not_active_after_delivery');
    return { challenge_id: challengeId, expires_in_seconds: ttlSeconds };
  } catch {
    await pool.query("UPDATE auth_verification_challenges SET delivery_status='failed', invalidated_at=now() WHERE id=$1 AND consumed_at IS NULL", [challengeId]);
    throw Object.assign(new Error('auth_challenge_delivery_failed'), { status: 503 });
  }
}
async function verifyChallenge({ pool, challengeId, code, purpose, channel, destination, pepper }) {
  if (typeof pepper !== 'string' || pepper.length < 32) throw Object.assign(new Error('auth_challenge_pepper_not_configured'), { status: 503 });
  if (typeof challengeId !== 'string' || typeof code !== 'string' || !(code.length === 6 && [...code].every(ch => ch >= '0' && ch <= '9')) || typeof destination !== 'string') return { valid: false, reason: 'invalid_code' };
  const destinationHash = digest(destination.trim().toLowerCase(), pepper), suppliedHash = digest(code, pepper), client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query("SELECT id,code_hash,attempts,max_attempts FROM auth_verification_challenges WHERE id=$1 AND purpose=$2 AND channel=$3 AND destination_hash=$4 AND delivery_status='sent' AND consumed_at IS NULL AND invalidated_at IS NULL AND expires_at>now() FOR UPDATE", [challengeId, purpose, channel, destinationHash]);
    if (!found.rowCount) { await client.query('ROLLBACK'); return { valid: false, reason: 'challenge_unavailable' }; }
    const row = found.rows[0];
    if (row.attempts >= row.max_attempts) { await client.query("UPDATE auth_verification_challenges SET invalidated_at=now() WHERE id=$1", [challengeId]); await client.query('COMMIT'); return { valid: false, reason: 'attempt_limit' }; }
    if (!safeEqualHex(row.code_hash, suppliedHash)) {
      const attempts = row.attempts + 1;
      await client.query("UPDATE auth_verification_challenges SET attempts=$2, invalidated_at=CASE WHEN $2>=max_attempts THEN now() ELSE invalidated_at END WHERE id=$1", [challengeId, attempts]);
      await client.query('COMMIT'); return { valid: false, reason: attempts >= row.max_attempts ? 'attempt_limit' : 'invalid_code' };
    }
    await client.query("UPDATE auth_verification_challenges SET consumed_at=now() WHERE id=$1", [challengeId]);
    await client.query('COMMIT'); return { valid: true };
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}
module.exports = { digest, safeEqualHex, issueChallenge, verifyChallenge };
