'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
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

// The staging plan has a single application service, so supervise the durable
// outbox worker in-process rather than provisioning a second Railway service.
const {processBatch: processOutboxBatch, close: closeOutboxPool} = require('../scripts/outbox-worker');
let outboxRunning = false;
let outboxLastRunAt = null;
let outboxLastError = null;
const outboxTimer = setInterval(async () => {
  if (outboxRunning) return;
  outboxRunning = true;
  try {
    await processOutboxBatch();
    outboxLastRunAt = new Date().toISOString();
    outboxLastError = null;
  } catch (error) {
    outboxLastError = String(error.message || error).slice(0, 300);
    process.stderr.write('Shipping outbox worker error: ' + outboxLastError + '\\n');
  } finally {
    outboxRunning = false;
  }
}, 2000);
outboxTimer.unref();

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
async function readBody(req,maxBytes=16384) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(new Error('body_too_large'),{status:413});
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch (_) { throw Object.assign(new Error('invalid_json'),{status:400}); }
}
async function readRawBody(req,maxBytes=65536) {
  const chunks=[];
  let size=0;
  for await (const chunk of req) {
    size+=chunk.length;
    if (size>maxBytes) throw Object.assign(new Error('body_too_large'),{status:413});
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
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
async function createPartnerUploadToken(operatorId) {
  const token=crypto.randomBytes(32).toString('base64url');
  await pool.query(
    `INSERT INTO shipping.partner_upload_tokens(operator_id,token_hash,expires_at,revoked_at)
     VALUES($1,$2,now()+interval '48 hours',NULL)
     ON CONFLICT(operator_id) DO UPDATE SET token_hash=EXCLUDED.token_hash,
       expires_at=EXCLUDED.expires_at,revoked_at=NULL,created_at=now()`,
    [operatorId,tokenDigest(token)]
  );
  return token;
}
async function privateDocumentDirectory() {
  const configured=process.env.PRIVATE_DOCUMENTS_DIR;
  if (!configured) throw Object.assign(new Error('private_document_storage_not_configured'),{status:503});
  const directory=path.resolve(configured);
  const publicRoot=path.resolve(process.cwd(),'public');
  if (directory===publicRoot || directory.startsWith(publicRoot+path.sep)) {
    throw Object.assign(new Error('private_document_storage_must_be_outside_public_root'),{status:500});
  }
  await fs.mkdir(directory,{recursive:true,mode:0o700});
  return directory;
}
function detectDocumentMime(bytes) {
  if (bytes.length>=5 && bytes.subarray(0,5).toString('ascii')==='%PDF-') return 'application/pdf';
  if (bytes.length>=3 && bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff) return 'image/jpeg';
  if (bytes.length>=8 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  return null;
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

const STAGING_WEB_ORIGIN = 'https://test.elmagdeg.com';
const staticRoot = path.resolve(__dirname, '../public');
const staticMime = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml',
  '.webmanifest':'application/manifest+json; charset=utf-8',
  '.json':'application/json; charset=utf-8', '.png':'image/png',
  '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.ico':'image/x-icon'
};
async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (pathname === '/') {
    res.writeHead(302, {Location:'/shipping-app/', 'Cache-Control':'no-store'});
    res.end();
    return true;
  }
  if (!pathname.startsWith('/shipping-app/')) return false;
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch (_) { return false; }
  const filePath = path.resolve(staticRoot, '.' + decoded);
  if (!filePath.startsWith(path.resolve(staticRoot) + path.sep)) return false;
  try {
    const bytes = await fs.readFile(filePath);
    const type = staticMime[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type':type,
      'Content-Length':bytes.length,
      'Cache-Control': type.startsWith('text/html') ? 'no-store' : 'public, max-age=300'
    });
    if (req.method === 'HEAD') res.end(); else res.end(bytes);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') return false;
    throw error;
  }
}

const server = http.createServer(async (req, res) => {
  const requestOrigin = req.headers.origin;
  if (requestOrigin === STAGING_WEB_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', STAGING_WEB_ORIGIN);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key, X-Application-Upload-Token, X-Customer-Access-Token');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') {
    if (requestOrigin !== STAGING_WEB_ORIGIN) return json(res, 403, {error:'cors_origin_denied'});
    return res.writeHead(204).end();
  }
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
  try {
    const url = new URL(req.url,'http://shipping.local');
    if (await serveStatic(req, res, url.pathname)) return;
    if (req.method==='GET' && url.pathname==='/healthz') {
      try {
        const result=await pool.query("SELECT current_database() AS database_name, EXISTS(SELECT 1 FROM information_schema.schemata WHERE schema_name='shipping') AS ready");
        if (!result.rows[0].ready) return json(res,503,{ok:false,service:'shipping-api'});
        const queue=await pool.query("SELECT count(*) FILTER (WHERE delivered_at IS NULL AND dead_letter_at IS NULL)::int AS pending, count(*) FILTER (WHERE dead_letter_at IS NOT NULL)::int AS dead_letter FROM shipping.integration_outbox");
        return json(res,200,{ok:true,service:'shipping-api',outbox:{supervised:true,lastRunAt:outboxLastRunAt,lastError:outboxLastError,pending:queue.rows[0].pending,deadLetter:queue.rows[0].dead_letter}});
      } catch (_) { return json(res,503,{ok:false,service:'shipping-api',reason:'database_unavailable'}); }
    }

    if (req.method==='POST' && url.pathname==='/v1/integrations/store/events') {
      const keyId=String(req.headers['x-elmagd-key-id']||'');
      const timestamp=String(req.headers['x-elmagd-timestamp']||'');
      const signature=String(req.headers['x-elmagd-signature']||'').replace(/^sha256=/,'');
      if (!/^[A-Za-z0-9._-]{1,64}$/.test(keyId) || !/^\d{10}$/.test(timestamp) || !/^[a-f0-9]{64}$/i.test(signature)) return json(res,401,{error:'store_signature_required'});
      let keyring;
      try { keyring=JSON.parse(required('STORE_WEBHOOK_KEYS_JSON')); } catch (_) { return json(res,503,{error:'store_webhook_not_configured'}); }
      if (!keyring || typeof keyring!=='object' || Array.isArray(keyring) || !Object.hasOwn(keyring,keyId) || typeof keyring[keyId]!=='string' || keyring[keyId].length<32) return json(res,401,{error:'store_signature_invalid'});
      const raw=await readRawBody(req,65536);
      const nowSeconds=Math.floor(Date.now()/1000), sentSeconds=Number(timestamp);
      if (!Number.isSafeInteger(sentSeconds) || Math.abs(nowSeconds-sentSeconds)>300) return json(res,401,{error:'store_signature_expired'});
      const expected=crypto.createHmac('sha256',keyring[keyId]).update(timestamp+'.').update(raw).digest();
      const supplied=Buffer.from(signature,'hex');
      if (supplied.length!==expected.length || !crypto.timingSafeEqual(supplied,expected)) return json(res,401,{error:'store_signature_invalid'});
      if (!await rateLimit('store-webhook-key',keyId,300)) return json(res,429,{error:'rate_limited'});
      let event;
      try { event=JSON.parse(raw.toString('utf8')); } catch (_) { return json(res,400,{error:'invalid_json'}); }
      const issuedAt=event && typeof event.issued_at==='string'?Date.parse(event.issued_at):NaN;
      if (!event || typeof event!=='object' || Array.isArray(event) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(event.event_id||'')) || event.issuer!=='elmagdeg-store' || event.schema_version!==1 || event.event_type!=='store.order.ready_for_shipping' || !Number.isFinite(issuedAt) || Math.abs(Date.now()-issuedAt)>300000 || !event.data || typeof event.data!=='object' || Array.isArray(event.data)) return json(res,400,{error:'invalid_store_event'});
      const data=event.data;
      const storeOrderId=typeof data.store_order_id==='string'?data.store_order_id.trim():'';
      const storeOrderNumber=typeof data.store_order_number==='string'?data.store_order_number.trim().slice(0,120):'';
      const objectFields=['sender','recipient','pickup','destination'];
      if (!storeOrderId || storeOrderId.length>128 || objectFields.some(field=>!data[field] || typeof data[field]!=='object' || Array.isArray(data[field])) || typeof data.package_description!=='string' || data.package_description.trim().length<3 || data.package_description.length>1000) return json(res,400,{error:'invalid_store_order_payload'});
      const codAmount=data.cod_amount===undefined?0:Number(data.cod_amount);
      if (!Number.isFinite(codAmount) || codAmount<0 || codAmount>9999999999) return json(res,400,{error:'invalid_store_order_amount'});
      const defaultCarrierId=String(process.env.STORE_DEFAULT_CARRIER_ID||'');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(defaultCarrierId)) return json(res,503,{error:'store_default_carrier_not_configured'});
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['store-order:'+event.issuer+':'+storeOrderId]);
        const payloadHash=crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
        const eventBodyHash=crypto.createHash('sha256').update(raw).digest('hex');
        const inserted=await client.query(`INSERT INTO shipping.integration_inbox(event_id,issuer,event_type,issued_at,payload,payload_hash) VALUES($1,$2,$3,$4,$5::jsonb,$6) ON CONFLICT(event_id) DO NOTHING RETURNING event_id`,[event.event_id,event.issuer,event.event_type,new Date(issuedAt),raw.toString('utf8'),eventBodyHash]);
        if (!inserted.rowCount) {
          const previous=(await client.query('SELECT issuer,event_type,payload_hash FROM shipping.integration_inbox WHERE event_id=$1 FOR UPDATE',[event.event_id])).rows[0];
          if (!previous || previous.issuer!==event.issuer || previous.event_type!==event.event_type || previous.payload_hash!==eventBodyHash) { await client.query('ROLLBACK'); return json(res,409,{error:'store_event_id_conflict'}); }
        }
        const existing=(await client.query('SELECT store_order_number,shipment_id,sync_status,payload_hash FROM shipping.store_order_links WHERE issuer=$1 AND store_order_id=$2 FOR UPDATE',[event.issuer,storeOrderId])).rows[0];
        if (existing) {
          if (existing.payload_hash!==payloadHash) { await client.query('ROLLBACK'); return json(res,409,{error:'store_order_already_linked_with_different_payload'}); }
          await client.query('UPDATE shipping.store_order_links SET last_event_id=$1,last_synced_at=now() WHERE issuer=$2 AND store_order_id=$3',[event.event_id,event.issuer,storeOrderId]);
          await client.query('COMMIT');
          return json(res,200,{ok:true,replayed:true,shipmentId:existing.shipment_id,syncStatus:existing.sync_status});
        }
        if (!inserted.rowCount) { await client.query('ROLLBACK'); return json(res,409,{error:'store_event_without_order_link'}); }
        const carrier=(await client.query("SELECT id FROM shipping.operators WHERE id=$1 AND role='carrier' AND status='approved'",[defaultCarrierId])).rows[0];
        if (!carrier) { await client.query('ROLLBACK'); return json(res,503,{error:'store_default_carrier_unavailable'}); }
        const trackingCode='MG'+crypto.randomBytes(12).toString('hex').toUpperCase();
        const shipment=(await client.query(`INSERT INTO shipping.shipments(tracking_code,carrier_id,customer_subject,customer_issuer,sender,recipient,pickup,destination,package_description,delivery_fee,cod_amount) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8::jsonb,$9,NULL,$10) RETURNING id,tracking_code,state,created_at`,[trackingCode,carrier.id,'store-order:'+storeOrderId,event.issuer,JSON.stringify(data.sender),JSON.stringify(data.recipient),JSON.stringify(data.pickup),JSON.stringify(data.destination),data.package_description.trim(),codAmount])).rows[0];
        await client.query("INSERT INTO shipping.shipment_events(shipment_id,event_type,to_state,payload) VALUES($1,'shipment.created_from_store_order','created',$2::jsonb)",[shipment.id,JSON.stringify({issuer:event.issuer,storeOrderId,storeOrderNumber})]);
        await client.query("INSERT INTO shipping.store_order_links(issuer,store_order_id,store_order_number,shipment_id,sync_status,last_event_id,payload_hash) VALUES($1,$2,$3,$4,'linked',$5,$6)",[event.issuer,storeOrderId,storeOrderNumber||null,shipment.id,event.event_id,payloadHash]);
        await client.query("INSERT INTO shipping.integration_outbox(event_type,payload) VALUES('shipping.store_order.shipment_created',$1::jsonb)",[JSON.stringify({issuer:event.issuer,storeOrderId,storeOrderNumber,shipmentId:shipment.id,trackingCode:shipment.tracking_code,carrierId:carrier.id})]);
        await client.query('COMMIT');
        return json(res,201,{ok:true,shipment,syncStatus:'linked'});
      } catch(error) { await client.query('ROLLBACK').catch(()=>{}); throw error; } finally { client.release(); }
    }
    if (url.pathname.startsWith('/v1/mobility/') || url.pathname.startsWith('/v1/marketplace/') ||
        url.pathname.startsWith('/v1/merchant/') || url.pathname.startsWith('/v1/engineering/') ||
        url.pathname.startsWith('/v1/admin/actors') || url.pathname.startsWith('/v1/admin/commission-')) {
      return json(res,404,{error:'not_found'});
    }

    if (req.method==='POST' && url.pathname==='/v1/partners/applications') {
      const ip=req.socket.remoteAddress || 'unknown';
      if (!await rateLimit('partner-application-ip',ip,5)) return json(res,429,{error:'rate_limited'});
      const body=await readBody(req);
      const role=body.kind;
      const displayName=typeof body.display_name==='string'?body.display_name.trim():'';
      const phone=typeof body.phone_e164==='string' && body.phone_e164.trim()?body.phone_e164.trim():null;
      const email=typeof body.email==='string' && body.email.trim()?body.email.trim().toLowerCase():null;
      if (!['carrier','courier'].includes(role) || displayName.length<2 || displayName.length>160 ||
          (!phone && !email) || (phone && !validPhone(phone)) || !validPassword(body.password)) {
        return json(res,400,{error:'invalid_application_fields'});
      }
      if (email && (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
        return json(res,400,{error:'invalid_email'});
      }
      if (phone && !await rateLimit('partner-application-phone',phone,3)) return json(res,429,{error:'rate_limited'});
      if (email && !await rateLimit('partner-application-email',email,3)) return json(res,429,{error:'rate_limited'});
      try {
        const hash=await passwordHash(body.password);
        const created=(await pool.query(
          "INSERT INTO shipping.operators(role,display_name,phone_e164,email,password_hash,status) VALUES($1,$2,$3,$4,$5,'pending') RETURNING id,role,display_name,status",
          [role,displayName,phone,email,hash]
        )).rows[0];
        const uploadToken=await createPartnerUploadToken(created.id);
        return json(res,201,{application:{id:created.id,kind:created.role,display_name:created.display_name,status:created.status},upload_token:uploadToken});
      } catch(error) {
        if (error.code==='23505') return json(res,409,{error:'application_already_exists'});
        throw error;
      }
    }

    const partnerUploadTokenMatch=/^\/v1\/partners\/applications\/([0-9a-f-]{36})\/upload-token$/.exec(url.pathname);
    if (req.method==='POST' && partnerUploadTokenMatch) {
      const ip=req.socket.remoteAddress || 'unknown';
      if (!await rateLimit('partner-upload-token-ip',ip,5)) return json(res,429,{error:'rate_limited'});
      const body=await readBody(req);
      const identity=typeof body.identity==='string'?body.identity.trim():'';
      if (!identity || !validPassword(body.password)) return json(res,400,{error:'invalid_resume_credentials'});
      const operator=(await pool.query(
        "SELECT id,role,display_name,password_hash FROM shipping.operators WHERE id=$1 AND status='pending' AND (phone_e164=$2 OR lower(email)=$3)",
        [partnerUploadTokenMatch[1],identity.toLowerCase(),identity.toLowerCase()]
      )).rows[0];
      if (!operator || !await verifyPassword(body.password,operator.password_hash)) {
        return json(res,401,{error:'application_credentials_invalid'});
      }
      const uploadToken=await createPartnerUploadToken(operator.id);
      return json(res,200,{upload_token:uploadToken,kind:operator.role,application_id:operator.id});
    }

    const partnerDocumentsUploadMatch=/^\/v1\/partners\/applications\/([0-9a-f-]{36})\/documents$/.exec(url.pathname);
    if (req.method==='POST' && partnerDocumentsUploadMatch) {
      const uploadToken=String(req.headers['x-application-upload-token']||'');
      if (!/^[A-Za-z0-9_-]{40,60}$/.test(uploadToken)) return json(res,401,{error:'application_upload_token_required'});
      const grant=(await pool.query(
        "SELECT t.operator_id,o.role FROM shipping.partner_upload_tokens t JOIN shipping.operators o ON o.id=t.operator_id WHERE t.operator_id=$1 AND t.token_hash=$2 AND t.revoked_at IS NULL AND t.expires_at>now() AND o.status='pending'",
        [partnerDocumentsUploadMatch[1],tokenDigest(uploadToken)]
      )).rows[0];
      if (!grant) return json(res,401,{error:'application_upload_token_invalid'});
      if (!await rateLimit('partner-document-upload',grant.operator_id,20)) return json(res,429,{error:'rate_limited'});
      const body=await readBody(req,6*1024*1024);
      const carrierTypes=['commercial_register','tax_card','representative_id'];
      const courierTypes=['national_id','driving_license','vehicle_registration'];
      const allowed=grant.role==='carrier'?carrierTypes:courierTypes;
      if (!allowed.includes(body.document_type)) return json(res,400,{error:'document_type_not_allowed'});
      if (typeof body.file_base64!=='string' || body.file_base64.length>Math.ceil(4*1024*1024*4/3)+8 ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(body.file_base64) || body.file_base64.length%4!==0) {
        return json(res,400,{error:'invalid_document_file'});
      }
      const bytes=Buffer.from(body.file_base64,'base64');
      if (!bytes.length || bytes.length>4*1024*1024 || bytes.toString('base64')!==body.file_base64) {
        return json(res,400,{error:'invalid_document_file'});
      }
      const mimeType=detectDocumentMime(bytes);
      const extension=String(body.file_name||'').toLowerCase().split('.').pop();
      const expectedExtension=mimeType==='application/pdf'?'pdf':mimeType==='image/jpeg'?['jpg','jpeg']:mimeType==='image/png'?'png':null;
      if (!mimeType || !(Array.isArray(expectedExtension)?expectedExtension.includes(extension):extension===expectedExtension)) {
        return json(res,400,{error:'document_type_mismatch'});
      }
      const expiresOn=body.expires_on||null;
      if (['driving_license','vehicle_registration'].includes(body.document_type) && !expiresOn) {
        return json(res,400,{error:'document_expiry_required'});
      }
      if (expiresOn) {
        let expiryValid=false;
        if (/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) {
          try {
            expiryValid=(await pool.query('SELECT $1::date>CURRENT_DATE AS valid',[expiresOn])).rows[0].valid===true;
          } catch(error) {
            if (!['22007','22008'].includes(error.code)) throw error;
          }
        }
        if (!expiryValid) return json(res,400,{error:'document_expiry_invalid'});
      }
      const count=(await pool.query('SELECT count(*)::int AS total FROM shipping.partner_documents WHERE operator_id=$1',[grant.operator_id])).rows[0].total;
      if (count>=12) return json(res,409,{error:'document_limit_reached'});
      const directory=await privateDocumentDirectory();
      const storageKey=crypto.randomUUID()+'.private';
      const filePath=path.join(directory,storageKey);
      await fs.writeFile(filePath,bytes,{flag:'wx',mode:0o600});
      try {
        const document=(await pool.query(
          "INSERT INTO shipping.partner_documents(operator_id,document_type,storage_key,mime_type,byte_size,expires_on,review_status) VALUES($1,$2,$3,$4,$5,$6,'pending') RETURNING id,document_type,mime_type,byte_size,expires_on,review_status,created_at",
          [grant.operator_id,body.document_type,storageKey,mimeType,bytes.length,expiresOn]
        )).rows[0];
        return json(res,201,{document});
      } catch(error) {
        await fs.unlink(filePath).catch(()=>{});
        throw error;
      }
    }

    const adminPartnerDocumentsMatch=/^\/v1\/admin\/partners\/([0-9a-f-]{36})\/documents$/.exec(url.pathname);
    if (req.method==='GET' && adminPartnerDocumentsMatch) {
      const admin=await authenticate(req);
      if (!admin) return json(res,401,{error:'unauthorized'});
      if (admin.role!=='shipping_admin' || admin.status!=='approved') return json(res,403,{error:'shipping_admin_required'});
      const result=await pool.query(
        'SELECT id,document_type,mime_type,byte_size,expires_on,review_status,created_at FROM shipping.partner_documents WHERE operator_id=$1 ORDER BY created_at,id',
        [adminPartnerDocumentsMatch[1]]
      );
      return json(res,200,{documents:result.rows});
    }

    const adminPartnerDocumentFileMatch=/^\/v1\/admin\/partners\/([0-9a-f-]{36})\/documents\/([0-9a-f-]{36})\/file$/.exec(url.pathname);
    if (req.method==='GET' && adminPartnerDocumentFileMatch) {
      const admin=await authenticate(req);
      if (!admin) return json(res,401,{error:'unauthorized'});
      if (admin.role!=='shipping_admin' || admin.status!=='approved') return json(res,403,{error:'shipping_admin_required'});
      const result=await pool.query(
        'SELECT storage_key,mime_type,byte_size FROM shipping.partner_documents WHERE id=$1 AND operator_id=$2',
        [adminPartnerDocumentFileMatch[2],adminPartnerDocumentFileMatch[1]]
      );
      if (!result.rowCount) return json(res,404,{error:'document_not_found'});
      const directory=await privateDocumentDirectory();
      const bytes=await fs.readFile(path.join(directory,path.basename(result.rows[0].storage_key)));
      res.writeHead(200,{'Content-Type':result.rows[0].mime_type,'Content-Length':bytes.length,'Content-Disposition':'attachment; filename="shipping-partner-document"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(bytes);
      return;
    }

    const adminPartnerDocumentReviewMatch=/^\/v1\/admin\/partners\/([0-9a-f-]{36})\/documents\/([0-9a-f-]{36})\/review$/.exec(url.pathname);
    if (req.method==='POST' && adminPartnerDocumentReviewMatch) {
      const admin=await authenticate(req);
      if (!admin) return json(res,401,{error:'unauthorized'});
      if (admin.role!=='shipping_admin' || admin.status!=='approved') return json(res,403,{error:'shipping_admin_required'});
      const body=await readBody(req);
      const decision=body.decision;
      const note=typeof body.note==='string'?body.note.trim():'';
      if (!['accepted','rejected'].includes(decision) || note.length<5 || note.length>1000) {
        return json(res,400,{error:'invalid_document_review'});
      }
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        const document=(await client.query(
          'SELECT id,operator_id FROM shipping.partner_documents WHERE id=$1 AND operator_id=$2 FOR UPDATE',
          [adminPartnerDocumentReviewMatch[2],adminPartnerDocumentReviewMatch[1]]
        )).rows[0];
        if (!document) { await client.query('ROLLBACK'); return json(res,404,{error:'document_not_found'}); }
        await client.query('UPDATE shipping.partner_documents SET review_status=$1 WHERE id=$2',[decision,document.id]);
        await client.query(
          'INSERT INTO shipping.partner_document_review_events(document_id,operator_id,reviewer_operator_id,decision,note) VALUES($1,$2,$3,$4,$5)',
          [document.id,document.operator_id,admin.id,decision,note]
        );
        await client.query('COMMIT');
        return json(res,200,{ok:true,documentId:document.id,review_status:decision});
      } catch(error) {
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally { client.release(); }
    }

    if (req.method==='GET' && url.pathname==='/v1/admin/disputes') {
      const admin=await authenticate(req);
      if (!admin) return json(res,401,{error:'unauthorized'});
      if (admin.role!=='shipping_admin' || admin.status!=='approved') return json(res,403,{error:'shipping_admin_required'});
      const status=url.searchParams.get('status') || 'open';
      if (!['open','in_review','resolved','rejected'].includes(status)) return json(res,400,{error:'invalid_dispute_status'});
      const result=await pool.query(
        `SELECT d.id,d.shipment_id,d.category,d.subject,d.description,d.status,d.resolution_note,d.created_at,d.resolved_at,
          s.tracking_code,COALESCE(o.display_name,'عميل') AS opened_by_name,COALESCE(o.role,'customer') AS opened_by_role
         FROM shipping.disputes d
         JOIN shipping.shipments s ON s.id=d.shipment_id
         LEFT JOIN shipping.operators o ON o.id=d.opened_by_operator_id
         WHERE d.status=$1
         ORDER BY d.created_at ASC LIMIT 100`,
        [status]
      );
      return json(res,200,{disputes:result.rows});
    }

    const adminDisputeReviewMatch=/^\/v1\/admin\/disputes\/([0-9a-f-]{36})\/review$/.exec(url.pathname);
    if (req.method==='POST' && adminDisputeReviewMatch) {
      const admin=await authenticate(req);
      if (!admin) return json(res,401,{error:'unauthorized'});
      if (admin.role!=='shipping_admin' || admin.status!=='approved') return json(res,403,{error:'shipping_admin_required'});
      const body=await readBody(req);
      const nextStatus=body.status;
      const note=typeof body.note==='string'?body.note.trim():'';
      if (!['in_review','resolved','rejected'].includes(nextStatus) || note.length<5 || note.length>1000) {
        return json(res,400,{error:'invalid_dispute_review'});
      }
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        const dispute=(await client.query(
          'SELECT id,status FROM shipping.disputes WHERE id=$1 FOR UPDATE',
          [adminDisputeReviewMatch[1]]
        )).rows[0];
        if (!dispute) { await client.query('ROLLBACK'); return json(res,404,{error:'dispute_not_found'}); }
        if (!['open','in_review'].includes(dispute.status)) {
          await client.query('ROLLBACK'); return json(res,409,{error:'dispute_already_closed'});
        }
        if (dispute.status==='in_review' && nextStatus==='in_review') {
          await client.query('ROLLBACK'); return json(res,409,{error:'dispute_already_in_review'});
        }
        const updated=(await client.query(
          `UPDATE shipping.disputes SET status=$1,resolution_note=$2,
             resolved_by=CASE WHEN $1 IN ('resolved','rejected') THEN $3::uuid ELSE NULL END,
             resolved_at=CASE WHEN $1 IN ('resolved','rejected') THEN now() ELSE NULL END
           WHERE id=$4
           RETURNING id,shipment_id,status,resolution_note,resolved_by,resolved_at`,
          [nextStatus,note,admin.id,dispute.id]
        )).rows[0];
        await client.query(
          'INSERT INTO shipping.dispute_events(dispute_id,actor_operator_id,event_type,from_status,to_status,note) VALUES($1,$2,$3,$4,$5,$6)',
          [dispute.id,admin.id,`dispute.${nextStatus}`,dispute.status,nextStatus,note]
        );
        await client.query(
          "INSERT INTO shipping.shipment_events(shipment_id,actor_operator_id,event_type,payload) VALUES($1,$2,'shipment.dispute_reviewed',$3::jsonb)",
          [updated.shipment_id,admin.id,JSON.stringify({disputeId:dispute.id,status:nextStatus})]
        );
        await client.query('COMMIT');
        return json(res,200,{dispute:updated});
      } catch(error) {
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally { client.release(); }
    }

    if (req.method==='GET' && url.pathname==='/v1/admin/partners') {
      const admin=await authenticate(req);
      if (!admin) return json(res,401,{error:'unauthorized'});
      if (admin.role!=='shipping_admin' || admin.status!=='approved') return json(res,403,{error:'shipping_admin_required'});
      const status=url.searchParams.get('status') || 'pending';
      if (!['pending','approved','suspended','inactive'].includes(status)) return json(res,400,{error:'invalid_status'});
      const partners=await pool.query(`
        SELECT o.id,o.role,o.display_name,o.phone_e164,o.email,o.status,o.created_at,
          (SELECT count(*)::int FROM shipping.partner_documents d WHERE d.operator_id=o.id) AS document_count
        FROM shipping.operators o
        WHERE o.role IN ('carrier','courier') AND o.status=$1
        ORDER BY o.created_at ASC LIMIT 100
      `,[status]);
      return json(res,200,{partners:partners.rows});
    }

    const reviewMatch=/^\/v1\/admin\/partners\/([0-9a-f-]{36})\/review$/.exec(url.pathname);
    if (req.method==='POST' && reviewMatch) {
      const admin=await authenticate(req);
      if (!admin) return json(res,401,{error:'unauthorized'});
      if (admin.role!=='shipping_admin' || admin.status!=='approved') return json(res,403,{error:'shipping_admin_required'});
      const body=await readBody(req);
      const decisions={approve:'approved',suspend:'suspended',deactivate:'inactive'};
      const nextStatus=decisions[body.decision];
      if (!nextStatus || reviewMatch[1]===admin.id) return json(res,400,{error:'invalid_review_decision'});
      const note=String(body.note || '').slice(0,1000);
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        const target=(await client.query(
          "SELECT id,status,role FROM shipping.operators WHERE id=$1 AND role IN ('carrier','courier') FOR UPDATE",
          [reviewMatch[1]]
        )).rows[0];
        if (!target) { await client.query('ROLLBACK'); return json(res,404,{error:'partner_not_found'}); }
        if (body.decision==='approve' && target.status!=='pending') {
          await client.query('ROLLBACK'); return json(res,409,{error:'partner_not_pending'});
        }
        if (body.decision==='approve') {
          const requiredTypes=target.role==='carrier'
            ? ['commercial_register','tax_card','representative_id']
            : ['national_id','driving_license','vehicle_registration'];
          const accepted=(await client.query(
            "SELECT DISTINCT document_type FROM shipping.partner_documents WHERE operator_id=$1 AND review_status='accepted' AND (document_type NOT IN ('driving_license','vehicle_registration') OR expires_on>CURRENT_DATE)",
            [target.id]
          )).rows.map(row=>row.document_type);
          const missing=requiredTypes.filter(type=>!accepted.includes(type));
          if (missing.length) {
            await client.query('ROLLBACK');
            return json(res,409,{error:'required_documents_missing',missing});
          }
        }
        await client.query('UPDATE shipping.operators SET status=$1,updated_at=now() WHERE id=$2',[nextStatus,target.id]);
        await client.query('UPDATE shipping.partner_upload_tokens SET revoked_at=now() WHERE operator_id=$1 AND revoked_at IS NULL',[target.id]);
        await client.query(
          'INSERT INTO shipping.partner_review_events(operator_id,reviewer_operator_id,decision,note) VALUES($1,$2,$3,$4)',
          [target.id,admin.id,nextStatus,note]
        );
        await client.query(
          'INSERT INTO shipping.integration_outbox(event_type,payload) VALUES($1,$2::jsonb)',
          [`shipping.partner.${nextStatus}`,JSON.stringify({operatorId:target.id,reviewerId:admin.id})]
        );
        await client.query('COMMIT');
        return json(res,200,{ok:true,operatorId:target.id,status:nextStatus});
      } catch(error) {
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally { client.release(); }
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
      // Accept both the isolated API contract and the existing shipping PWA field names.
      const identifier=String(body.identifier || body.identity || '').trim().toLowerCase();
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
      const session=await createSession(operator,body.deviceLabel || body.device_label || '');
      delete operator.password_hash;
      const actor={
        id:operator.id,
        kind:operator.role,
        state:operator.status,
        display_name:operator.display_name,
        phone_e164:operator.phone_e164,
        email:operator.email
      };
      // Keep the native API response while exposing the legacy PWA aliases during migration.
      return json(res,200,{operator,session,actor,token:session.token});
    }

    const legacyCarrierCreateRoute=req.method==='POST' && url.pathname==='/v1/carrier/shipments';
    if (req.method==='POST' && (url.pathname==='/v1/shipments' || legacyCarrierCreateRoute)) {
      const operator=await authenticate(req);
      if (!operator) return json(res,401,{error:'unauthorized'});
      if (operator.role!=='carrier') return json(res,403,{error:'carrier_only'});
      if (operator.status!=='approved') return json(res,403,{error:'partner_verification_required'});
      const key=String(req.headers['idempotency-key'] || '');
      if (!/^[A-Za-z0-9._:-]{16,128}$/.test(key)) return json(res,400,{error:'idempotency_key_required'});
      const requestBody=await readBody(req);
      // The legacy PWA creates shipments on behalf of the carrier and sends snake_case amounts.
      // Normalize only the observed form contract; do not silently invent missing package details.
      const body=legacyCarrierCreateRoute?{
        customerSubject:`carrier:${operator.id}`,
        customerIssuer:'shipping-api',
        sender:requestBody.sender,
        recipient:requestBody.recipient,
        pickup:requestBody.pickup,
        destination:requestBody.destination,
        packageDescription:requestBody.package_description,
        codAmount:requestBody.cod_amount,
        deliveryFee:requestBody.delivery_fee
      }:requestBody;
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

    const assignMatch=/^\/v1\/shipments\/([0-9a-f-]{36})\/assign$/.exec(url.pathname);
    const legacyAssignRoute=req.method==='POST' && url.pathname==='/v1/carrier/shipments/assign';
    if (req.method==='POST' && (assignMatch || legacyAssignRoute)) {
      const carrier=await authenticate(req);
      if (!carrier) return json(res,401,{error:'unauthorized'});
      if (carrier.role!=='carrier' || carrier.status!=='approved') return json(res,403,{error:'approved_carrier_required'});
      const body=await readBody(req);
      const shipmentId=assignMatch?.[1] || body.shipment_id;
      const courierId=body.courierId || body.courier_id;
      if (typeof shipmentId!=='string' || !/^[0-9a-f-]{36}$/i.test(shipmentId)) return json(res,400,{error:'shipment_id_required'});
      if (typeof courierId!=='string' || !/^[0-9a-f-]{36}$/i.test(courierId)) return json(res,400,{error:'courier_id_required'});
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        const shipment=(await client.query(
          'SELECT id,state,courier_id FROM shipping.shipments WHERE id=$1 AND carrier_id=$2 FOR UPDATE',
          [shipmentId,carrier.id]
        )).rows[0];
        if (!shipment) { await client.query('ROLLBACK'); return json(res,404,{error:'not_found'}); }
        if (shipment.state!=='created' || shipment.courier_id) {
          await client.query('ROLLBACK'); return json(res,409,{error:'shipment_not_assignable'});
        }
        const courier=(await client.query(
          "SELECT id FROM shipping.operators WHERE id=$1 AND role='courier' AND status='approved'",
          [courierId]
        )).rows[0];
        if (!courier) { await client.query('ROLLBACK'); return json(res,404,{error:'eligible_courier_not_found'}); }
        const profile=(await client.query(
          'SELECT available,max_active_shipments FROM shipping.dispatch_profiles WHERE operator_id=$1 FOR UPDATE',
          [courier.id]
        )).rows[0];
        if (!profile || !profile.available) {
          await client.query('ROLLBACK'); return json(res,409,{error:'courier_unavailable'});
        }
        const active=(await client.query(
          "SELECT count(*)::int AS count FROM shipping.shipments WHERE courier_id=$1 AND state IN ('assigned','picked_up','in_transit')",
          [courier.id]
        )).rows[0].count;
        if (active>=profile.max_active_shipments) {
          await client.query('ROLLBACK'); return json(res,409,{error:'courier_capacity_reached'});
        }
        await client.query(
          "UPDATE shipping.shipments SET courier_id=$1,state='assigned',updated_at=now() WHERE id=$2",
          [courier.id,shipment.id]
        );
        await client.query(
          "INSERT INTO shipping.shipment_events(shipment_id,actor_operator_id,event_type,from_state,to_state,payload) VALUES($1,$2,'shipment.courier_assigned','created','assigned',$3::jsonb)",
          [shipment.id,carrier.id,JSON.stringify({courierId:courier.id})]
        );
        await client.query(
          "INSERT INTO shipping.integration_outbox(event_type,payload) VALUES('shipping.shipment.assigned',$1::jsonb)",
          [JSON.stringify({shipmentId:shipment.id,courierId:courier.id,carrierId:carrier.id})]
        );
        await client.query('COMMIT');
        return json(res,200,{ok:true,shipmentId:shipment.id,courierId:courier.id,state:'assigned'});
      } catch (error) {
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally { client.release(); }
    }

    const stateMatch=/^\/v1\/shipments\/([0-9a-f-]{36})\/state$/.exec(url.pathname);
    if (req.method==='POST' && stateMatch) {
      const courier=await authenticate(req);
      if (!courier) return json(res,401,{error:'unauthorized'});
      if (courier.role!=='courier' || courier.status!=='approved') return json(res,403,{error:'approved_courier_required'});
      const body=await readBody(req);
      const allowed=['picked_up','in_transit','delivered','failed','returned'];
      if (!allowed.includes(body.state)) return json(res,400,{error:'invalid_state'});
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        const shipment=(await client.query(
          'SELECT id,state FROM shipping.shipments WHERE id=$1 AND courier_id=$2 FOR UPDATE',
          [stateMatch[1],courier.id]
        )).rows[0];
        if (!shipment) { await client.query('ROLLBACK'); return json(res,404,{error:'not_found'}); }
        await client.query('UPDATE shipping.shipments SET state=$1,updated_at=now() WHERE id=$2',[body.state,shipment.id]);
        await client.query(
          'INSERT INTO shipping.shipment_events(shipment_id,actor_operator_id,event_type,from_state,to_state,payload) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
          [shipment.id,courier.id,`shipment.state.${body.state}`,shipment.state,body.state,JSON.stringify({source:'courier-app'})]
        );
        await client.query(
          'INSERT INTO shipping.integration_outbox(event_type,payload) VALUES($1,$2::jsonb)',
          [`shipping.shipment.${body.state}`,JSON.stringify({shipmentId:shipment.id,courierId:courier.id,state:body.state})]
        );
        if (['delivered','failed','returned','cancelled'].includes(body.state)) {
          await client.query('UPDATE shipping.delivery_locations SET latitude=NULL,longitude=NULL,location_at=NULL,sharing_enabled=false,stopped_at=now() WHERE shipment_id=$1',[shipment.id]);
        }
        await client.query('COMMIT');
        return json(res,200,{ok:true,shipmentId:shipment.id,fromState:shipment.state,state:body.state});
      } catch (error) {
        await client.query('ROLLBACK').catch(()=>{});
        if (error.code==='23514') return json(res,409,{error:'invalid_state_transition'});
        throw error;
      } finally { client.release(); }
    }

    const legacyShipmentStatusMatch=/^\/v1\/carrier\/shipments\/([0-9a-f-]{36})\/status$/.exec(url.pathname);
    if (req.method==='POST' && legacyShipmentStatusMatch) {
      const operator=await authenticate(req);
      if (!operator) return json(res,401,{error:'unauthorized'});
      if (!['carrier','courier'].includes(operator.role) || operator.status!=='approved') {
        return json(res,403,{error:'approved_shipping_partner_required'});
      }
      const body=await readBody(req);
      const allowed=operator.role==='courier'
        ? ['picked_up','in_transit','delivered','failed','returned']
        : ['failed','returned'];
      if (!allowed.includes(body.state)) return json(res,400,{error:'invalid_state_for_role'});
      const ownerColumn=operator.role==='carrier'?'carrier_id':'courier_id';
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        const shipment=(await client.query(
          `SELECT id,state FROM shipping.shipments WHERE id=$1 AND ${ownerColumn}=$2 FOR UPDATE`,
          [legacyShipmentStatusMatch[1],operator.id]
        )).rows[0];
        if (!shipment) { await client.query('ROLLBACK'); return json(res,404,{error:'not_found'}); }
        await client.query('UPDATE shipping.shipments SET state=$1,updated_at=now() WHERE id=$2',[body.state,shipment.id]);
        await client.query(
          'INSERT INTO shipping.shipment_events(shipment_id,actor_operator_id,event_type,from_state,to_state,payload) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
          [shipment.id,operator.id,`shipment.state.${body.state}`,shipment.state,body.state,JSON.stringify({source:'legacy-pwa',role:operator.role})]
        );
        await client.query(
          'INSERT INTO shipping.integration_outbox(event_type,payload) VALUES($1,$2::jsonb)',
          [`shipping.shipment.${body.state}`,JSON.stringify({shipmentId:shipment.id,actorId:operator.id,state:body.state,role:operator.role})]
        );
        if (['delivered','failed','returned','cancelled'].includes(body.state)) {
          await client.query('UPDATE shipping.delivery_locations SET latitude=NULL,longitude=NULL,location_at=NULL,sharing_enabled=false,stopped_at=now() WHERE shipment_id=$1',[shipment.id]);
        }
        await client.query('COMMIT');
        return json(res,200,{ok:true,shipmentId:shipment.id,fromState:shipment.state,state:body.state});
      } catch(error) {
        await client.query('ROLLBACK').catch(()=>{});
        if (error.code==='23514') return json(res,409,{error:'invalid_state_transition'});
        throw error;
      } finally { client.release(); }
    }

    if (req.method==='GET' && url.pathname==='/v1/courier/dispatch-profile') {
      const courier=await authenticate(req);
      if (!courier) return json(res,401,{error:'unauthorized'});
      if (courier.role!=='courier') return json(res,403,{error:'courier_only'});
      const result=await pool.query(
        'SELECT available,service_zones,max_active_shipments,updated_at FROM shipping.dispatch_profiles WHERE operator_id=$1',
        [courier.id]
      );
      return json(res,200,{dispatch:result.rows[0] || {available:false,service_zones:[],max_active_shipments:5}});
    }

    if (req.method==='PATCH' && url.pathname==='/v1/courier/dispatch-profile') {
      const courier=await authenticate(req);
      if (!courier) return json(res,401,{error:'unauthorized'});
      if (courier.role!=='courier' || courier.status!=='approved') return json(res,403,{error:'approved_courier_required'});
      const body=await readBody(req);
      const zones=Array.isArray(body.service_zones)?body.service_zones.map(x=>String(x).trim()).filter(Boolean):[];
      if (zones.length>30 || zones.some(x=>x.length>100) ||
          typeof body.available!=='boolean' ||
          !Number.isInteger(body.max_active_shipments) || body.max_active_shipments<1 || body.max_active_shipments>20) {
        return json(res,400,{error:'invalid_dispatch_profile'});
      }
      const result=await pool.query(`
        INSERT INTO shipping.dispatch_profiles(operator_id,available,service_zones,max_active_shipments,updated_at)
        VALUES($1,$2,$3,$4,now())
        ON CONFLICT(operator_id) DO UPDATE SET available=EXCLUDED.available,
          service_zones=EXCLUDED.service_zones,max_active_shipments=EXCLUDED.max_active_shipments,updated_at=now()
        RETURNING available,service_zones,max_active_shipments,updated_at
      `,[courier.id,body.available,zones,body.max_active_shipments]);
      return json(res,200,{dispatch:result.rows[0]});
    }

    if (req.method==='GET' && url.pathname==='/v1/carrier/couriers/eligible') {
      const carrier=await authenticate(req);
      if (!carrier) return json(res,401,{error:'unauthorized'});
      if (carrier.role!=='carrier' || carrier.status!=='approved') return json(res,403,{error:'approved_carrier_required'});
      const pickup=String(url.searchParams.get('pickup_zone')||'').trim();
      const destination=String(url.searchParams.get('destination_zone')||'').trim();
      if (!pickup || !destination || pickup.length>100 || destination.length>100) return json(res,400,{error:'pickup_and_destination_required'});
      const result=await pool.query(`
        SELECT o.id,o.display_name,o.phone_e164,p.max_active_shipments,
          count(s.id)::int AS active_shipments
        FROM shipping.operators o
        JOIN shipping.dispatch_profiles p ON p.operator_id=o.id AND p.available=true
        LEFT JOIN shipping.shipments s ON s.courier_id=o.id AND s.state IN ('assigned','picked_up','in_transit')
        WHERE o.role='courier' AND o.status='approved'
          AND (cardinality(p.service_zones)=0 OR
               (EXISTS(SELECT 1 FROM unnest(p.service_zones) z WHERE lower(z)=lower($1))
                AND EXISTS(SELECT 1 FROM unnest(p.service_zones) z WHERE lower(z)=lower($2))))
        GROUP BY o.id,o.display_name,o.phone_e164,p.max_active_shipments
        HAVING count(s.id)<p.max_active_shipments
        ORDER BY count(s.id),o.created_at
        LIMIT 100
      `,[pickup,destination]);
      return json(res,200,{couriers:result.rows});
    }

    if (req.method==='POST' && url.pathname==='/v1/customer/quote-requests') {
      const ip=req.socket.remoteAddress || 'unknown';
      if (!await rateLimit('customer-quote-ip',ip,5)) return json(res,429,{error:'rate_limited'});
      const body=await readBody(req);
      const objectFields=['sender','recipient','pickup','destination'];
      if (!body || typeof body!=='object' || Array.isArray(body) ||
          objectFields.some(field=>!body[field] || typeof body[field]!=='object' || Array.isArray(body[field])) ||
          typeof body.packageDescription!=='string' || body.packageDescription.trim().length<3 ||
          body.packageDescription.length>1000) {
        return json(res,400,{error:'invalid_quote_request'});
      }
      const cod=body.codAmount===undefined?0:Number(body.codAmount);
      if (!Number.isFinite(cod) || cod<0 || cod>999999999) return json(res,400,{error:'invalid_cod_amount'});
      const accessToken=crypto.randomBytes(32).toString('base64url');
      const accessHash=tokenDigest(accessToken);
      const client=await pool.connect();
      let created;
      try {
        await client.query('BEGIN');
        created=await client.query(`
          INSERT INTO shipping.quote_requests(
            customer_subject,customer_issuer,customer_access_token_hash,
            sender,recipient,pickup,destination,package_description,cod_amount
          ) VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9)
          RETURNING id,status,expires_at,created_at
        `,[
          `guest:${crypto.randomUUID()}`,'shipping-customer-token',accessHash,
          JSON.stringify(body.sender),JSON.stringify(body.recipient),JSON.stringify(body.pickup),
          JSON.stringify(body.destination),body.packageDescription.trim(),cod
        ]);
        await client.query(
          "INSERT INTO shipping.integration_outbox(event_type,payload) VALUES('shipping.quote_request.created',$1::jsonb)",
          [JSON.stringify({requestId:created.rows[0].id})]
        );
        await client.query('COMMIT');
      } catch(error) {
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally { client.release(); }
      return json(res,201,{request:created.rows[0],customerAccessToken:accessToken,
        accessTokenNotice:'Save this token securely. It is shown once and is required to view and accept offers.'});
    }

    const customerQuoteMatch=/^\/v1\/customer\/quote-requests\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/offers$/.exec(url.pathname);
    if (req.method==='GET' && customerQuoteMatch) {
      const token=String(req.headers['x-customer-access-token']||'');
      if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return json(res,401,{error:'customer_access_required'});
      const request=await pool.query(
        'SELECT id,status,expires_at FROM shipping.quote_requests WHERE id=$1 AND customer_access_token_hash=$2',
        [customerQuoteMatch[1],tokenDigest(token)]
      );
      if (!request.rowCount) return json(res,404,{error:'quote_request_not_found'});
      const offers=await pool.query(`
        SELECT o.id,o.amount,o.note,o.status,o.created_at,c.display_name AS carrier_name
        FROM shipping.quote_offers o
        JOIN shipping.operators c ON c.id=o.carrier_id
        WHERE o.request_id=$1 AND o.status IN ('offered','accepted')
        ORDER BY o.amount ASC,o.created_at ASC
      `,[customerQuoteMatch[1]]);
      return json(res,200,{request:request.rows[0],offers:offers.rows});
    }

    const customerAcceptMatch=/^\/v1\/customer\/quote-requests\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/accept$/.exec(url.pathname);
    if (req.method==='POST' && customerAcceptMatch) {
      const token=String(req.headers['x-customer-access-token']||'');
      if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return json(res,401,{error:'customer_access_required'});
      const body=await readBody(req);
      if (typeof body.offerId!=='string' || !/^[0-9a-f-]{36}$/.test(body.offerId)) {
        return json(res,400,{error:'offer_id_required'});
      }
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        const request=(await client.query(
          'SELECT * FROM shipping.quote_requests WHERE id=$1 AND customer_access_token_hash=$2 FOR UPDATE',
          [customerAcceptMatch[1],tokenDigest(token)]
        )).rows[0];
        if (!request) { await client.query('ROLLBACK'); return json(res,404,{error:'quote_request_not_found'}); }
        if (request.status==='awarded' && request.winning_offer_id===body.offerId && request.shipment_id) {
          const existing=(await client.query(
            'SELECT id,tracking_code,state,created_at FROM shipping.shipments WHERE id=$1',[request.shipment_id]
          )).rows[0];
          await client.query('COMMIT');
          return json(res,200,{shipment:existing,replayed:true});
        }
        if (request.status!=='open' || new Date(request.expires_at)<=new Date()) {
          await client.query('ROLLBACK'); return json(res,409,{error:'quote_request_not_open'});
        }
        const offer=(await client.query(`
          SELECT o.id,o.carrier_id,o.amount,c.status AS carrier_status
          FROM shipping.quote_offers o JOIN shipping.operators c ON c.id=o.carrier_id
          WHERE o.id=$1 AND o.request_id=$2 AND o.status='offered'
          FOR UPDATE OF o
        `,[body.offerId,request.id])).rows[0];
        if (!offer || offer.carrier_status!=='approved') {
          await client.query('ROLLBACK'); return json(res,404,{error:'valid_quote_offer_not_found'});
        }
        const trackingCode=`MG${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
        const shipment=(await client.query(`
          INSERT INTO shipping.shipments(
            tracking_code,carrier_id,customer_subject,customer_issuer,sender,recipient,pickup,destination,
            package_description,delivery_fee,cod_amount
          ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
          RETURNING id,tracking_code,state,created_at
        `,[trackingCode,offer.carrier_id,request.customer_subject,request.customer_issuer,
          JSON.stringify(request.sender),JSON.stringify(request.recipient),JSON.stringify(request.pickup),
          JSON.stringify(request.destination),request.package_description,offer.amount,request.cod_amount])).rows[0];
        await client.query(
          "INSERT INTO shipping.shipment_events(shipment_id,event_type,to_state,payload) VALUES($1,'shipment.created_from_quote','created',$2::jsonb)",
          [shipment.id,JSON.stringify({quoteRequestId:request.id,quoteOfferId:offer.id})]
        );
        await client.query(
          "UPDATE shipping.quote_requests SET status='awarded',winning_offer_id=$1,shipment_id=$2 WHERE id=$3",
          [offer.id,shipment.id,request.id]
        );
        await client.query(
          "UPDATE shipping.quote_offers SET status=CASE WHEN id=$1 THEN 'accepted' ELSE 'declined' END,responded_at=now() WHERE request_id=$2",
          [offer.id,request.id]
        );
        await client.query(
          "INSERT INTO shipping.integration_outbox(event_type,payload) VALUES('shipping.quote.awarded',$1::jsonb)",
          [JSON.stringify({quoteRequestId:request.id,quoteOfferId:offer.id,shipmentId:shipment.id,carrierId:offer.carrier_id})]
        );
        await client.query('COMMIT');
        return json(res,201,{shipment,acceptedOffer:{id:offer.id,amount:offer.amount}});
      } catch(error) {
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally { client.release(); }
    }

    if (req.method==='GET' && url.pathname==='/v1/carrier/shipping-quote-requests') {
      const carrier=await authenticate(req);
      if (!carrier) return json(res,401,{error:'unauthorized'});
      if (carrier.role!=='carrier' || carrier.status!=='approved') return json(res,403,{error:'approved_carrier_required'});
      const result=await pool.query(`
        SELECT r.id,r.pickup,r.destination,r.package_description,r.cod_amount,r.expires_at,r.created_at,
          count(o.id)::int AS offer_count
        FROM shipping.quote_requests r
        LEFT JOIN shipping.quote_offers o ON o.request_id=r.id
        WHERE r.status='open' AND r.expires_at>now()
          AND NOT EXISTS(SELECT 1 FROM shipping.quote_offers own WHERE own.request_id=r.id AND own.carrier_id=$1)
        GROUP BY r.id ORDER BY r.created_at DESC LIMIT 100
      `,[carrier.id]);
      return json(res,200,{requests:result.rows});
    }

    if (req.method==='GET' && url.pathname==='/v1/carrier/shipping-quote-offers/mine') {
      const carrier=await authenticate(req);
      if (!carrier) return json(res,401,{error:'unauthorized'});
      if (carrier.role!=='carrier') return json(res,403,{error:'carrier_only'});
      const result=await pool.query(`
        SELECT o.id,o.request_id,o.amount,o.note,o.status,o.created_at,r.pickup,r.destination,r.expires_at
        FROM shipping.quote_offers o JOIN shipping.quote_requests r ON r.id=o.request_id
        WHERE o.carrier_id=$1 ORDER BY o.created_at DESC LIMIT 100
      `,[carrier.id]);
      return json(res,200,{offers:result.rows});
    }

    const quoteOfferMatch=/^\/v1\/shipping\/quote-requests\/([0-9a-f-]{36})\/offers$/.exec(url.pathname);
    if (req.method==='POST' && quoteOfferMatch) {
      const carrier=await authenticate(req);
      if (!carrier) return json(res,401,{error:'unauthorized'});
      if (carrier.role!=='carrier' || carrier.status!=='approved') return json(res,403,{error:'approved_carrier_required'});
      const body=await readBody(req);
      const amount=Number(body.amount);
      const note=String(body.note||'').trim();
      if (!Number.isFinite(amount) || amount<=0 || note.length>1000) return json(res,400,{error:'invalid_quote_offer'});
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        const request=(await client.query(
          "SELECT id FROM shipping.quote_requests WHERE id=$1 AND status='open' AND expires_at>now() FOR UPDATE",
          [quoteOfferMatch[1]]
        )).rows[0];
        if (!request) { await client.query('ROLLBACK'); return json(res,404,{error:'open_quote_request_not_found'}); }
        const inserted=await client.query(`
          INSERT INTO shipping.quote_offers(request_id,carrier_id,amount,note)
          VALUES($1,$2,$3,$4)
          RETURNING id,request_id,amount,note,status,created_at
        `,[request.id,carrier.id,amount,note]);
        await client.query(
          "INSERT INTO shipping.integration_outbox(event_type,payload) VALUES('shipping.quote_offer.created',$1::jsonb)",
          [JSON.stringify({offerId:inserted.rows[0].id,requestId:request.id,carrierId:carrier.id})]
        );
        await client.query('COMMIT');
        return json(res,201,{offer:inserted.rows[0]});
      } catch(error) {
        await client.query('ROLLBACK').catch(()=>{});
        if (error.code==='23505') return json(res,409,{error:'offer_already_submitted'});
        throw error;
      } finally { client.release(); }
    }

    const shipmentListAliases={
      '/v1/carrier/shipments/mine':'carrier',
      '/v1/courier/shipments/mine':'courier'
    };
    if (req.method==='GET' && (url.pathname==='/v1/shipments/mine' || Object.hasOwn(shipmentListAliases,url.pathname))) {
      const operator=await authenticate(req);
      if (!operator) return json(res,401,{error:'unauthorized'});
      const requiredRole=shipmentListAliases[url.pathname];
      if (requiredRole && operator.role!==requiredRole) return json(res,403,{error:'wrong_account_role'});
      if (!['carrier','courier'].includes(operator.role)) return json(res,403,{error:'shipping_partner_required'});
      const limit=Math.min(100,Math.max(1,Number(url.searchParams.get('limit')||25)));
      const cursor=url.searchParams.get('before');
      const column=operator.role==='carrier'?'carrier_id':'courier_id';
      const result=await pool.query(
        `SELECT s.id,s.tracking_code,s.state,s.sender,s.recipient,s.pickup,s.destination,
          s.package_description,s.delivery_fee,s.cod_amount,s.courier_id,c.display_name AS courier_name,
          s.created_at,s.updated_at
         FROM shipping.shipments s
         LEFT JOIN shipping.operators c ON c.id=s.courier_id
         WHERE s.${column}=$1 AND ($2::timestamptz IS NULL OR s.created_at<$2)
         ORDER BY s.created_at DESC LIMIT $3`,
        [operator.id,cursor,limit]
      );
      return json(res,200,{shipments:result.rows});
    }

    if (req.method==='GET' && url.pathname==='/v1/shipping/notifications') {
      const operator=await authenticate(req);
      if (!operator) return json(res,401,{error:'unauthorized'});
      const limit=Math.min(100,Math.max(1,Number(url.searchParams.get('limit')||25)));
      const unreadOnly=url.searchParams.get('unread')==='true';
      const before=url.searchParams.get('before');
      const [result,unread]=await Promise.all([
        pool.query(
          `SELECT id,event_id,event_type,payload,created_at,read_at
           FROM shipping.notifications
           WHERE operator_id=$1 AND ($2::boolean=false OR read_at IS NULL)
             AND ($3::timestamptz IS NULL OR created_at<$3)
           ORDER BY created_at DESC,id DESC LIMIT $4`,
          [operator.id,unreadOnly,before,limit]
        ),
        pool.query('SELECT count(*)::int AS count FROM shipping.notifications WHERE operator_id=$1 AND read_at IS NULL',[operator.id])
      ]);
      return json(res,200,{notifications:result.rows,unreadCount:unread.rows[0].count});
    }

    const notificationReadMatch=new RegExp('^/v1/shipping/notifications/([0-9a-f-]{36})/read' + '$').exec(url.pathname);
    if (req.method==='PATCH' && notificationReadMatch) {
      const operator=await authenticate(req);
      if (!operator) return json(res,401,{error:'unauthorized'});
      const updated=await pool.query(
        'UPDATE shipping.notifications SET read_at=COALESCE(read_at,now()) WHERE id=$1 AND operator_id=$2 RETURNING id,read_at',
        [notificationReadMatch[1],operator.id]
      );
      if (!updated.rowCount) return json(res,404,{error:'notification_not_found'});
      return json(res,200,{notification:updated.rows[0]});
    }

    const publicTrackingMatch=/^\/v1\/tracking\/(MG[A-F0-9]{24})$/.exec(url.pathname);
    if (req.method==='GET' && publicTrackingMatch) {
      const result=await pool.query(
        'SELECT id,tracking_code,state,created_at,updated_at FROM shipping.shipments WHERE tracking_code=$1',
        [publicTrackingMatch[1]]
      );
      if (!result.rowCount) return json(res,404,{error:'tracking_not_found'});
      const events=await pool.query(
        "SELECT event_type,to_state,created_at FROM shipping.shipment_events WHERE shipment_id=$1 AND event_type NOT LIKE '%location%' ORDER BY created_at,id",
        [result.rows[0].id]
      );
      return json(res,200,{tracking:{
        tracking_code:result.rows[0].tracking_code,state:result.rows[0].state,
        created_at:result.rows[0].created_at,updated_at:result.rows[0].updated_at,
        events:events.rows
      }});
    }

    const courierLocationMatch=/^\/v1\/courier\/shipments\/([0-9a-f-]{36})\/location$/.exec(url.pathname);
    const courierLocationStopMatch=/^\/v1\/courier\/shipments\/([0-9a-f-]{36})\/location\/stop$/.exec(url.pathname);
    if ((req.method==='POST' && courierLocationMatch) || (req.method==='POST' && courierLocationStopMatch)) {
      const courier=await authenticate(req);
      if (!courier) return json(res,401,{error:'unauthorized'});
      if (courier.role!=='courier' || courier.status!=='approved') return json(res,403,{error:'approved_courier_required'});
      const shipmentId=(courierLocationMatch||courierLocationStopMatch)[1];
      const stopping=!!courierLocationStopMatch;
      const body=stopping?{}:await readBody(req);
      const latitude=Number(body.latitude), longitude=Number(body.longitude);
      if (!stopping && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
          !Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
        return json(res,400,{error:'invalid_coordinates'});
      }
      if (!await rateLimit(stopping?'courier-location-stop':'courier-location-update',courier.id,stopping?20:30)) {
        return json(res,429,{error:'rate_limited'});
      }
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        const shipment=(await client.query(
          "SELECT id,state FROM shipping.shipments WHERE id=$1 AND courier_id=$2 FOR UPDATE",
          [shipmentId,courier.id]
        )).rows[0];
        if (!shipment) { await client.query('ROLLBACK'); return json(res,404,{error:'shipment_not_found'}); }
        if (stopping) {
          const prior=(await client.query(
            'SELECT sharing_enabled FROM shipping.delivery_locations WHERE shipment_id=$1 AND courier_id=$2 FOR UPDATE',
            [shipmentId,courier.id]
          )).rows[0];
          await client.query(
            "INSERT INTO shipping.delivery_locations(shipment_id,courier_id,sharing_enabled,stopped_at) VALUES($1,$2,false,now()) ON CONFLICT(shipment_id) DO UPDATE SET courier_id=EXCLUDED.courier_id,latitude=NULL,longitude=NULL,location_at=NULL,sharing_enabled=false,consented_at=NULL,stopped_at=now()",
            [shipmentId,courier.id]
          );
          if (prior?.sharing_enabled) {
            await client.query(
              "INSERT INTO shipping.shipment_events(shipment_id,actor_operator_id,event_type,payload) VALUES($1,$2,'shipment.location_stopped','{}'::jsonb)",
              [shipmentId,courier.id]
            );
          }
          await client.query('COMMIT');
          return json(res,200,{ok:true,sharing_enabled:false});
        }
        if (!['assigned','picked_up','in_transit'].includes(shipment.state)) {
          await client.query('ROLLBACK'); return json(res,409,{error:'location_sharing_not_allowed_for_state'});
        }
        const prior=(await client.query(
          'SELECT sharing_enabled FROM shipping.delivery_locations WHERE shipment_id=$1 AND courier_id=$2 FOR UPDATE',
          [shipmentId,courier.id]
        )).rows[0];
        await client.query(
          "INSERT INTO shipping.delivery_locations(shipment_id,courier_id,latitude,longitude,location_at,sharing_enabled,consented_at,stopped_at) VALUES($1,$2,$3,$4,now(),true,now(),NULL) ON CONFLICT(shipment_id) DO UPDATE SET courier_id=EXCLUDED.courier_id,latitude=EXCLUDED.latitude,longitude=EXCLUDED.longitude,location_at=now(),sharing_enabled=true,consented_at=CASE WHEN shipping.delivery_locations.courier_id IS DISTINCT FROM EXCLUDED.courier_id THEN now() ELSE COALESCE(shipping.delivery_locations.consented_at,now()) END,stopped_at=NULL",
          [shipmentId,courier.id,latitude,longitude]
        );
        if (!prior?.sharing_enabled) {
          await client.query(
            "INSERT INTO shipping.shipment_events(shipment_id,actor_operator_id,event_type,payload) VALUES($1,$2,'shipment.location_sharing_started','{}'::jsonb)",
            [shipmentId,courier.id]
          );
        }
        await client.query('COMMIT');
        return json(res,200,{ok:true,sharing_enabled:true});
      } catch(error) {
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally { client.release(); }
    }

    const shipmentLocationMatch=/^\/v1\/shipping\/shipments\/([0-9a-f-]{36})\/location$/.exec(url.pathname);
    if (req.method==='GET' && shipmentLocationMatch) {
      const operator=await authenticate(req);
      if (!operator) return json(res,401,{error:'unauthorized'});
      if (!['carrier','courier'].includes(operator.role)) return json(res,403,{error:'shipping_partner_required'});
      const ownerColumn=operator.role==='carrier'?'s.carrier_id':'s.courier_id';
      const result=await pool.query(
        'SELECT l.latitude,l.longitude,l.location_at,l.sharing_enabled FROM shipping.shipments s LEFT JOIN shipping.delivery_locations l ON l.shipment_id=s.id AND l.courier_id=s.courier_id WHERE s.id=$1 AND '+ownerColumn+'=$2',
        [shipmentLocationMatch[1],operator.id]
      );
      if (!result.rowCount) return json(res,404,{error:'shipment_not_found'});
      const location=result.rows[0];
      const fresh=location.sharing_enabled && location.location_at &&
        Date.now()-new Date(location.location_at).getTime() <= 120000;
      return json(res,200,{sharing_enabled:!!location.sharing_enabled,
        location:fresh?{latitude:Number(location.latitude),longitude:Number(location.longitude),updated_at:location.location_at}:null});
    }

    const customerQuoteDisputesMatch=/^\/v1\/customer\/quote-requests\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/disputes$/.exec(url.pathname);
    if ((req.method==='POST' || req.method==='GET') && customerQuoteDisputesMatch) {
      const accessToken=String(req.headers['x-customer-access-token']||'');
      if (!/^[A-Za-z0-9_-]{40,60}$/.test(accessToken)) return json(res,401,{error:'customer_access_required'});
      const ip=req.socket.remoteAddress || 'unknown';
      if (req.method==='POST' && !await rateLimit('customer-dispute-ip',ip,5)) return json(res,429,{error:'rate_limited'});
      const client=req.method==='POST'?await pool.connect():null;
      try {
        if (client) await client.query('BEGIN');
        const requestQuery=client?client.query.bind(client):pool.query.bind(pool);
        const lockSuffix=client?' FOR UPDATE':'';
        const request=(await requestQuery(
          'SELECT q.id,q.customer_subject,q.status,q.shipment_id FROM shipping.quote_requests q WHERE q.id=$1 AND q.customer_access_token_hash=$2'+lockSuffix,
          [customerQuoteDisputesMatch[1],tokenDigest(accessToken)]
        )).rows[0];
        if (!request || request.status!=='awarded' || !request.shipment_id) {
          if (client) await client.query('ROLLBACK');
          return json(res,404,{error:'customer_shipment_not_found'});
        }
        if (req.method==='GET') {
          const disputes=await pool.query(
            'SELECT id,category,subject,description,status,resolution_note,created_at,resolved_at FROM shipping.disputes WHERE shipment_id=$1 AND customer_subject=$2 ORDER BY created_at DESC',
            [request.shipment_id,request.customer_subject]
          );
          return json(res,200,{disputes:disputes.rows});
        }
        const body=await readBody(req);
        const category=String(body.category||'');
        const subject=typeof body.subject==='string'?body.subject.trim():'';
        const description=typeof body.description==='string'?body.description.trim():'';
        if (!['delay','damage','missing_item','payment','conduct','other'].includes(category) ||
            subject.length<5 || subject.length>160 || description.length<10 || description.length>4000) {
          await client.query('ROLLBACK');
          return json(res,400,{error:'invalid_dispute'});
        }
        const existing=await client.query(
          "SELECT id FROM shipping.disputes WHERE shipment_id=$1 AND customer_subject=$2 AND status IN ('open','in_review') LIMIT 1",
          [request.shipment_id,request.customer_subject]
        );
        if (existing.rowCount) {
          await client.query('ROLLBACK');
          return json(res,409,{error:'customer_dispute_already_open'});
        }
        const created=(await client.query(
          'INSERT INTO shipping.disputes(shipment_id,customer_subject,category,subject,description) VALUES($1,$2,$3,$4,$5) RETURNING id,shipment_id,category,subject,description,status,created_at',
          [request.shipment_id,request.customer_subject,category,subject,description]
        )).rows[0];
        await client.query(
          "INSERT INTO shipping.dispute_events(dispute_id,event_type,to_status,note) VALUES($1,'dispute.opened','open',$2)",
          [created.id,subject]
        );
        await client.query(
          "INSERT INTO shipping.shipment_events(shipment_id,event_type,payload) VALUES($1,'shipment.dispute_opened',$2::jsonb)",
          [request.shipment_id,JSON.stringify({disputeId:created.id,category,source:'customer'})]
        );
        await client.query('COMMIT');
        return json(res,201,{dispute:created});
      } catch(error) {
        if (client) await client.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally { if (client) client.release(); }
    }

    const shipmentDisputesMatch=/^\/v1\/shipping\/shipments\/([0-9a-f-]{36})\/disputes$/.exec(url.pathname);
    if (req.method==='POST' && shipmentDisputesMatch) {
      const operator=await authenticate(req);
      if (!operator) return json(res,401,{error:'unauthorized'});
      if (!['carrier','courier'].includes(operator.role) || operator.status!=='approved') {
        return json(res,403,{error:'approved_shipping_partner_required'});
      }
      const body=await readBody(req);
      const category=String(body.category||'');
      const subject=typeof body.subject==='string'?body.subject.trim():'';
      const description=typeof body.description==='string'?body.description.trim():'';
      if (!['delay','damage','missing_item','payment','conduct','other'].includes(category) ||
          subject.length<5 || subject.length>160 || description.length<10 || description.length>4000) {
        return json(res,400,{error:'invalid_dispute'});
      }
      const ownerColumn=operator.role==='carrier'?'carrier_id':'courier_id';
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        const shipment=(await client.query(
          'SELECT id FROM shipping.shipments WHERE id=$1 AND '+ownerColumn+'=$2 FOR UPDATE',
          [shipmentDisputesMatch[1],operator.id]
        )).rows[0];
        if (!shipment) { await client.query('ROLLBACK'); return json(res,404,{error:'shipment_not_found'}); }
        const created=(await client.query(
          "INSERT INTO shipping.disputes(shipment_id,opened_by_operator_id,category,subject,description) VALUES($1,$2,$3,$4,$5) RETURNING id,shipment_id,category,subject,description,status,created_at",
          [shipment.id,operator.id,category,subject,description]
        )).rows[0];
        await client.query(
          "INSERT INTO shipping.dispute_events(dispute_id,actor_operator_id,event_type,to_status,note) VALUES($1,$2,'dispute.opened','open',$3)",
          [created.id,operator.id,subject]
        );
        await client.query(
          "INSERT INTO shipping.shipment_events(shipment_id,actor_operator_id,event_type,payload) VALUES($1,$2,'shipment.dispute_opened',$3::jsonb)",
          [shipment.id,operator.id,JSON.stringify({disputeId:created.id,category})]
        );
        await client.query('COMMIT');
        return json(res,201,{dispute:created});
      } catch(error) {
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally { client.release(); }
    }

    const shipmentMatch=/^\/v1\/shipments\/([0-9a-f-]{36})$/.exec(url.pathname);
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

    if (req.method==='GET' && url.pathname==='/v1/auth/sessions') {
      const operator=await authenticate(req);
      if (!operator) return json(res,401,{error:'unauthorized'});
      const result=await pool.query(`
        SELECT id,device_label,created_at,last_seen_at,expires_at,(id=$2) AS current
        FROM shipping.operator_sessions
        WHERE operator_id=$1 AND revoked_at IS NULL AND expires_at>now()
        ORDER BY last_seen_at DESC LIMIT 50
      `,[operator.id,operator.session_id]);
      return json(res,200,{sessions:result.rows});
    }

    const revokeSessionMatch=/^\/v1\/auth\/sessions\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/revoke$/.exec(url.pathname);
    if (req.method==='POST' && revokeSessionMatch) {
      const operator=await authenticate(req);
      if (!operator) return json(res,401,{error:'unauthorized'});
      if (revokeSessionMatch[1]===operator.session_id) return json(res,409,{error:'cannot_revoke_current_session'});
      const revoked=await pool.query(`
        UPDATE shipping.operator_sessions SET revoked_at=now()
        WHERE id=$1 AND operator_id=$2 AND revoked_at IS NULL AND expires_at>now()
        RETURNING id
      `,[revokeSessionMatch[1],operator.id]);
      if (!revoked.rowCount) return json(res,404,{error:'session_not_found'});
      return json(res,200,{ok:true,sessionId:revoked.rows[0].id});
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
  clearInterval(outboxTimer);
  server.close(async()=>{await closeOutboxPool();await pool.end();process.exit(0);});
  setTimeout(()=>process.exit(1),10000).unref();
}
process.on('SIGTERM',shutdown);
process.on('SIGINT',shutdown);
