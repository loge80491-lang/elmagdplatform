'use strict';

function databaseSslConfig(databaseUrl, sslMode) {
  let target;
  try {
    target = new URL(databaseUrl);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL URL');
  }
  if (!['postgres:', 'postgresql:'].includes(target.protocol)) {
    throw new Error('DATABASE_URL must use the postgres or postgresql protocol');
  }

  const host = target.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(host);
  const mode = String(sslMode || '').trim().toLowerCase();

  if (mode === 'disable') {
    if (!isLoopback) throw new Error('PGSSLMODE=disable is allowed only for loopback PostgreSQL');
    return false;
  }
  if (mode === 'require' || mode === 'verify-full') {
    return {rejectUnauthorized: true};
  }
  if (!mode && isLoopback) return false;
  throw new Error('Remote PostgreSQL requires PGSSLMODE=require or PGSSLMODE=verify-full');
}

module.exports = {databaseSslConfig};
