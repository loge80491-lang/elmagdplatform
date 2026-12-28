'use strict';
const crypto = require('node:crypto');
const scrypt = (password, salt) => new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (e, key) => e ? reject(e) : resolve(key)));
async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 200) throw new Error('password_policy');
  const salt = crypto.randomBytes(16).toString('hex');
  return `scrypt$${salt}$${(await scrypt(password, salt)).toString('hex')}`;
}
async function verifyPassword(password, encoded) {
  if (typeof encoded !== 'string' || !encoded.startsWith('scrypt$')) return false;
  const [, salt, expectedHex] = encoded.split('$');
  if (!salt || !/^[a-f0-9]{128}$/i.test(expectedHex || '')) return false;
  const actual = await scrypt(password, salt); const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
function signToken(actor, secret, ttlSeconds = 3600, sessionId = crypto.randomUUID()) {
  const b64 = v => Buffer.from(JSON.stringify(v)).toString('base64url');
  const now = Math.floor(Date.now() / 1000); const head = b64({alg:'HS256',typ:'JWT'});
  const body = b64({iss:'elmagd-platform',aud:'elmagd-api',sub:actor.id,kind:actor.kind,state:actor.state,ver:Number.isInteger(actor.token_version)?actor.token_version:0,sid:sessionId,iat:now,exp:now+ttlSeconds});
  const input = `${head}.${body}`; const sig = crypto.createHmac('sha256', secret).update(input).digest('base64url');
  return `${input}.${sig}`;
}
function verifyToken(token, secret) {
  const parts = String(token || '').split('.'); if (parts.length !== 3) return null;
  const input = `${parts[0]}.${parts[1]}`;
  const expected = crypto.createHmac('sha256', secret).update(input).digest();
  let actual; try { actual = Buffer.from(parts[2], 'base64url'); } catch { return null; }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try { const header=JSON.parse(Buffer.from(parts[0],'base64url').toString()); const p=JSON.parse(Buffer.from(parts[1],'base64url').toString()); if(header.alg!=='HS256'||header.typ!=='JWT'||p.iss!=='elmagd-platform'||p.aud!=='elmagd-api'||typeof p.sub!=='string'||typeof p.kind!=='string'||(['carrier','courier'].includes(p.kind)&&!(typeof p.sid==='string'&&/^[0-9a-f-]{36}$/i.test(p.sid)))||(p.sid!==undefined&&!(typeof p.sid==='string'&&/^[0-9a-f-]{36}$/i.test(p.sid)))||!Number.isInteger(p.ver)||p.ver<0||!Number.isInteger(p.iat)||!Number.isInteger(p.exp)||p.exp<=Math.floor(Date.now()/1000)||p.iat>Math.floor(Date.now()/1000)+60||p.exp-p.iat>3600) return null; return p; } catch { return null; }
}
module.exports = {hashPassword, verifyPassword, signToken, verifyToken};
