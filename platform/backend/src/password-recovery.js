'use strict';
const { hashPassword } = require('./security');
const { digest, safeEqualHex } = require('./auth-challenges');

async function resetPasswordWithChallenge({ pool, challengeId, code, channel, destination, newPassword, pepper }) {
  if (typeof newPassword !== 'string' || newPassword.length < 12 || newPassword.length > 200) throw Object.assign(new Error('password_policy'), { status: 400 });
  if (typeof pepper !== 'string' || pepper.length < 32) throw Object.assign(new Error('auth_challenge_pepper_not_configured'), { status: 503 });
  if (typeof challengeId !== 'string' || typeof code !== 'string' || !/^\d{6}$/.test(code) || !['sms','email'].includes(channel) || typeof destination !== 'string' || !destination.trim()) return { reset: false, reason: 'invalid_challenge' };
  const destinationHash = digest(destination.trim().toLowerCase(), pepper);
  const suppliedHash = digest(code, pepper);
  const passwordHash = await hashPassword(newPassword);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query("SELECT id,actor_id,code_hash,attempts,max_attempts FROM auth_verification_challenges WHERE id=$1 AND purpose='password_recovery' AND channel=$2 AND destination_hash=$3 AND delivery_status='sent' AND consumed_at IS NULL AND invalidated_at IS NULL AND expires_at>now() FOR UPDATE", [challengeId, channel, destinationHash]);
    if (!found.rowCount) { await client.query('ROLLBACK'); return { reset: false, reason: 'invalid_challenge' }; }
    const challenge = found.rows[0];
    if (challenge.attempts >= challenge.max_attempts) {
      await client.query("UPDATE auth_verification_challenges SET invalidated_at=now() WHERE id=$1", [challengeId]);
      await client.query('COMMIT');
      return { reset: false, reason: 'attempt_limit' };
    }
    if (!safeEqualHex(challenge.code_hash, suppliedHash)) {
      const attempts = challenge.attempts + 1;
      await client.query("UPDATE auth_verification_challenges SET attempts=$2,invalidated_at=CASE WHEN $2>=max_attempts THEN now() ELSE invalidated_at END WHERE id=$1", [challengeId, attempts]);
      await client.query('COMMIT');
      return { reset: false, reason: attempts >= challenge.max_attempts ? 'attempt_limit' : 'invalid_challenge' };
    }
    const actor = await client.query("UPDATE actors SET password_hash=$2,token_version=token_version+1,updated_at=now() WHERE id=$1 AND kind IN ('customer','carrier','courier','merchant','captain') AND state IN ('active','approved') RETURNING id,kind,token_version", [challenge.actor_id, passwordHash]);
    if (!actor.rowCount) { await client.query('ROLLBACK'); return { reset: false, reason: 'account_unavailable' }; }
    await client.query("UPDATE auth_verification_challenges SET consumed_at=now() WHERE id=$1", [challengeId]);
    await client.query("UPDATE actor_sessions SET revoked_at=now() WHERE actor_id=$1 AND revoked_at IS NULL", [challenge.actor_id]);
    await client.query('COMMIT');
    return { reset: true, actor: actor.rows[0] };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
module.exports = { resetPasswordWithChallenge };
