'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const {promisify} = require('node:util');
const {Pool} = require('pg');

const scrypt = promisify(crypto.scrypt);
function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

const databaseUrl = required('DATABASE_URL');
const sessionPepper = required('SESSION_TOKEN_PEPPER');
if (sessionPepper.length < 32) throw new Error('SESSION_TOKEN_PEPPER must contain at least 32 characters');
const port = Number(process.env.PORT || 8080);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT is invalid');

const pool = new Pool({
  connectionString: databaseUrl,
  max: Number(process.env.DB_POOL_MAX || 10),
  ssl: process.env.PGSSLMODE && process.env.PGSSLMODE !== 'disable'
    ? {rejectUnauthorized: process.env.PGSSLMODE === 'verify-full'}
    : false,
  application_name: 'elmagd-shipping-api'
});

const json = (res, status, body) => {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(body));
};
function tokenDigest(token) {
  return crypto.createHmac('sha256', sessionPepper).update(token).digest('hex');
}
async function passwordHash(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${Buffer.from(derived).toString('hex')}`;
}
async function verifyPassword(password, encoded) {
  const [scheme,saltHex,keyHex] = String(encoded || '').split('$');
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex,'hex');
  const actual = Buffer.from(await scrypt(password,Buffer.from(saltHex,'hex'),expected.length));
  return actual.length === expected.length && crypto.timingSafeEqual(actual,expected);
}
async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) throw Object.assign(new Error('body_too_large'),{status:413});
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch (_) { throw Object.assign(new Error('invalid_json'),{status:400}); }
}
function validPassword(value) {
  return typeof value === 'string' && value.length >= 12 && value.length <= 128;
}
function validPhone(value) {
  return typeof value === 'string' && /^\+[1-9]\d{7,14}$/.test(value);
}
async function rateLimit(scope, subject, max) {
  const digest = crypto.createHash('sha256').update(String(subject || 'unknown')).digest('hex');
  const result = await pool.query(`
    INSERT INTO shipping.rate_limit_counters(scope,subject_hash,window_started_at,request_count)
    VALUES($1,$2,date_trunc('minute',now()),1)
    ON CONFLICT(scope,subject_hash,window_started_at)
    DO UPDATE SET request_count=shipping.rate_limit_counters.request_count+1
    RETURNING request_count
  `,[scope,digest]);
  return result.rows[0].request_count <= max;
}
async function createSession(operator, deviceLabel='') {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now()+14*24*60*60*1000);
  await pool.query(
    'INSERT INTO shipping.operator_sessions(operator_id,token_hash,device_label,expires_at) VALUES($1,$2,$3,$4)',
    [operator.id,tokenDigest(token),String(deviceLabel).slice(0,120),expiresAt]
  );
  return {token,expiresAt:expiresAt.toISOString()};
}
async function authenticate(req) {
  const header = req.headers.authorization || '';
  const match = /^Bearer ([A-Za-z0-9_-]{30,})$/.exec(header);
  if (!match) return null;
  const result = await pool.query(`
    SELECT o.id,o.role,o.display_name,o.phone_e164,o.email,o.status,s.id AS session_id
    FROM shipping.operator_sessions s
    JOIN shipping.operators o ON o.id=s.operator_id
    WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now()
    LIMIT 1
  `,[tokenDigest(match[1])]);
  if (!result.rowCount || result.rows[0].status==='suspended' || result.rows[0].status==='inactive') return null;
  await pool.query('UPDATE shipping.operator_sessions SET last_seen_at=now() WHERE id=$1',[result.rows[0].session_id]);
  return result.rows[0];
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
  try {
    const url = new URL(req.url,'http://shipping.local');
    if (req.method==='GET' && url.pathname==='/healthz') {
      try {
        const result=await pool.query("SELECT current_database() AS database_name, EXISTS(SELECT 1 FROM information_schema.schemata WHERE schema_name='shipping') AS ready");
        return json(res,result.rows[0].ready?200:503,{ok:!!result.rows[0].ready,service:'shipping-api'});
      } catch (_) { return json(res,503,{ok:false,service:'shipping-api',reason:'database_unavailable'}); }
    }

    if (url.pathname.startsWith('/v1/mobility/') || url.pathname.startsWith('/v1/marketplace/') ||
        url.pathname.startsWith('/v1/merchant/') || url.pathname.startsWith('/v1/engineering/') ||
        url.pathname.startsWith('/v1/admin/actors') || url.pathname.startsWith('/v1/admin/commission-')) {
      return json(res,404,{error:'not_found'});
    }

    if (req.method==='POST' && url.pathname==='/v1/auth/register') {
      const ip=req.socket.remoteAddress || 'unknown';
      if (!await rateLimit('register-ip',ip,5)) return json(res,429,{error:'rate_limited'});
      const body=await readBody(req);
      const role=body.role;
      const displayName=String(body.displayName || '').trim();
      const phone=String(body.phoneE164 || '').trim();
      const email=body.email ? String(body.email).trim().toLowerCase() : null;
      if (!['carrier','courier'].includes(role)) return json(res,400,{error:'invalid_role'});
      if (displayName.length<2 || displayName.length>160 || !validPhone(phone) || !validPassword(body.password)) {
        return json(res,400,{error:'invalid_registration_fields',requirements:{phone:'E.164 format',password:'12-128 characters'}});
      }
      if (email && (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return json(res,400,{error:'invalid_email'});
      if (!await rateLimit('register-phone',phone,3)) return json(res,429,{error:'rate_limited'});
      const hash=await passwordHash(body.password);
      try {
        const created=await pool.query(`
          INSERT INTO shipping.operators(role,display_name,phone_e164,email,password_hash,status)
          VALUES($1,$2,$3,$4,$5,'pending')
          RETURNING id,role,display_name,phone_e164,email,status,created_at
        `,[role,displayName,phone,email,hash]);
        const session=await createSession(created.rows[0],body.deviceLabel);
        return json(res,201,{operator:created.rows[0],session,verification:{status:'pending',message:'Account awaits identity and partner-document review before dispatch access.'}});
      } catch (error) {
        if (error.code==='23505') return json(res,409,{error:'account_already_exists'});
        throw error;
      }
    }

    if (req.method==='POST' && url.pathname==='/v1/auth/login') {
      const body=await readBody(req);
      const identifier=String(body.identifier || '').trim().toLowerCase();
      if (identifier.length<3 || identifier.length>254 || typeof body.password!=='string') return json(res,400,{error:'invalid_credentials'});
      if (!await rateLimit('login-ip',req.socket.remoteAddress || 'unknown',10) ||
          !await rateLimit('login-id',identifier,6)) return json(res,429,{error:'rate_limited'});
      const result=await pool.query(`
        SELECT id,role,display_name,phone_e164,email,password_hash,status
        FROM shipping.operators
        WHERE lower(coalesce(email,''))=$1 OR lower(coalesce(phone_e164,''))=$1
        LIMIT 1
      `,[identifier]);
      const operator=result.rows[0];
      if (!operator || !await verifyPassword(body.password,operator.password_hash) ||
          ['suspended','inactive'].includes(operator.status)) {
        return json(res,401,{error:'invalid_credentials'});
      }
      const session=await createSession(operator,body.deviceLabel);
      delete operator.password_hash;
      return json(res,200,{operator,session});
    }

    if (req.method==='POST' && url.pathname==='/v1/shipments') {
      const operator=await authenticate(req);
      if (!operator) return json(res,401,{error:'unauthorized'});
      if (operator.role!=='carrier') return json(res,403,{error:'carrier_only'});
      if (operator.status!=='approved') return json(res,403,{error:'partner_verification_required'});
      const key=String(req.headers['idempotency-key'] || '');
      if (!/^[A-Za-z0-9._:-]{16,128}$/.test(key)) return json(res,400,{error:'idempotency_key_required'});
      const body=await readBody(req);
      const objectFields=['sender','recipient','pickup','destination'];
      if (objectFields.some(field=>!body[field] || typeof body[field]!=='object' || Array.isArray(body[field])) ||
          typeof body.customerSubject!=='string' || !body.customerSubject.trim() ||
          typeof body.customerIssuer!=='string' || !body.customerIssuer.trim() ||
          typeof body.packageDescription!=='string' || body.packageDescription.trim().length<3 ||
          body.packageDescription.length>1000) {
        return json(res,400,{error:'invalid_shipment_payload'});
      }
      const cod=body.codAmount===undefined?0:Number(body.codAmount);
      const fee=body.deliveryFee===undefined?null:Number(body.deliveryFee);
      if (!Number.isFinite(cod) || cod<0 || (fee!==null && (!Number.isFinite(fee)||fee<0))) {
        return json(res,400,{error:'invalid_amount'});
      }
      const requestHash=crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`
          INSERT INTO shipping.idempotency_records(scope,idempotency_key,request_hash)
          VALUES($1,$2,$3) ON CONFLICT(scope,idempotency_key) DO NOTHING
        `,[`shipment-create:${operator.id}`,key,requestHash]);
        const idem=(await client.query(
          'SELECT request_hash,response_body FROM shipping.idempotency_records WHERE scope=$1 AND idempotency_key=$2 FOR UPDATE',
          [`shipment-create:${operator.id}`,key]
        )).rows[0];
        if (idem.request_hash!==requestHash) {
          await client.query('ROLLBACK');
          return json(res,409,{error:'idempotency_key_reused_with_different_payload'});
        }
        if (idem.response_body) {
          await client.query('COMMIT');
          return json(res,200,{...idem.response_body,replayed:true});
        }
        const trackingCode=`MG${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
        const created=(await client.query(`
          INSERT INTO shipping.shipments(
            tracking_code,carrier_id,customer_subject,customer_issuer,sender,recipient,pickup,destination,
            package_description,delivery_fee,cod_amount
          ) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8::jsonb,$9,$10,$11)
          RETURNING id,tracking_code,state,created_at
        `,[trackingCode,operator.id,body.customerSubject.trim(),body.customerIssuer.trim(),
          JSON.stringify(body.sender),JSON.stringify(body.recipient),JSON.stringify(body.pickup),
          JSON.stringify(body.destination),body.packageDescription.trim(),fee,cod])).rows[0];
        await client.query(
          "INSERT INTO shipping.shipment_events(shipment_id,actor_operator_id,event_type,to_state,payload) VALUES($1,$2,'shipment.created','created',$3::jsonb)",
          [created.id,operator.id,JSON.stringify({source:'shipping-api'})]
        );
        await client.query(
          "INSERT INTO shipping.integration_outbox(event_type,payload) VALUES('shipping.shipment.created',$1::jsonb)",
          [JSON.stringify({shipmentId:created.id,trackingCode:created.tracking_code,carrierId:operator.id})]
        );
        const responseBody={shipment:created};
        await client.query(
          'UPDATE shipping.idempotency_records SET response_body=$1::jsonb WHERE scope=$2 AND idempotency_key=$3',
          [JSON.stringify(responseBody),`shipment-create:${operator.id}`,key]
        );
        await client.query('COMMIT');
        return json(res,201,responseBody);
      } catch (error) {
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally { client.release(); }
    }

    if (req.method==='GET' && url.pathname==='/v1/shipments/mine') {
      const operator=await authenticate(req);
      if (!operator) return json(res,401,{error:'unauthorized'});
      const limit=Math.min(100,Math.max(1,Number(url.searchParams.get('limit')||25)));
      const cursor=url.searchParams.get('before');
      const column=operator.role==='carrier'?'carrier_id':'courier_id';
      const result=await pool.query(
        `SELECT id,tracking_code,state,package_description,delivery_fee,cod_amount,created_at,updated_at
         FROM shipping.shipments WHERE ${column}=$1 AND ($2::timestamptz IS NULL OR created_at<$2)
         ORDER BY created_at DESC LIMIT $3`,
        [operator.id,cursor,limit]
      );
      return json(res,200,{shipments:result.rows});
    }

    const shipmentMatch=/^\\/v1\\/shipments\\/([0-9a-f-]{36})$/.exec(url.pathname);
    if (req.method==='GET' && shipmentMatch) {
      const operator=await authenticate(req);
      if (!operator) return json(res,401,{error:'unauthorized'});
      const result=await pool.query(`
        SELECT s.id,s.tracking_code,s.state,s.sender,s.recipient,s.pickup,s.destination,
          s.package_description,s.delivery_fee,s.cod_amount,s.created_at,s.updated_at
        FROM shipping.shipments s
        WHERE s.id=$1 AND (s.carrier_id=$2 OR s.courier_id=$2)
      `,[shipmentMatch[1],operator.id]);
      if (!result.rowCount) return json(res,404,{error:'not_found'});
      const events=await pool.query(
        'SELECT event_type,from_state,to_state,payload,created_at FROM shipping.shipment_events WHERE shipment_id=$1 ORDER BY created_at,id',
        [shipmentMatch[1]]
      );
      return json(res,200,{shipment:result.rows[0],events:events.rows});
    }

    if (req.method==='GET' && url.pathname==='/v1/auth/me') {
      const operator=await authenticate(req);
      if (!operator) return json(res,401,{error:'unauthorized'});
      delete operator.session_id;
      return json(res,200,{operator});
    }

    if (req.method==='POST' && url.pathname==='/v1/auth/logout') {
      const operator=await authenticate(req);
      if (!operator) return json(res,401,{error:'unauthorized'});
      await pool.query('UPDATE shipping.operator_sessions SET revoked_at=now() WHERE id=$1',[operator.session_id]);
      return json(res,200,{ok:true});
    }

    return json(res,404,{error:'not_found'});
  } catch (error) {
    if (error.status) return json(res,error.status,{error:error.message});
    process.stderr.write(`Shipping API request error: ${error.message}\\n`);
    return json(res,500,{error:'internal_error'});
  }
});

server.listen(port,'0.0.0.0',()=>process.stdout.write(`Shipping API listening on port ${port}\\n`));
async function shutdown() {
  server.close(async()=>{await pool.end();process.exit(0);});
  setTimeout(()=>process.exit(1),10000).unref();
}
process.on('SIGTERM',shutdown);
process.on('SIGINT',shutdown);
