'use strict';
const http = require('node:http');
const fs = require('node:fs');
const pathModule = require('node:path');
const crypto = require('node:crypto');
const {Pool} = require('pg');
const {hashPassword, verifyPassword, signToken, verifyToken} = require('./security');
const {enforceRateLimit: applyRateLimit} = require('./rate-limit');
const {databaseSslConfig} = require('./database-config');
const required = ['DATABASE_URL','JWT_SECRET'];
for (const key of required) if (!process.env[key]) { console.error(`Missing ${key}`); process.exit(1); }
if (process.env.JWT_SECRET.length < 32) { console.error('JWT_SECRET must contain at least 32 characters'); process.exit(1); }
const pool = new Pool({connectionString:process.env.DATABASE_URL, ssl:databaseSslConfig(process.env.DATABASE_URL, process.env.PGSSLMODE), max:10, connectionTimeoutMillis:5000, idleTimeoutMillis:30000});
const PORT = Number(process.env.PORT || 8080);
const json = (res,status,data) => { const body=JSON.stringify(data); res.writeHead(status,{'content-type':'application/json; charset=utf-8','content-length':Buffer.byteLength(body),'cache-control':'no-store','x-content-type-options':'nosniff'}); res.end(body); };
async function body(req) { const chunks=[];let size=0;for await(const chunk of req){const part=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=part.length;if(size>65536)throw Object.assign(new Error('body_too_large'),{status:413});chunks.push(part);}const raw=Buffer.concat(chunks).toString('utf8');let parsed;try{parsed=raw?JSON.parse(raw):{};}catch{throw Object.assign(new Error('invalid_json'),{status:400});}if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Object.assign(new Error('json_object_required'),{status:400});return parsed; }
const clean = s => typeof s==='string' ? s.trim() : '';
function auth(req) { const h=req.headers.authorization||''; if(!h.startsWith('Bearer ')) return null; return verifyToken(h.slice(7),process.env.JWT_SECRET); }
async function needAuth(req,res,kinds) { const token=auth(req); if(!token) {json(res,401,{error:'authentication_required'});return null;} const q=await pool.query('SELECT id,kind,display_name,phone_e164,email,state,token_version FROM actors WHERE id=$1',[token.sub]); const actor=q.rows[0]; if(!actor || actor.kind!==token.kind || actor.token_version!==token.ver) {json(res,401,{error:'invalid_session'});return null;} const allowed=actor.kind==='customer' ? actor.state==='active' : actor.state==='approved'; if(!allowed) {json(res,403,{error:actor.state==='pending'?'account_not_approved':'account_inactive'});return null;} if(kinds && !kinds.includes(actor.kind)) {json(res,403,{error:'forbidden'});return null;} return {...actor,sub:actor.id}; }
async function needPendingCaptainAuth(req,res) {
  const token=auth(req);
  if(!token){json(res,401,{error:'authentication_required'});return null;}
  const q=await pool.query('SELECT id,kind,display_name,state,token_version FROM actors WHERE id=$1',[token.sub]);
  const actor=q.rows[0];
  if(!actor||actor.kind!=='captain'||actor.kind!==token.kind||actor.token_version!==token.ver){json(res,401,{error:'invalid_session'});return null;}
  if(actor.state!=='pending'){json(res,403,{error:actor.state==='approved'?'captain_document_upload_not_available':'account_inactive'});return null;}
  return {...actor,sub:actor.id};
}
async function captainDocumentsAvailable(){
  if(process.env.CAPTAIN_DOCUMENTS_ENABLED!=='1')return false;
  try{
    require('./document-storage').loadConfig();
    const q=await pool.query("SELECT to_regclass('public.partner_documents') AS table_name");
    return Boolean(q.rows[0]?.table_name);
  }catch{return false;}
}
async function requireCaptainDocuments(res){
  if(await captainDocumentsAvailable())return true;
  json(res,503,{error:'captain_documents_not_configured'});
  return false;
}
let captainDocumentStorageInstance;
function captainDocumentStorage(){
  if(!captainDocumentStorageInstance){
    const {createDocumentStorage}=require('./document-storage');
    captainDocumentStorageInstance=createDocumentStorage();
  }
  return captainDocumentStorageInstance;
}

async function enforceRateLimit(req,res,scope,max,windowMs){return applyRateLimit({pool,req,res,json},scope,max,windowMs);}

async function withTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}
async function accrueCommissionSafely(client, serviceCode, recordId) {
  await client.query('SAVEPOINT commission_accrual');
  try {
    const result = await client.query('SELECT (accrue_service_commission($1,$2)).*', [serviceCode, recordId]);
    await client.query('RELEASE SAVEPOINT commission_accrual');
    return result.rows[0] || null;
  } catch (error) {
    if (!['commission_rate_not_configured', 'source_record_not_completed'].includes(error.message)) throw error;
    await client.query('ROLLBACK TO SAVEPOINT commission_accrual');
    await client.query('RELEASE SAVEPOINT commission_accrual');
    return null;
  }
}



let mobilityGeocodeQueue=Promise.resolve(),mobilityGeocodeLastRequestAt=0;
async function mobilityGeocode(query){
  const task=mobilityGeocodeQueue.then(async()=>{
    const wait=Math.max(0,1000-(Date.now()-mobilityGeocodeLastRequestAt));
    if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
    mobilityGeocodeLastRequestAt=Date.now();
    const target=new URL('https://nominatim.openstreetmap.org/search');
    target.searchParams.set('format','jsonv2');target.searchParams.set('limit','5');target.searchParams.set('countrycodes','eg');target.searchParams.set('accept-language','ar');target.searchParams.set('q',query);
    let response;try{response=await fetch(target,{headers:{accept:'application/json','user-agent':'ElmagdegPlatform/1.0 (address search)'},signal:AbortSignal.timeout(8000)});}catch{throw Object.assign(new Error('geocoding_provider_unavailable'),{status:503});}
    if(!response.ok)throw Object.assign(new Error('geocoding_provider_unavailable'),{status:503});
    let rows;try{rows=await response.json();}catch{throw Object.assign(new Error('geocoding_provider_invalid_response'),{status:503});}
    return (Array.isArray(rows)?rows:[]).slice(0,5).map(x=>({latitude:Number(x.lat),longitude:Number(x.lon),display_name:String(x.display_name||'')})).filter(x=>Number.isFinite(x.latitude)&&x.latitude>=-90&&x.latitude<=90&&Number.isFinite(x.longitude)&&x.longitude>=-180&&x.longitude<=180&&x.display_name);
  });
  mobilityGeocodeQueue=task.then(()=>undefined,()=>undefined);
  return task;
}

async function mobilityRouteQuote(pickup,destination) {
  const base=process.env.OSRM_BASE_URL;
  if(!base)throw Object.assign(new Error('routing_provider_not_configured'),{status:503});
  const rawCoordinates=[pickup?.latitude,pickup?.longitude,destination?.latitude,destination?.longitude];
  if(rawCoordinates.some(v=>v===null||v===undefined||String(v).trim()===''))throw Object.assign(new Error('valid_route_coordinates_required'),{status:400});
  const coordinates=rawCoordinates.map(Number);
  const [pickupLat,pickupLng,destinationLat,destinationLng]=coordinates;
  if(!coordinates.every(Number.isFinite)||pickupLat < -90||pickupLat > 90||destinationLat < -90||destinationLat > 90||pickupLng < -180||pickupLng > 180||destinationLng < -180||destinationLng > 180)
    throw Object.assign(new Error('valid_route_coordinates_required'),{status:400});
  let baseUrl;
  try{baseUrl=new URL(base);}catch{throw Object.assign(new Error('routing_provider_configuration_invalid'),{status:503});}
  if(!['https:','http:'].includes(baseUrl.protocol)||baseUrl.username||baseUrl.password||baseUrl.search||baseUrl.hash||(baseUrl.protocol==='http:'&&!['localhost','127.0.0.1','::1'].includes(baseUrl.hostname)))
    throw Object.assign(new Error('routing_provider_configuration_invalid'),{status:503});
  baseUrl.pathname=baseUrl.pathname.replace(/\/$/,'');
  const routeUrl=new URL(`${baseUrl.toString().replace(/\/$/,'')}/route/v1/driving/${pickupLng},${pickupLat};${destinationLng},${destinationLat}?overview=full&geometries=geojson&alternatives=false&steps=false`);
  let response;
  try{response=await fetch(routeUrl,{headers:{accept:'application/json'},signal:AbortSignal.timeout(8000)});}
  catch{throw Object.assign(new Error('routing_provider_unavailable'),{status:503});}
  if(!response.ok)throw Object.assign(new Error('routing_provider_unavailable'),{status:503});
  let data;try{data=await response.json();}catch{throw Object.assign(new Error('routing_provider_invalid_response'),{status:503});}
  const route=data?.code==='Ok'&&Array.isArray(data.routes)?data.routes[0]:null;
  const distance=Number(route?.distance),duration=Number(route?.duration);
  if(!Number.isFinite(distance)||distance<=0||!Number.isFinite(duration)||duration<=0)
    throw Object.assign(new Error('route_not_found'),{status:422});
  const setting=await pool.query('SELECT base_fare,per_km,per_minute,minimum_fare,currency,updated_at FROM mobility_fare_settings WHERE id=1');
  if(!setting.rowCount)throw Object.assign(new Error('mobility_fare_settings_not_configured'),{status:503});
  const p=setting.rows[0];
  const raw=Number(p.base_fare)+(distance/1000)*Number(p.per_km)+(duration/60)*Number(p.per_minute);
  const fare=Math.round(Math.max(Number(p.minimum_fare),raw)*100)/100;
  const candidateGeometry=route?.geometry;const geometry=candidateGeometry?.type==='LineString'&&Array.isArray(candidateGeometry.coordinates)&&candidateGeometry.coordinates.length>=2&&!candidateGeometry.coordinates.some(pair=>!Array.isArray(pair)||pair.length<2||!pair.slice(0,2).every(Number.isFinite))?candidateGeometry:null;
  return {distance_meters:Math.round(distance),duration_seconds:Math.round(duration),fare_amount:fare,currency:p.currency,pricing_updated_at:p.updated_at,route_geometry:geometry};
}


function pickupCodeKey(){return crypto.createHash('sha256').update(process.env.JWT_SECRET).digest();}
function protectPickupCode(tripId,code){
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',pickupCodeKey(),iv);
  cipher.setAAD(Buffer.from(tripId));
  const ciphertext=Buffer.concat([cipher.update(code,'utf8'),cipher.final()]);
  const hash=crypto.createHmac('sha256',process.env.JWT_SECRET).update(`${tripId}:${code}`).digest('hex');
  return {hash,ciphertext:ciphertext.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64')};
}
function revealPickupCode(tripId,row){
  const decipher=crypto.createDecipheriv('aes-256-gcm',pickupCodeKey(),Buffer.from(row.pickup_code_iv,'base64'));
  decipher.setAAD(Buffer.from(tripId));decipher.setAuthTag(Buffer.from(row.pickup_code_tag,'base64'));
  return Buffer.concat([decipher.update(Buffer.from(row.pickup_code_ciphertext,'base64')),decipher.final()]).toString('utf8');
}
function verifyPickupCode(tripId,code,expected){
  const actual=crypto.createHmac('sha256',process.env.JWT_SECRET).update(`${tripId}:${code}`).digest();
  let stored;try{stored=Buffer.from(expected,'hex');}catch{return false;}
  return stored.length===actual.length&&crypto.timingSafeEqual(stored,actual);
}

async function withIdempotency(client, actorId, key, payload, work) {
  if(!key || key.length<8 || key.length>200) throw Object.assign(new Error('idempotency_key_required'),{status:400});
  const hash=crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const ins=await client.query(`INSERT INTO idempotency_keys(actor_id,idempotency_key,request_hash) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING actor_id`,[actorId,key,hash]);
  if(!ins.rowCount){const old=await client.query(`SELECT request_hash,response_body FROM idempotency_keys WHERE actor_id=$1 AND idempotency_key=$2 FOR UPDATE`,[actorId,key]); if(old.rows[0].request_hash!==hash) throw Object.assign(new Error('idempotency_payload_conflict'),{status:409}); if(old.rows[0].response_body) return old.rows[0].response_body; throw Object.assign(new Error('request_in_progress'),{status:409});}
  const result=await work(); await client.query(`UPDATE idempotency_keys SET response_body=$3 WHERE actor_id=$1 AND idempotency_key=$2`,[actorId,key,result]); return result;
}
async function route(req,res) {
  const url=new URL(req.url,'http://localhost'); const path=url.pathname; const method=req.method;
  res.setHeader('referrer-policy','strict-origin-when-cross-origin');res.setHeader('cross-origin-resource-policy','same-origin');res.setHeader('cross-origin-opener-policy','same-origin');res.setHeader('permissions-policy','geolocation=(self), camera=(), microphone=()');res.setHeader('content-security-policy',"default-src 'self'; script-src 'self' https://unpkg.com; style-src 'self' https://unpkg.com; img-src 'self' data: https://unpkg.com https://*.tile.openstreetmap.org; connect-src 'self'; font-src 'self' https://unpkg.com; object-src 'none'; base-uri 'self'; frame-ancestors https://elmagdeg.com https://www.elmagdeg.com; form-action 'self'");
  if(method==='POST'&&path==='/v1/captain/documents/upload-intent'&&!(await enforceRateLimit(req,res,'captain_document_intent',6,60*60*1000)))return;
  if(method==='POST'&&/^\/v1\/captain\/documents\/[0-9a-f-]+\/complete$/i.test(path)&&!(await enforceRateLimit(req,res,'captain_document_complete',10,60*60*1000)))return;
  if(method==='GET'&&path==='/v1/admin/captain-documents'&&!(await enforceRateLimit(req,res,'admin_captain_documents',60,60*1000)))return;
  if(method==='GET'&&/^\/v1\/admin\/captain-documents\/[0-9a-f-]+\/preview$/i.test(path)&&!(await enforceRateLimit(req,res,'admin_captain_document_preview',20,60*1000)))return;
  if(method==='POST'&&/^\/v1\/admin\/captain-documents\/[0-9a-f-]+\/review$/i.test(path)&&!(await enforceRateLimit(req,res,'admin_captain_document_review',30,60*60*1000)))return;
  if(method==='POST'&&path==='/v1/auth/login'&&!(await enforceRateLimit(req,res,'login',10,15*60*1000)))return;
  if(method==='POST'&&path==='/v1/auth/register'&&!(await enforceRateLimit(req,res,'register',5,60*60*1000)))return;
  if(method==='POST'&&path==='/v1/partners/applications'&&!(await enforceRateLimit(req,res,'partner_application',5,60*60*1000)))return;
  if(method==='POST'&&path==='/v1/mobility/trips'&&!(await enforceRateLimit(req,res,'mobility_trip_create',8,60*1000)))return;
  if(method==='GET'&&/^\/v1\/track\//.test(path)&&!(await enforceRateLimit(req,res,'public_tracking',60,60*1000)))return;
  const staticFiles={'/':'home.html','/admin':'admin.html','/admin-live.js':'admin-live.js','/admin-live.css':'admin-live.css','/portal':'portal.html','/portal.js':'portal.js','/portal.css':'portal.css','/track':'track.html','/track.js':'track.js','/track.css':'track.css'};
  if(method==='GET' && staticFiles[path]){const file=pathModule.join(__dirname,'..','public',staticFiles[path]);const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};const data=fs.readFileSync(file);res.writeHead(200,{'content-type':types[pathModule.extname(file)]||'application/octet-stream','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(data);return;}
  if(method==='GET'&&path==='/health/live')return json(res,200,{status:'alive'});
  if(method==='GET'&&path==='/health/ready'){try{await pool.query('SELECT 1');return json(res,200,{status:'ready',database:'connected'});}catch{return json(res,503,{status:'not_ready',database:'unavailable'});}}
  if(method==='GET' && path==='/health'){try{await pool.query('SELECT 1');return json(res,200,{status:'ok',database:'connected'});}catch{return json(res,503,{status:'degraded',database:'unavailable'});}}
  if(method==='POST' && path==='/v1/auth/register'){
    const b=await body(req); const name=clean(b.display_name), phone=clean(b.phone_e164), email=clean(b.email).toLowerCase(), password=b.password;
    if(name.length<2 || (!phone&&!email)) return json(res,400,{error:'name_and_contact_required'});
    if(typeof password!=='string'||password.length<12||password.length>200)return json(res,400,{error:'password_policy'});
    const ph=await hashPassword(password); const q=await pool.query(`INSERT INTO actors(kind,display_name,phone_e164,email,state,password_hash) VALUES('customer',$1,$2,$3,'active',$4) RETURNING id,kind,display_name,phone_e164,email,state,token_version`,[name,phone||null,email||null,ph]);
    const actor=q.rows[0]; return json(res,201,{actor,token:signToken(actor,process.env.JWT_SECRET)});
  }
  if(method==='POST' && path==='/v1/partners/applications'){
    const b=await body(req); const kind=clean(b.kind); if(!['captain','courier','carrier','merchant'].includes(kind)) return json(res,400,{error:'invalid_partner_kind'});
    const name=clean(b.display_name), phone=clean(b.phone_e164), email=clean(b.email).toLowerCase(); if(name.length<2||(!phone&&!email)) return json(res,400,{error:'name_and_contact_required'});
    if(typeof b.password!=='string'||b.password.length<12||b.password.length>200)return json(res,400,{error:'password_policy'});
    let profile={};
    if(kind==='captain'){
      const raw=b.profile&&typeof b.profile==='object'&&!Array.isArray(b.profile)?b.profile:{};
      profile={vehicle_type:clean(raw.vehicle_type),vehicle_model:clean(raw.vehicle_model),vehicle_year:clean(String(raw.vehicle_year??'')),vehicle_plate:clean(raw.vehicle_plate),service_area:clean(raw.service_area)};
      const year=Number(profile.vehicle_year);
      if(!profile.vehicle_type||profile.vehicle_type.length>60||!profile.vehicle_model||profile.vehicle_model.length>100||!/^\d{4}$/.test(profile.vehicle_year)||year<1980||year>new Date().getFullYear()+1||!profile.vehicle_plate||profile.vehicle_plate.length>30||!profile.service_area||profile.service_area.length>120)return json(res,400,{error:'captain_vehicle_profile_incomplete'});
    }
    const ph=await hashPassword(b.password); const c=await pool.connect(); try { await c.query('BEGIN'); const q=await c.query(`INSERT INTO actors(kind,display_name,phone_e164,email,state,password_hash) VALUES($1,$2,$3,$4,'pending',$5) RETURNING id,kind,display_name,state`,[kind,name,phone||null,email||null,ph]); await c.query(`INSERT INTO actor_profiles(actor_id,profile) VALUES($1,$2)`,[q.rows[0].id,JSON.stringify(profile)]); await c.query('COMMIT'); return json(res,201,{application:q.rows[0],message:'pending_admin_review'}); } catch(e){await c.query('ROLLBACK');throw e;} finally{c.release();}
  }
  if(method==='POST' && path==='/v1/auth/login'){
    const b=await body(req); const identity=clean(b.identity); if(!identity||typeof b.password!=='string')return json(res,400,{error:'identity_and_password_required'}); const q=await pool.query(`SELECT id,kind,display_name,phone_e164,email,state,password_hash,token_version FROM actors WHERE (phone_e164=$1 OR email=$1) ORDER BY CASE WHEN phone_e164=$1 THEN 0 ELSE 1 END LIMIT 1`,[identity]);
    if(!q.rowCount || !(await verifyPassword(b.password,q.rows[0].password_hash))) return json(res,401,{error:'invalid_credentials'});
    const a=q.rows[0]; await pool.query('UPDATE actors SET last_login_at=now() WHERE id=$1',[a.id]); const {password_hash,...actor}=a; return json(res,200,{actor,token:signToken(actor,process.env.JWT_SECRET)});
  }
  if(method==='POST'&&path==='/v1/auth/change-password'){const a=await needAuth(req,res);if(!a)return;if(!(await enforceRateLimit(req,res,'password_change',5,60*60*1000)))return;const b=await body(req);if(typeof b.current_password!=='string'||typeof b.new_password!=='string'||b.new_password.length<12||b.new_password.length>200)return json(res,400,{error:'password_policy'});const q=await pool.query(`SELECT password_hash FROM actors WHERE id=$1`,[a.sub]);if(!q.rowCount||!(await verifyPassword(b.current_password,q.rows[0].password_hash)))return json(res,401,{error:'current_password_incorrect'});const ph=await hashPassword(b.new_password);const updated=await pool.query(`UPDATE actors SET password_hash=$2,token_version=token_version+1,updated_at=now() WHERE id=$1 AND token_version=$3 RETURNING id,kind,display_name,phone_e164,email,state,token_version`,[a.sub,ph,a.token_version]);if(!updated.rowCount)return json(res,409,{error:'session_changed_retry_login'});return json(res,200,{actor:updated.rows[0],token:signToken(updated.rows[0],process.env.JWT_SECRET)});}
  if(method==='POST'&&path==='/v1/engineering/projects'){const a=await needAuth(req,res,['customer']);if(!a)return;const b=await body(req);const group=clean(b.service_group),category=clean(b.category),title=clean(b.title),description=clean(b.description);const allowed={engineering:['hvac','fire','elevators','structural','electrical','plumbing'],construction:['general_construction'],supply:['materials_supply']};if(!allowed[group]?.includes(category)||title.length<3||title.length>180||description.length<5||description.length>10000)return json(res,400,{error:'invalid_project_request'});const project=await withTransaction(async c=>{const q=await c.query(`INSERT INTO platform_projects(owner_id,service_group,category,title,description) VALUES($1,$2,$3,$4,$5) RETURNING id,service_group,category,title,state,created_at`,[a.sub,group,category,title,description]);await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type) VALUES('projects',$1,$2,'project.requested')`,[q.rows[0].id,a.sub]);return q.rows[0];});return json(res,201,{project});}
  if(method==='GET'&&path==='/v1/engineering/projects/mine'){const a=await needAuth(req,res,['customer']);if(!a)return;const q=await pool.query(`SELECT id,service_group,category,title,description,state,created_at,updated_at FROM platform_projects WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 100`,[a.sub]);return json(res,200,{projects:q.rows});}
  if(method==='GET'&&path==='/v1/admin/projects'){const a=await needAuth(req,res,['admin']);if(!a)return;const group=clean(url.searchParams.get('service_group')),state=clean(url.searchParams.get('state'));if(group&&!['engineering','construction','supply'].includes(group))return json(res,400,{error:'invalid_project_group'});if(state&&!['requested','under_review','quoted','approved','in_progress','completed','cancelled'].includes(state))return json(res,400,{error:'invalid_project_state'});const q=await pool.query(`SELECT p.id,p.service_group,p.category,p.title,p.description,p.state,p.created_at,a.display_name AS owner_name FROM platform_projects p JOIN actors a ON a.id=p.owner_id WHERE ($1='' OR p.service_group=$1) AND ($2='' OR p.state=$2) ORDER BY p.created_at ASC LIMIT 200`,[group,state]);return json(res,200,{projects:q.rows});}
  const projectQuotes=path.match(/^\/v1\/admin\/projects\/([0-9a-f-]+)\/quotes$/i);
  if(method==='POST'&&projectQuotes){const a=await needAuth(req,res,['admin']);if(!a)return;const b=await body(req);const amount=Number(b.amount),description=clean(b.description);if(!Number.isFinite(amount)||amount<=0||amount>9999999999.99||description.length<5||description.length>5000)return json(res,400,{error:'invalid_project_quote'});const c=await pool.connect();try{await c.query('BEGIN');const project=await c.query(`SELECT id,state FROM platform_projects WHERE id=$1 FOR UPDATE`,[projectQuotes[1]]);if(!project.rowCount||!['under_review','quoted'].includes(project.rows[0].state)){await c.query('ROLLBACK');return json(res,409,{error:'project_not_ready_for_quote'});}const quote=await c.query(`INSERT INTO platform_project_quotes(project_id,amount,description,created_by) VALUES($1,$2,$3,$4) RETURNING id,project_id,amount,currency,description,state,created_at`,[projectQuotes[1],amount,description,a.sub]);if(project.rows[0].state==='under_review')await c.query(`UPDATE platform_projects SET state='quoted',updated_at=now() WHERE id=$1`,[projectQuotes[1]]);await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('projects',$1,$2,'project.quote_offered',$3)`,[projectQuotes[1],a.sub,JSON.stringify({quote_id:quote.rows[0].id,amount:quote.rows[0].amount,currency:quote.rows[0].currency})]);await c.query('COMMIT');return json(res,201,{quote:quote.rows[0]});}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
  const customerProjectQuotes=path.match(/^\/v1\/engineering\/projects\/([0-9a-f-]+)\/quotes$/i);
  if(method==='GET'&&customerProjectQuotes){const a=await needAuth(req,res,['customer']);if(!a)return;const owned=await pool.query(`SELECT id FROM platform_projects WHERE id=$1 AND owner_id=$2`,[customerProjectQuotes[1],a.sub]);if(!owned.rowCount)return json(res,404,{error:'project_not_found'});const q=await pool.query(`SELECT id,amount,currency,description,state,created_at,responded_at FROM platform_project_quotes WHERE project_id=$1 ORDER BY created_at DESC`,[customerProjectQuotes[1]]);return json(res,200,{quotes:q.rows});}
  const quoteDecision=path.match(/^\/v1\/engineering\/projects\/([0-9a-f-]+)\/quotes\/([0-9a-f-]+)\/decision$/i);
  if(method==='POST'&&quoteDecision){const a=await needAuth(req,res,['customer']);if(!a)return;const b=await body(req);const decision=clean(b.decision);if(!['accepted','declined'].includes(decision))return json(res,400,{error:'invalid_quote_decision'});const c=await pool.connect();try{await c.query('BEGIN');const project=await c.query(`SELECT id,state FROM platform_projects WHERE id=$1 AND owner_id=$2 FOR UPDATE`,[quoteDecision[1],a.sub]);if(!project.rowCount){await c.query('ROLLBACK');return json(res,404,{error:'project_not_found'});}if(project.rows[0].state!=='quoted'){await c.query('ROLLBACK');return json(res,409,{error:'project_not_awaiting_quote_decision'});}const q=await c.query(`UPDATE platform_project_quotes SET state=$3,responded_at=now() WHERE id=$1 AND project_id=$2 AND state='offered' RETURNING id,project_id,amount,currency,state,responded_at`,[quoteDecision[2],quoteDecision[1],decision]);if(!q.rowCount){await c.query('ROLLBACK');return json(res,409,{error:'quote_not_available'});}if(decision==='accepted'){await c.query(`UPDATE platform_projects SET state='approved',updated_at=now() WHERE id=$1`,[quoteDecision[1]]);await c.query(`UPDATE platform_project_quotes SET state='declined',responded_at=now() WHERE project_id=$1 AND id<>$2 AND state='offered'`,[quoteDecision[1],q.rows[0].id]);}await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('projects',$1,$2,$3,$4)`,[quoteDecision[1],a.sub,`project.quote_${decision}`,JSON.stringify({quote_id:q.rows[0].id})]);await c.query('COMMIT');return json(res,200,{quote:q.rows[0],project_state:decision==='accepted'?'approved':'quoted'});}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
  const projectState=path.match(/^\/v1\/admin\/projects\/([0-9a-f-]+)\/state$/i);
  if(method==='POST'&&projectState){const a=await needAuth(req,res,['admin']);if(!a)return;const b=await body(req);const next=clean(b.state);if(!['under_review','quoted','approved','in_progress','completed','cancelled'].includes(next))return json(res,400,{error:'invalid_project_state'});const project=await withTransaction(async c=>{const q=await c.query(`UPDATE platform_projects SET state=$2,updated_at=now() WHERE id=$1 AND ((state='requested' AND $2 IN ('under_review','cancelled')) OR (state='under_review' AND $2 IN ('quoted','approved','cancelled')) OR (state='quoted' AND $2 IN ('approved','cancelled')) OR (state='approved' AND $2 IN ('in_progress','cancelled')) OR (state='in_progress' AND $2 IN ('completed','cancelled'))) RETURNING id,service_group,category,title,state,updated_at`,[projectState[1],next]);if(!q.rowCount)throw Object.assign(new Error('project_not_found_or_closed'),{status:409});await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('projects',$1,$2,$3,$4)`,[q.rows[0].id,a.sub,`project.${next}`,JSON.stringify({state:next})]);return q.rows[0];});return json(res,200,{project});}
  if(method==='GET'&&path==='/v1/notifications'){const a=await needAuth(req,res);if(!a)return;const q=await pool.query(`SELECT e.id,e.service_code,e.record_id,e.event_type,e.payload,e.created_at FROM service_events e WHERE (e.service_code='mobility' AND EXISTS(SELECT 1 FROM mobility_trips t WHERE t.id=e.record_id AND (t.customer_id=$1 OR t.captain_id=$1))) OR (e.service_code='carrier_delivery' AND EXISTS(SELECT 1 FROM carrier_shipments s WHERE s.id=e.record_id AND (s.carrier_id=$1 OR s.courier_id=$1))) OR (e.service_code='marketplace' AND EXISTS(SELECT 1 FROM marketplace_orders o JOIN marketplace_stores st ON st.id=o.store_id WHERE o.id=e.record_id AND (o.customer_id=$1 OR o.courier_id=$1 OR st.merchant_id=$1))) OR (e.service_code='projects' AND EXISTS(SELECT 1 FROM platform_projects p WHERE p.id=e.record_id AND p.owner_id=$1)) OR (e.service_code='platform' AND e.actor_id=$1) ORDER BY e.created_at DESC LIMIT 100`,[a.sub]);return json(res,200,{notifications:q.rows});}
  if(method==='GET' && path==='/v1/me') {const a=await needAuth(req,res); if(!a)return; const q=await pool.query(`SELECT id,kind,display_name,phone_e164,email,state,created_at FROM actors WHERE id=$1`,[a.sub]); return json(res,200,{actor:q.rows[0]||null});}

  if(method==='GET'&&path==='/v1/captain/availability'){
    const a=await needAuth(req,res,['captain']);if(!a)return;
    const q=await pool.query(`SELECT is_online,latitude,longitude,last_seen_at,(is_online AND last_seen_at>now()-interval '90 seconds') AS fresh FROM mobility_captain_presence WHERE captain_id=$1`,[a.sub]);
    const row=q.rows[0]||{is_online:false,latitude:null,longitude:null,last_seen_at:null,fresh:false};
    return json(res,200,{availability:{...row,online:Boolean(row.is_online&&row.fresh)}});
  }

  if(method==='POST'&&path==='/v1/captain/availability'){
    const a=await needAuth(req,res,['captain']);if(!a)return;
    const b=await body(req);const online=b.online;
    if(typeof online!=='boolean')return json(res,400,{error:'online_boolean_required'});
    let lat=null,lng=null;
    if(online){
      lat=Number(b.latitude);lng=Number(b.longitude);
      if(!Number.isFinite(lat)||lat < -90||lat > 90||!Number.isFinite(lng)||lng < -180||lng > 180)return json(res,400,{error:'valid_location_required'});
    }
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      // Serialize heartbeat transitions for this captain. A fresh online heartbeat
      // must update location only; it must not rescan every pending trip.
      const prior=await client.query(`SELECT (is_online AND last_seen_at>now()-interval '90 seconds') AS fresh
        FROM mobility_captain_presence WHERE captain_id=$1 FOR UPDATE`,[a.sub]);
      const wasFresh=Boolean(prior.rows[0]?.fresh);
      const q=await client.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at)
        VALUES($1,$2,$3,$4,now())
        ON CONFLICT(captain_id) DO UPDATE SET is_online=EXCLUDED.is_online,latitude=EXCLUDED.latitude,longitude=EXCLUDED.longitude,last_seen_at=now(),updated_at=now()
        RETURNING captain_id,is_online,latitude,longitude,last_seen_at`,[a.sub,online,lat,lng]);
      if(online&&!wasFresh){
        // Reconnect/first-online transition only: wake pending dispatch once,
        // rather than on every 30-second heartbeat.
        await client.query('SELECT dispatch_expired_mobility_offers()');
        const pending=await client.query(`SELECT id FROM mobility_trips WHERE captain_id IS NULL AND state='requested' ORDER BY created_at ASC`);
        for(const trip of pending.rows) await client.query('SELECT dispatch_mobility_trip($1)',[trip.id]);
      }else if(!online){
        const released=await client.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE captain_id=$1 AND status='offered' RETURNING trip_id`,[a.sub]);
        for(const offer of released.rows) await client.query('SELECT dispatch_mobility_trip($1)',[offer.trip_id]);
      }
      await client.query('COMMIT');
      return json(res,200,{availability:q.rows[0]});
    }catch(error){
      await client.query('ROLLBACK');
      throw error;
    }finally{
      client.release();
    }
  }

  if(method==='POST' && path==='/v1/mobility/trips'){
    const a=await needAuth(req,res,['customer']); if(!a)return; const b=await body(req);
    if(!b.pickup||!b.destination)return json(res,400,{error:'pickup_and_destination_required'});
    const idempotencyKey=req.headers['idempotency-key'];
    if(typeof idempotencyKey!=='string'||idempotencyKey.length<8||idempotencyKey.length>200)return json(res,400,{error:'idempotency_key_required'});
    const requestHash=crypto.createHash('sha256').update(JSON.stringify(b)).digest('hex');
    const prior=await pool.query('SELECT request_hash,response_body FROM idempotency_keys WHERE actor_id=$1 AND idempotency_key=$2',[a.sub,idempotencyKey]);
    if(prior.rowCount){
      if(prior.rows[0].request_hash!==requestHash)return json(res,409,{error:'idempotency_payload_conflict'});
      if(prior.rows[0].response_body)return json(res,201,{trip:prior.rows[0].response_body});
      return json(res,409,{error:'request_in_progress'});
    }
    const quote=await mobilityRouteQuote(b.pickup,b.destination);
    const c=await pool.connect(); try{await c.query('BEGIN'); const out=await withIdempotency(c,a.sub,idempotencyKey,b,async()=>{const q=await c.query(`INSERT INTO mobility_trips(customer_id,pickup,destination,distance_meters,duration_seconds,fare_amount,currency) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,state,created_at,distance_meters,duration_seconds,fare_amount,currency`,[a.sub,b.pickup,b.destination,quote.distance_meters,quote.duration_seconds,quote.fare_amount,quote.currency]); await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type) VALUES('mobility',$1,$2,'trip.requested')`,[q.rows[0].id,a.sub]); await c.query('SELECT dispatch_mobility_trip($1)',[q.rows[0].id]); const refreshed=await c.query('SELECT id,state,created_at FROM mobility_trips WHERE id=$1',[q.rows[0].id]);return {...refreshed.rows[0],distance_meters:quote.distance_meters,duration_seconds:quote.duration_seconds,fare_amount:quote.fare_amount,currency:quote.currency};}); await c.query('COMMIT'); return json(res,201,{trip:out});}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  if(method==='GET' && path==='/v1/mobility/trips/available'){const a=await needAuth(req,res,['captain']);if(!a)return;await pool.query('SELECT dispatch_expired_mobility_offers()');const q=await pool.query(`SELECT t.id,t.pickup,t.destination,t.state,t.created_at,o.expires_at,o.distance_meters FROM mobility_trip_offers o JOIN mobility_trips t ON t.id=o.trip_id WHERE o.captain_id=$1 AND o.status='offered' AND o.expires_at>now() AND t.captain_id IS NULL AND t.state='offered' ORDER BY o.offered_at ASC LIMIT 100`,[a.sub]);return json(res,200,{trips:q.rows});}
  if(method==='GET' && path==='/v1/mobility/trips/mine'){const a=await needAuth(req,res,['customer','captain']);if(!a)return;const field=a.kind==='customer'?'t.customer_id':'t.captain_id';const counterpart=a.kind==='customer'?'captain':'customer';const q=await pool.query(`SELECT t.id,t.pickup,t.destination,t.state,t.fare_amount,t.currency,t.payment_method,t.payment_state,t.cash_received_at,t.cancellation_reason,t.cancelled_at,t.cancelled_by,EXISTS(SELECT 1 FROM mobility_trip_ratings r WHERE r.trip_id=t.id AND r.rater_id=$1) AS rated_by_me,t.created_at,t.updated_at,CASE WHEN $2='customer' THEN cp.display_name ELSE cu.display_name END AS counterpart_name,CASE WHEN $2='customer' THEN cp.phone_e164 ELSE cu.phone_e164 END AS counterpart_phone,CASE WHEN $2='customer' THEN 'captain' ELSE 'customer' END AS counterpart_kind FROM mobility_trips t LEFT JOIN actors cp ON cp.id=t.captain_id LEFT JOIN actors cu ON cu.id=t.customer_id WHERE ${field}=$1 ORDER BY t.created_at DESC LIMIT 100`,[a.sub,a.kind]);return json(res,200,{trips:q.rows});}
  if(method==='GET' && path==='/v1/courier/shipments/mine'){const a=await needAuth(req,res,['courier']);if(!a)return;const q=await pool.query(`SELECT id,tracking_code,pickup,destination,state,delivery_fee,cod_amount,created_at,updated_at FROM carrier_shipments WHERE courier_id=$1 ORDER BY created_at DESC LIMIT 100`,[a.sub]);return json(res,200,{shipments:q.rows});}
  if(method==='GET' && path==='/v1/courier/orders/mine'){const a=await needAuth(req,res,['courier']);if(!a)return;const q=await pool.query(`SELECT id,order_number,store_id,items,total_amount,state,created_at,updated_at FROM marketplace_orders WHERE courier_id=$1 ORDER BY created_at DESC LIMIT 100`,[a.sub]);return json(res,200,{orders:q.rows});}
  if(method==='GET' && path==='/v1/merchant/orders/mine'){const a=await needAuth(req,res,['merchant']);if(!a)return;const q=await pool.query(`SELECT o.id,o.order_number,o.store_id,o.items,o.total_amount,o.state,o.created_at,o.updated_at FROM marketplace_orders o JOIN marketplace_stores s ON s.id=o.store_id WHERE s.merchant_id=$1 ORDER BY o.created_at DESC LIMIT 100`,[a.sub]);return json(res,200,{orders:q.rows});}
  const pickupCode=path.match(/^\/v1\/mobility\/trips\/([0-9a-f-]+)\/pickup-code$/i);
  if(method==='GET'&&pickupCode){const a=await needAuth(req,res,['customer']);if(!a)return;if(!(await enforceRateLimit(req,res,'mobility_pickup_code_read',10,60*1000)))return;const q=await pool.query(`SELECT pickup_code_ciphertext,pickup_code_iv,pickup_code_tag,pickup_code_expires_at FROM mobility_trips WHERE id=$1 AND customer_id=$2 AND state IN ('accepted','arriving') AND pickup_code_hash IS NOT NULL AND pickup_code_expires_at>now()`,[pickupCode[1],a.sub]);if(!q.rowCount)return json(res,404,{error:'pickup_code_unavailable'});return json(res,200,{code:revealPickupCode(pickupCode[1],q.rows[0]),expires_at:q.rows[0].pickup_code_expires_at});}
  const tripStart=path.match(/^\/v1\/mobility\/trips\/([0-9a-f-]+)\/start$/i);
  if(method==='POST'&&tripStart){const a=await needAuth(req,res,['captain']);if(!a)return;if(!(await enforceRateLimit(req,res,'mobility_start_code',5,5*60*1000)))return;const b=await body(req);const code=String(b.code||'');if(!/^\d{6}$/.test(code))return json(res,400,{error:'pickup_code_format_invalid'});const trip=await withTransaction(async c=>{const q=await c.query(`SELECT id,pickup_code_hash,pickup_code_expires_at FROM mobility_trips WHERE id=$1 AND captain_id=$2 AND state='arriving' FOR UPDATE`,[tripStart[1],a.sub]);if(!q.rowCount)throw Object.assign(new Error('trip_not_ready_for_start'),{status:409});if(!q.rows[0].pickup_code_hash||!q.rows[0].pickup_code_expires_at||new Date(q.rows[0].pickup_code_expires_at)<=new Date())throw Object.assign(new Error('pickup_code_expired'),{status:409});if(!verifyPickupCode(tripStart[1],code,q.rows[0].pickup_code_hash))throw Object.assign(new Error('pickup_code_incorrect'),{status:403});const updated=await c.query(`UPDATE mobility_trips SET state='in_progress',started_at=now(),pickup_code_hash=NULL,pickup_code_ciphertext=NULL,pickup_code_iv=NULL,pickup_code_tag=NULL,pickup_code_expires_at=NULL,updated_at=now() WHERE id=$1 AND captain_id=$2 AND state='arriving' RETURNING id,state,started_at,updated_at`,[tripStart[1],a.sub]);await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('mobility',$1,$2,'trip.in_progress',$3)`,[tripStart[1],a.sub,JSON.stringify({state:'in_progress',pickup_verified:true})]);return updated.rows[0];});return json(res,200,{trip});}

  const tripIncidents=path.match(/^\/v1\/mobility\/trips\/([0-9a-f-]+)\/incidents$/i);
  if(method==='POST'&&tripIncidents){const a=await needAuth(req,res,['customer','captain']);if(!a)return;if(!(await enforceRateLimit(req,res,'mobility_incident_report',5,60*60*1000)))return;const b=await body(req);const category=clean(b.category||'emergency'),description=clean(b.description||'');if(!['emergency','safety','vehicle','other'].includes(category)||description.length<3||description.length>2000)return json(res,400,{error:'invalid_incident_report'});const incident=await withTransaction(async c=>{const trip=await c.query(`SELECT id,state FROM mobility_trips WHERE id=$1 AND (customer_id=$2 OR captain_id=$2) AND state IN ('accepted','arriving','in_progress') FOR UPDATE`,[tripIncidents[1],a.sub]);if(!trip.rowCount)throw Object.assign(new Error('active_trip_not_found'),{status:404});const q=await c.query(`INSERT INTO mobility_trip_incidents(trip_id,reporter_id,category,description) VALUES($1,$2,$3,$4) RETURNING id,trip_id,category,description,state,created_at`,[tripIncidents[1],a.sub,category,description]);await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('mobility',$1,$2,'trip.incident_reported',$3)`,[tripIncidents[1],a.sub,JSON.stringify({incident_id:q.rows[0].id,category})]);return q.rows[0];});return json(res,201,{incident});}
  if(method==='GET'&&path==='/v1/admin/mobility/incidents'){const a=await needAuth(req,res,['admin']);if(!a)return;const q=await pool.query(`SELECT i.id,i.trip_id,i.reporter_id,i.category,i.description,i.state,i.created_at,i.updated_at,r.display_name AS reporter_name,t.customer_id,t.captain_id FROM mobility_trip_incidents i JOIN actors r ON r.id=i.reporter_id JOIN mobility_trips t ON t.id=i.trip_id ORDER BY CASE WHEN i.state='open' THEN 0 WHEN i.state='acknowledged' THEN 1 ELSE 2 END,i.created_at DESC LIMIT 300`);return json(res,200,{incidents:q.rows});}
  const incidentState=path.match(/^\/v1\/admin\/mobility\/incidents\/([0-9a-f-]+)\/state$/i);
  if(method==='POST'&&incidentState){const a=await needAuth(req,res,['admin']);if(!a)return;const b=await body(req);const state=clean(b.state);if(!['acknowledged','resolved'].includes(state))return json(res,400,{error:'invalid_incident_state'});const incident=await withTransaction(async c=>{const q=await c.query(`UPDATE mobility_trip_incidents SET state=$2,updated_at=now(),resolved_by=CASE WHEN $2='resolved' THEN $3::uuid ELSE NULL::uuid END,resolved_at=CASE WHEN $2='resolved' THEN now() ELSE NULL END WHERE id=$1 AND state IN ('open','acknowledged') RETURNING id,trip_id,state,updated_at,resolved_at`,[incidentState[1],state,a.sub]);if(!q.rowCount)throw Object.assign(new Error('incident_not_open'),{status:409});await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('mobility',$1,$2,'trip.incident_state_changed',$3)`,[q.rows[0].trip_id,a.sub,JSON.stringify({incident_id:q.rows[0].id,state})]);return q.rows[0];});return json(res,200,{incident});}
  const cashReceived=path.match(/^\/v1\/mobility\/trips\/([0-9a-f-]+)\/cash-received$/i);
  if(method==='POST'&&cashReceived){const a=await needAuth(req,res,['captain']);if(!a)return;const result=await withTransaction(async c=>{const old=await c.query(`SELECT id,fare_amount,currency FROM mobility_trips WHERE id=$1 AND captain_id=$2 AND state='completed' AND payment_method='cash' AND payment_state='pending' FOR UPDATE`,[cashReceived[1],a.sub]);if(!old.rowCount)throw Object.assign(new Error('cash_receipt_not_pending'),{status:409});const q=await c.query(`UPDATE mobility_trips SET payment_state='paid',cash_received_at=now(),cash_received_by=$2,updated_at=now() WHERE id=$1 RETURNING id,payment_method,payment_state,cash_received_at,fare_amount,currency`,[cashReceived[1],a.sub]);await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('mobility',$1,$2,'trip.cash_received',$3)`,[cashReceived[1],a.sub,JSON.stringify({amount:old.rows[0].fare_amount,currency:old.rows[0].currency})]);const commission=await accrueCommissionSafely(c,'mobility',cashReceived[1]);return {trip:q.rows[0],commission};});return json(res,200,result);}
  const tripRating=path.match(/^\/v1\/mobility\/trips\/([0-9a-f-]+)\/rating$/i);
  if(method==='POST'&&tripRating){const a=await needAuth(req,res,['customer','captain']);if(!a)return;const b=await body(req);const score=Number(b.score),comment=clean(b.comment||'');if(!Number.isInteger(score)||score<1||score>5||comment.length>500)return json(res,400,{error:'invalid_trip_rating'});const rating=await withTransaction(async c=>{const trip=await c.query(`SELECT id,customer_id,captain_id,state FROM mobility_trips WHERE id=$1 AND (customer_id=$2 OR captain_id=$2) FOR UPDATE`,[tripRating[1],a.sub]);if(!trip.rowCount)throw Object.assign(new Error('trip_not_found'),{status:404});if(trip.rows[0].state!=='completed')throw Object.assign(new Error('trip_not_completed'),{status:409});const target=trip.rows[0].customer_id===a.sub?trip.rows[0].captain_id:trip.rows[0].customer_id;if(!target)throw Object.assign(new Error('trip_counterpart_missing'),{status:409});const q=await c.query(`INSERT INTO mobility_trip_ratings(trip_id,rater_id,rated_actor_id,score,comment) VALUES($1,$2,$3,$4,$5) RETURNING id,trip_id,rater_id,rated_actor_id,score,comment,created_at`,[tripRating[1],a.sub,target,score,comment]);await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('mobility',$1,$2,'trip.rated',$3)`,[tripRating[1],a.sub,JSON.stringify({score,rated_actor_id:target})]);return q.rows[0];});return json(res,201,{rating});}
  if(method==='GET'&&tripRating){const a=await needAuth(req,res,['customer','captain']);if(!a)return;const owned=await pool.query('SELECT id FROM mobility_trips WHERE id=$1 AND (customer_id=$2 OR captain_id=$2)',[tripRating[1],a.sub]);if(!owned.rowCount)return json(res,404,{error:'trip_not_found'});const q=await pool.query(`SELECT r.id,r.rater_id,r.rated_actor_id,r.score,r.comment,r.created_at,a.display_name AS rater_name,t.display_name AS rated_name FROM mobility_trip_ratings r JOIN actors a ON a.id=r.rater_id JOIN actors t ON t.id=r.rated_actor_id WHERE r.trip_id=$1 ORDER BY r.created_at ASC`,[tripRating[1]]);return json(res,200,{ratings:q.rows});}
  const tripLocation=path.match(/^\/v1\/mobility\/trips\/([0-9a-f-]+)\/location$/i);
  if(method==='POST'&&tripLocation){const a=await needAuth(req,res,['captain']);if(!a)return;if(!(await enforceRateLimit(req,res,'captain_location',20,60*1000)))return;const b=await body(req);const lat=b.latitude,lng=b.longitude;if(typeof lat!=='number'||!Number.isFinite(lat)||lat< -90||lat>90||typeof lng!=='number'||!Number.isFinite(lng)||lng< -180||lng>180)return json(res,400,{error:'invalid_coordinates'});const q=await pool.query(`UPDATE mobility_trips SET captain_lat=$3,captain_lng=$4,captain_location_at=now(),updated_at=now() WHERE id=$1 AND captain_id=$2 AND state IN ('accepted','arriving','in_progress') RETURNING id,captain_lat AS latitude,captain_lng AS longitude,captain_location_at AS updated_at`,[tripLocation[1],a.sub,lat,lng]);if(!q.rowCount)return json(res,409,{error:'location_update_not_allowed'});return json(res,200,{location:q.rows[0]});}
  if(method==='GET'&&tripLocation){const a=await needAuth(req,res,['customer']);if(!a)return;const q=await pool.query(`SELECT captain_lat AS latitude,captain_lng AS longitude,captain_location_at AS updated_at,state FROM mobility_trips WHERE id=$1 AND customer_id=$2 AND state IN ('accepted','arriving','in_progress')`,[tripLocation[1],a.sub]);if(!q.rowCount)return json(res,404,{error:'active_trip_not_found'});const row=q.rows[0];return json(res,200,{location:row.latitude===null?null:{latitude:row.latitude,longitude:row.longitude,updated_at:row.updated_at,state:row.state}});}
  const tripStatus=path.match(/^\/v1\/mobility\/trips\/([0-9a-f-]+)\/status$/i);
  if(method==='POST' && tripStatus){
    const a=await needAuth(req,res,['customer','captain']);if(!a)return;
    const b=await body(req);const next=clean(b.state);
    if(a.kind==='captain'&&next==='in_progress')return json(res,409,{error:'pickup_code_required'});
    if(next==='cancelled'){
      const reason=clean(b.reason||'');if(reason.length<3||reason.length>500)return json(res,400,{error:'cancellation_reason_required'});
      const result=await withTransaction(async c=>{
        let q;
        if(a.kind==='customer'){
          q=await c.query(`UPDATE mobility_trips SET state='cancelled',cancelled_by=$2,cancellation_reason=$3,cancelled_at=now(),captain_lat=NULL,captain_lng=NULL,captain_location_at=NULL,pickup_code_hash=NULL,pickup_code_ciphertext=NULL,pickup_code_iv=NULL,pickup_code_tag=NULL,pickup_code_expires_at=NULL,updated_at=now() WHERE id=$1 AND customer_id=$2 AND state IN ('requested','offered','accepted','arriving') RETURNING id,state,updated_at,cancellation_reason,cancelled_at`,[tripStatus[1],a.sub,reason]);
          if(q.rowCount)await c.query(`UPDATE mobility_trip_offers SET status='declined',responded_at=now() WHERE trip_id=$1 AND status IN ('offered','accepted')`,[tripStatus[1]]);
        }else{
          q=await c.query(`UPDATE mobility_trips SET state='requested',captain_id=NULL,captain_lat=NULL,captain_lng=NULL,captain_location_at=NULL,cancelled_by=$2,cancellation_reason=$3,cancelled_at=now(),pickup_code_hash=NULL,pickup_code_ciphertext=NULL,pickup_code_iv=NULL,pickup_code_tag=NULL,pickup_code_expires_at=NULL,updated_at=now() WHERE id=$1 AND captain_id=$2 AND state IN ('accepted','arriving') RETURNING id,state,updated_at,cancellation_reason,cancelled_at`,[tripStatus[1],a.sub,reason]);
          if(q.rowCount){await c.query(`UPDATE mobility_trip_offers SET status='declined',responded_at=now() WHERE trip_id=$1 AND captain_id=$2 AND status IN ('offered','accepted')`,[tripStatus[1],a.sub]);await c.query('SELECT dispatch_mobility_trip($1)',[tripStatus[1]]);}
        }
        if(!q.rowCount)throw Object.assign(new Error('trip_cancellation_not_allowed'),{status:409});
        const event=a.kind==='customer'?'trip.cancelled':'trip.captain_cancelled_reassigned';
        await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('mobility',$1,$2,$3,$4)`,[q.rows[0].id,a.sub,event,JSON.stringify({reason,reassigned:a.kind==='captain'})]);
        return {trip:q.rows[0],reassigned:a.kind==='captain'};
      });
      return json(res,200,result);
    }
    if(!(a.kind==='captain'&&['arriving','completed'].includes(next)))return json(res,400,{error:'invalid_state_for_role'});
    const result=await withTransaction(async c=>{
      const q=await c.query(`UPDATE mobility_trips SET state=$3,completed_at=CASE WHEN $3='completed' THEN now() ELSE completed_at END,updated_at=now() WHERE id=$1 AND captain_id=$2 AND ((state='accepted' AND $3='arriving') OR (state='in_progress' AND $3='completed')) RETURNING id,state,updated_at,completed_at`,[tripStatus[1],a.sub,next]);
      if(!q.rowCount)throw Object.assign(new Error('trip_transition_not_allowed'),{status:409});
      await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('mobility',$1,$2,$3,$4)`,[q.rows[0].id,a.sub,`trip.${next}`,JSON.stringify({state:next})]);
      return {trip:q.rows[0]};
    });
    return json(res,200,result);
  }
  const accept=path.match(/^\/v1\/mobility\/trips\/([0-9a-f-]+)\/accept$/i);
  if(method==='POST' && accept){const a=await needAuth(req,res,['captain']);if(!a)return;const result=await withTransaction(async c=>{const accepted=await c.query('WITH accepted AS MATERIALIZED (SELECT accept_mobility_trip($1,$2) AS trip) SELECT (trip).* FROM accepted',[accept[1],a.sub]);const code=String(crypto.randomInt(100000,1000000));const protectedCode=protectPickupCode(accept[1],code);const q=await c.query(`UPDATE mobility_trips SET pickup_code_hash=$2,pickup_code_ciphertext=$3,pickup_code_iv=$4,pickup_code_tag=$5,pickup_code_expires_at=now()+interval '30 minutes' WHERE id=$1 RETURNING id,state,accepted_at,pickup_code_expires_at`,[accept[1],protectedCode.hash,protectedCode.ciphertext,protectedCode.iv,protectedCode.tag]);await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('mobility',$1,$2,'trip.pickup_code_issued',$3)`,[accept[1],a.sub,JSON.stringify({expires_at:q.rows[0].pickup_code_expires_at})]);return {trip:q.rows[0]};});return json(res,200,result);}
  const tripOffer=path.match(/^\/v1\/mobility\/trips\/([0-9a-f-]+)\/offer$/i);
  if(method==='POST'&&tripOffer){const a=await needAuth(req,res,['captain']);if(!a)return;const b=await body(req);if(b.action!=='reject')return json(res,400,{error:'offer_action_invalid'});const result=await withTransaction(async c=>{await c.query('SELECT id FROM mobility_trips WHERE id=$1 FOR UPDATE',[tripOffer[1]]);const q=await c.query(`UPDATE mobility_trip_offers SET status='declined',responded_at=now() WHERE trip_id=$1 AND captain_id=$2 AND status='offered' AND expires_at>now() RETURNING trip_id`,[tripOffer[1],a.sub]);if(!q.rowCount)throw Object.assign(new Error('offer_not_active'),{status:409});await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type) VALUES('mobility',$1,$2,'trip.offer_declined')`,[tripOffer[1],a.sub]);await c.query('SELECT dispatch_mobility_trip($1)',[tripOffer[1]]);return {rejected:true};});return json(res,200,result);}

  if(method==='POST' && path==='/v1/carrier/shipments'){
    const a=await needAuth(req,res,['carrier']);if(!a)return;const b=await body(req);
    if(!b.sender||!b.recipient||!b.pickup||!b.destination)return json(res,400,{error:'shipment_parties_and_route_required'});
    const fee=b.delivery_fee==null?null:Number(b.delivery_fee),cod=b.cod_amount==null?null:Number(b.cod_amount);
    if((fee!==null&&(!Number.isFinite(fee)||fee<0||fee>9999999999.99))||(cod!==null&&(!Number.isFinite(cod)||cod<0||cod>9999999999.99)))return json(res,400,{error:'invalid_shipment_amount'});
    const payload={sender:b.sender,recipient:b.recipient,pickup:b.pickup,destination:b.destination,delivery_fee:fee,cod_amount:cod};
    const c=await pool.connect();try{await c.query('BEGIN');const out=await withIdempotency(c,a.sub,req.headers['idempotency-key'],payload,async()=>{
      const code=`MG${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      const q=await c.query(`INSERT INTO carrier_shipments(carrier_id,tracking_code,sender,recipient,pickup,destination,delivery_fee,cod_amount) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,tracking_code,state,created_at`,[a.sub,code,b.sender,b.recipient,b.pickup,b.destination,fee,cod]);
      await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('carrier_delivery',$1,$2,'shipment.created',$3)`,[q.rows[0].id,a.sub,JSON.stringify({tracking_code:code})]);return q.rows[0];});
      await c.query('COMMIT');return json(res,201,{shipment:out});
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  if(method==='POST' && path==='/v1/carrier/shipments/assign'){
    const a=await needAuth(req,res,['carrier']); if(!a)return; const b=await body(req); if(!b.shipment_id||!b.courier_id)return json(res,400,{error:'shipment_and_courier_required'});
    const shipment=await withTransaction(async c=>{const q=await c.query(`UPDATE carrier_shipments s SET courier_id=$3,state='assigned',updated_at=now() WHERE s.id=$1 AND s.carrier_id=$2 AND s.state='created' AND s.courier_id IS NULL AND EXISTS(SELECT 1 FROM actors x WHERE x.id=$3 AND x.kind='courier' AND x.state='approved') RETURNING s.id,s.tracking_code,s.courier_id,s.state`,[b.shipment_id,a.sub,b.courier_id]);if(!q.rowCount)throw Object.assign(new Error('shipment_unavailable_or_courier_not_approved'),{status:409});await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('carrier_delivery',$1,$2,'shipment.courier_assigned',$3)`,[q.rows[0].id,a.sub,JSON.stringify({courier_id:q.rows[0].courier_id})]);return q.rows[0];});return json(res,200,{shipment});
  }
  if(method==='POST' && path==='/v1/marketplace/stores'){
    const a=await needAuth(req,res,['merchant']); if(!a)return; const b=await body(req); const name=clean(b.name),category=clean(b.category);
    if(name.length<2||!category)return json(res,400,{error:'store_name_and_category_required'});
    const store=await withTransaction(async c=>{const q=await c.query(`INSERT INTO marketplace_stores(merchant_id,name,category) VALUES($1,$2,$3) RETURNING id,name,category,state,created_at`,[a.sub,name,category]);await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('marketplace',$1,$2,'store.created',$3)`,[q.rows[0].id,a.sub,JSON.stringify({name,category,state:q.rows[0].state})]);return q.rows[0];}); return json(res,201,{store});
  }
  if(method==='GET'&&path==='/v1/merchant/products/mine'){const a=await needAuth(req,res,['merchant']);if(!a)return;const q=await pool.query(`SELECT p.id,p.store_id,p.name,p.category,p.price,p.stock,p.state,p.updated_at FROM marketplace_products p JOIN marketplace_stores s ON s.id=p.store_id WHERE s.merchant_id=$1 ORDER BY p.updated_at DESC LIMIT 200`,[a.sub]);return json(res,200,{products:q.rows});}
  const updateProduct=path.match(/^\/v1\/marketplace\/products\/([0-9a-f-]+)\/update$/i);
  if(method==='POST'&&updateProduct){const a=await needAuth(req,res,['merchant']);if(!a)return;const b=await body(req);const name=clean(b.name),category=clean(b.category),price=Number(b.price),stock=Number(b.stock),state=clean(b.state||'active');if(name.length<2||!category||!Number.isFinite(price)||price<=0||price>9999999999.99||!Number.isInteger(stock)||stock<0||!['active','inactive'].includes(state))return json(res,400,{error:'invalid_product_fields'});const product=await withTransaction(async c=>{const old=await c.query(`SELECT p.id,p.name,p.category,p.price,p.stock,p.state FROM marketplace_products p JOIN marketplace_stores s ON s.id=p.store_id WHERE p.id=$1 AND s.merchant_id=$2 FOR UPDATE OF p`,[updateProduct[1],a.sub]);if(!old.rowCount)throw Object.assign(new Error('product_not_found_or_not_owned'),{status:404});const q=await c.query(`UPDATE marketplace_products p SET name=$3,category=$4,price=$5,stock=$6,state=$7,updated_at=now() FROM marketplace_stores s WHERE p.id=$1 AND p.store_id=s.id AND s.merchant_id=$2 RETURNING p.id,p.store_id,p.name,p.category,p.price,p.stock,p.state,p.updated_at`,[updateProduct[1],a.sub,name,category,price,stock,state]);await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('marketplace',$1,$2,'product.updated',$3)`,[q.rows[0].id,a.sub,JSON.stringify({before:old.rows[0],after:{name,category,price,stock,state}})]);return q.rows[0];});return json(res,200,{product});}
  if(method==='POST' && path==='/v1/marketplace/products'){
    const a=await needAuth(req,res,['merchant']);if(!a)return;const b=await body(req);const name=clean(b.name),category=clean(b.category);const price=Number(b.price),stock=Number(b.stock);
    if(!b.store_id||name.length<2||!category||!Number.isFinite(price)||price<=0||price>9999999999.99||!Number.isInteger(stock)||stock<0)return json(res,400,{error:'invalid_product_fields'});
    const product=await withTransaction(async c=>{const q=await c.query(`INSERT INTO marketplace_products(store_id,name,category,price,stock,state) SELECT s.id,$3,$4,$5,$6,'active' FROM marketplace_stores s WHERE s.id=$1 AND s.merchant_id=$2 AND s.state='approved' RETURNING id,store_id,name,category,price,stock,state`,[b.store_id,a.sub,name,category,price,stock]);if(!q.rowCount)throw Object.assign(new Error('approved_owned_store_not_found'),{status:404});await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('marketplace',$1,$2,'product.created',$3)`,[q.rows[0].id,a.sub,JSON.stringify({store_id:q.rows[0].store_id,name,category,price,stock})]);return q.rows[0];});return json(res,201,{product});
  }
  if(method==='GET'&&path==='/v1/marketplace/stores'){const q=await pool.query(`SELECT id,name,category,delivery_fee FROM marketplace_stores WHERE state='approved' ORDER BY name LIMIT 200`);return json(res,200,{stores:q.rows});}
  const storeProducts=path.match(/^\/v1\/marketplace\/stores\/([0-9a-f-]+)\/products$/i);
  if(method==='GET'&&storeProducts){const q=await pool.query(`SELECT p.id,p.name,p.category,p.price,p.stock FROM marketplace_products p JOIN marketplace_stores s ON s.id=p.store_id WHERE p.store_id=$1 AND p.state='active' AND s.state='approved' AND p.stock>0 ORDER BY p.name LIMIT 200`,[storeProducts[1]]);return json(res,200,{products:q.rows});}
  if(method==='POST' && path==='/v1/marketplace/orders'){
    const a=await needAuth(req,res,['customer']);if(!a)return;const b=await body(req);
    if(!b.store_id||!Array.isArray(b.items)||!b.items.length||b.items.length>50)return json(res,400,{error:'store_and_order_items_required'});
    const quantities=new Map();for(const item of b.items){const quantity=Number(item.quantity);if(!item.product_id||!Number.isInteger(quantity)||quantity<1)return json(res,400,{error:'invalid_order_item'});const total=(quantities.get(item.product_id)||0)+quantity;if(total>100)return json(res,400,{error:'invalid_order_item_quantity'});quantities.set(item.product_id,total);}const normalized=[...quantities.entries()].map(([product_id,quantity])=>({product_id,quantity}));
    const c=await pool.connect();try{await c.query('BEGIN');const out=await withIdempotency(c,a.sub,req.headers['idempotency-key'],{store_id:b.store_id,items:normalized},async()=>{
      const ids=normalized.map(x=>x.product_id);const products=await c.query(`SELECT id,name,category,price,stock FROM marketplace_products WHERE store_id=$1 AND id=ANY($2::uuid[]) AND state='active' ORDER BY id FOR UPDATE`,[b.store_id,ids]);
      if(products.rowCount!==new Set(ids).size)throw Object.assign(new Error('product_unavailable'),{status:409});
      const byId=new Map(products.rows.map(x=>[x.id,x]));let subtotalCents=0;const snapshot=[];
      for(const item of normalized){const product=byId.get(item.product_id);if(!product||Number(product.stock)<item.quantity)throw Object.assign(new Error('insufficient_stock'),{status:409});const unitCents=Math.round(Number(product.price)*100);subtotalCents+=unitCents*item.quantity;snapshot.push({product_id:product.id,name:product.name,category:product.category,unit_price:unitCents/100,quantity:item.quantity});}
      const subtotal=subtotalCents/100;const number=`MG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const order=await c.query(`INSERT INTO marketplace_orders(order_number,customer_id,store_id,items,subtotal,delivery_fee,total_amount) SELECT $1,$2,s.id,$4,$5,s.delivery_fee,$5+s.delivery_fee FROM marketplace_stores s WHERE s.id=$3 AND s.state='approved' RETURNING id,order_number,state,total_amount,created_at`,[number,a.sub,b.store_id,JSON.stringify(snapshot),subtotal]);
      if(!order.rowCount)throw Object.assign(new Error('approved_store_not_found'),{status:404});
      for(const item of normalized)await c.query(`UPDATE marketplace_products SET stock=stock-$2,updated_at=now() WHERE id=$1`,[item.product_id,item.quantity]);
      await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('marketplace',$1,$2,'order.placed',$3)`,[order.rows[0].id,a.sub,JSON.stringify({item_count:normalized.length,subtotal})]);return order.rows[0];});
      await c.query('COMMIT');return json(res,201,{order:out});
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  const cancelOrder=path.match(/^\/v1\/marketplace\/orders\/([0-9a-f-]+)\/cancel$/i);
  if(method==='POST'&&cancelOrder){const a=await needAuth(req,res,['customer']);if(!a)return;const c=await pool.connect();try{await c.query('BEGIN');const old=await c.query(`SELECT id,items,state FROM marketplace_orders WHERE id=$1 AND customer_id=$2 FOR UPDATE`,[cancelOrder[1],a.sub]);if(!old.rowCount){await c.query('ROLLBACK');return json(res,404,{error:'order_not_found'});}if(!['placed','confirmed'].includes(old.rows[0].state)){await c.query('ROLLBACK');return json(res,409,{error:'order_cannot_be_cancelled'});}const q=await c.query(`UPDATE marketplace_orders SET state='cancelled',updated_at=now() WHERE id=$1 AND customer_id=$2 AND state IN ('placed','confirmed') RETURNING id,order_number,state,updated_at`,[cancelOrder[1],a.sub]);if(!q.rowCount){await c.query('ROLLBACK');return json(res,409,{error:'order_cannot_be_cancelled'});}const items=Array.isArray(old.rows[0].items)?old.rows[0].items:[];for(const item of items){if(item.product_id&&Number.isInteger(Number(item.quantity))&&Number(item.quantity)>0)await c.query(`UPDATE marketplace_products SET stock=stock+$2,updated_at=now() WHERE id=$1`,[item.product_id,Number(item.quantity)]);}await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('marketplace',$1,$2,'order.cancelled',$3)`,[q.rows[0].id,a.sub,JSON.stringify({inventory_restored:items.length})]);await c.query('COMMIT');return json(res,200,{order:q.rows[0],inventory_restored:true});}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
  if(method==='POST' && path==='/v1/marketplace/orders/assign'){
    const a=await needAuth(req,res,['merchant']); if(!a)return; const b=await body(req); if(!b.order_id||!b.courier_id)return json(res,400,{error:'order_and_courier_required'});
    const order=await withTransaction(async c=>{const q=await c.query(`UPDATE marketplace_orders o SET courier_id=$3,state='assigned',updated_at=now() FROM marketplace_stores s WHERE o.id=$1 AND o.store_id=s.id AND s.merchant_id=$2 AND o.state='ready' AND o.courier_id IS NULL AND EXISTS(SELECT 1 FROM actors x WHERE x.id=$3 AND x.kind='courier' AND x.state='approved') RETURNING o.id,o.order_number,o.courier_id,o.state`,[b.order_id,a.sub,b.courier_id]);if(!q.rowCount)throw Object.assign(new Error('order_unavailable_or_courier_not_approved'),{status:409});await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('marketplace',$1,$2,'order.courier_assigned',$3)`,[q.rows[0].id,a.sub,JSON.stringify({courier_id:q.rows[0].courier_id})]);return q.rows[0];});return json(res,200,{order});
  }
  if(method==='GET'&&path==='/v1/admin/mobility/trips/open'){const a=await needAuth(req,res,['admin']);if(!a)return;const q=await pool.query(`SELECT t.id,t.pickup,t.destination,t.state,t.fare_amount,t.currency,t.created_at,c.display_name AS customer_name FROM mobility_trips t JOIN actors c ON c.id=t.customer_id WHERE t.state IN ('requested','offered') ORDER BY t.created_at ASC LIMIT 200`);return json(res,200,{trips:q.rows});}
  const setTripFare=path.match(/^\/v1\/admin\/mobility\/trips\/([0-9a-f-]+)\/fare$/i);
  if(method==='POST'&&setTripFare){const a=await needAuth(req,res,['admin']);if(!a)return;const b=await body(req);const amount=Number(b.amount);const currency=clean(b.currency||'EGP').toUpperCase();if(!Number.isFinite(amount)||amount<=0||amount>9999999999.99||!['EGP'].includes(currency))return json(res,400,{error:'invalid_trip_fare'});const trip=await withTransaction(async c=>{const old=await c.query(`SELECT id,fare_amount,currency FROM mobility_trips WHERE id=$1 AND state IN ('requested','offered') FOR UPDATE`,[setTripFare[1]]);if(!old.rowCount)throw Object.assign(new Error('trip_not_open_for_fare_override'),{status:409});const q=await c.query(`UPDATE mobility_trips SET fare_amount=$2,currency=$3,updated_at=now() WHERE id=$1 RETURNING id,fare_amount,currency,state,updated_at`,[setTripFare[1],amount,currency]);await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('mobility',$1,$2,'trip.fare_overridden',$3)`,[q.rows[0].id,a.sub,JSON.stringify({previous_fare:old.rows[0].fare_amount,fare_amount:q.rows[0].fare_amount,currency:q.rows[0].currency})]);return q.rows[0];});return json(res,200,{trip});}
  if(method==='GET'&&path==='/v1/admin/mobility/pricing'){const a=await needAuth(req,res,['admin']);if(!a)return;const q=await pool.query('SELECT base_fare,per_km,per_minute,minimum_fare,currency,updated_at FROM mobility_fare_settings WHERE id=1');return json(res,200,{settings:q.rows[0]||null});}
  if(method==='POST'&&path==='/v1/admin/mobility/pricing'){const a=await needAuth(req,res,['admin']);if(!a)return;const b=await body(req);const baseFare=Number(b.base_fare),perKm=Number(b.per_km),perMinute=Number(b.per_minute),minimum=Number(b.minimum_fare);if(![baseFare,perKm,perMinute,minimum].every(Number.isFinite)||[baseFare,perKm,perMinute,minimum].some(x=>x<0||x>1000000)||minimum<=0)return json(res,400,{error:'invalid_mobility_fare_settings'});const settings=await withTransaction(async c=>{const q=await c.query(`INSERT INTO mobility_fare_settings(id,base_fare,per_km,per_minute,minimum_fare,currency,updated_by,updated_at) VALUES(1,$1,$2,$3,$4,'EGP',$5,now()) ON CONFLICT(id) DO UPDATE SET base_fare=EXCLUDED.base_fare,per_km=EXCLUDED.per_km,per_minute=EXCLUDED.per_minute,minimum_fare=EXCLUDED.minimum_fare,currency='EGP',updated_by=EXCLUDED.updated_by,updated_at=now() RETURNING base_fare,per_km,per_minute,minimum_fare,currency,updated_at`,[baseFare,perKm,perMinute,minimum,a.sub]);await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('platform',$1,$2,'mobility.pricing_updated',$3)`,[a.sub,a.sub,JSON.stringify(q.rows[0])]);return q.rows[0];});return json(res,200,{settings});}
  if(method==='GET'&&path==='/v1/mobility/geocode'){const a=await needAuth(req,res,['customer']);if(!a)return;if(!(await enforceRateLimit(req,res,'mobility_geocode',5,60*1000)))return;const query=clean(url.searchParams.get('q'));if(query.length<3||query.length>160)return json(res,400,{error:'geocode_query_length_invalid'});const places=await mobilityGeocode(query);return json(res,200,{places,provider:'OpenStreetMap Nominatim'});}
  if(method==='GET'&&path==='/v1/mobility/estimate'){const a=await needAuth(req,res,['customer']);if(!a)return;if(!(await enforceRateLimit(req,res,'mobility_estimate',20,60*1000)))return;const pickup={latitude:url.searchParams.get('pickup_latitude'),longitude:url.searchParams.get('pickup_longitude')},destination={latitude:url.searchParams.get('destination_latitude'),longitude:url.searchParams.get('destination_longitude')};const quote=await mobilityRouteQuote(pickup,destination);return json(res,200,{quote});}
  if(method==='GET'&&path==='/v1/admin/mobility/captains/online'){const a=await needAuth(req,res,['admin']);if(!a)return;const q=await pool.query(`SELECT a.id,a.display_name,a.phone_e164,p.latitude,p.longitude,p.last_seen_at,active.id AS active_trip_id FROM mobility_captain_presence p JOIN actors a ON a.id=p.captain_id AND a.kind='captain' AND a.state='approved' LEFT JOIN LATERAL (SELECT t.id FROM mobility_trips t WHERE t.captain_id=a.id AND t.state IN ('accepted','arriving','in_progress') ORDER BY t.updated_at DESC LIMIT 1) active ON true WHERE p.is_online=true AND p.last_seen_at>now()-interval '90 seconds' ORDER BY p.last_seen_at DESC LIMIT 300`);return json(res,200,{captains:q.rows});}
  if(method==='GET' && path==='/v1/admin/commission-ledger'){const a=await needAuth(req,res,['admin']);if(!a)return;const service=clean(url.searchParams.get('service_code'));if(service&&!['mobility','carrier_delivery','marketplace'].includes(service))return json(res,400,{error:'invalid_service_code'});const limit=Math.min(200,Math.max(1,Number.parseInt(url.searchParams.get('limit')||'100',10)||100));const offset=Math.max(0,Number.parseInt(url.searchParams.get('offset')||'0',10)||0);const q=await pool.query(`SELECT id,service_code,source_record_id,gross_amount,commission_rate,commission_amount,provider_net_amount,currency,settlement_state,created_at FROM commission_ledger WHERE ($1='' OR service_code=$1) ORDER BY created_at DESC LIMIT $2 OFFSET $3`,[service,limit,offset]);return json(res,200,{entries:q.rows,limit,offset});}
  if(method==='GET' && path==='/v1/admin/events'){const a=await needAuth(req,res,['admin']);if(!a)return;const service=clean(url.searchParams.get('service_code'));if(service&&!['platform','mobility','carrier_delivery','marketplace','projects'].includes(service))return json(res,400,{error:'invalid_service_code'});const limit=Math.min(200,Math.max(1,Number.parseInt(url.searchParams.get('limit')||'100',10)||100));const q=await pool.query(`SELECT id,service_code,record_id,actor_id,event_type,payload,created_at FROM service_events WHERE ($1='' OR service_code=$1) ORDER BY created_at DESC LIMIT $2`,[service,limit]);return json(res,200,{events:q.rows,limit});}
  if(method==='GET' && path==='/v1/admin/commission-settings'){const a=await needAuth(req,res,['admin']);if(!a)return;const q=await pool.query(`SELECT DISTINCT ON(service_code) service_code,rate_percent,currency,effective_from,effective_until FROM service_commission_settings WHERE effective_until IS NULL OR effective_until>now() ORDER BY service_code,effective_from DESC`);return json(res,200,{settings:q.rows});}
  if(method==='POST' && path==='/v1/admin/commission-settings'){const a=await needAuth(req,res,['admin']);if(!a)return;const b=await body(req);const service=clean(b.service_code),rate=Number(b.rate_percent);if(!['mobility','carrier_delivery','marketplace'].includes(service)||!Number.isFinite(rate)||rate<0||rate>100)return json(res,400,{error:'invalid_commission_setting'});const c=await pool.connect();try{await c.query('BEGIN');await c.query(`UPDATE service_commission_settings SET effective_until=now() WHERE service_code=$1 AND effective_until IS NULL`,[service]);const q=await c.query(`INSERT INTO service_commission_settings(service_code,rate_percent,created_by) VALUES($1,$2,$3) RETURNING service_code,rate_percent,currency,effective_from,effective_until`,[service,rate,a.sub]);await c.query('COMMIT');return json(res,201,{setting:q.rows[0]});}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
  if(method==='GET' && path==='/v1/carrier/couriers/approved'){const a=await needAuth(req,res,['carrier']);if(!a)return;const q=await pool.query(`SELECT id,display_name,phone_e164 FROM actors WHERE kind='courier' AND state='approved' ORDER BY display_name LIMIT 200`);return json(res,200,{couriers:q.rows});}
  if(method==='GET'&&path==='/v1/merchant/couriers/approved'){const a=await needAuth(req,res,['merchant']);if(!a)return;const q=await pool.query(`SELECT id,display_name,phone_e164 FROM actors WHERE kind='courier' AND state='approved' ORDER BY display_name LIMIT 200`);return json(res,200,{couriers:q.rows});}
  if(method==='GET' && path==='/v1/merchant/stores/mine'){const a=await needAuth(req,res,['merchant']);if(!a)return;const q=await pool.query(`SELECT id,name,category,state,created_at FROM marketplace_stores WHERE merchant_id=$1 ORDER BY created_at DESC LIMIT 100`,[a.sub]);return json(res,200,{stores:q.rows});}
  if(method==='GET'&&path==='/v1/admin/actors'){const a=await needAuth(req,res,['admin']);if(!a)return;const kind=clean(url.searchParams.get('kind')),state=clean(url.searchParams.get('state'));if(kind&&!['customer','captain','courier','carrier','merchant'].includes(kind))return json(res,400,{error:'invalid_actor_kind'});if(state&&!['pending','approved','active','suspended','inactive'].includes(state))return json(res,400,{error:'invalid_actor_state'});const limit=Math.min(200,Math.max(1,Number.parseInt(url.searchParams.get('limit')||'100',10)||100));const q=await pool.query(`SELECT id,kind,display_name,phone_e164,email,state,created_at,last_login_at FROM actors WHERE kind<>'admin' AND ($1='' OR kind=$1) AND ($2='' OR state=$2) ORDER BY created_at DESC LIMIT $3`,[kind,state,limit]);return json(res,200,{actors:q.rows,limit});}
  if(method==='GET' && path==='/v1/admin/overview'){
    const a=await needAuth(req,res,['admin']);if(!a)return;
    const [actors,trips,shipments,orders,ledger,applications,stores]=await Promise.all([
      pool.query(`SELECT kind,state,count(*)::int AS count FROM actors GROUP BY kind,state ORDER BY kind,state`),
      pool.query(`SELECT state,count(*)::int AS count FROM mobility_trips GROUP BY state ORDER BY state`),
      pool.query(`SELECT state,count(*)::int AS count FROM carrier_shipments GROUP BY state ORDER BY state`),
      pool.query(`SELECT state,count(*)::int AS count FROM marketplace_orders GROUP BY state ORDER BY state`),
      pool.query(`SELECT service_code,count(*)::int AS entries,COALESCE(sum(gross_amount),0)::numeric(14,2) AS gross,COALESCE(sum(commission_amount),0)::numeric(14,2) AS commission,COALESCE(sum(provider_net_amount),0)::numeric(14,2) AS provider_net FROM commission_ledger GROUP BY service_code ORDER BY service_code`),
      pool.query(`SELECT a.id,a.kind,a.display_name,a.phone_e164,a.email,a.created_at,COALESCE(p.profile,'{}'::jsonb) AS profile FROM actors a LEFT JOIN actor_profiles p ON p.actor_id=a.id WHERE a.state='pending' AND a.kind IN ('captain','courier','carrier','merchant') ORDER BY a.created_at ASC LIMIT 100`),
      pool.query(`SELECT s.id,s.name,s.category,s.merchant_id,s.created_at FROM marketplace_stores s WHERE s.state='pending' ORDER BY s.created_at ASC LIMIT 100`)
    ]);
    return json(res,200,{generated_at:new Date().toISOString(),actors:actors.rows,mobility:trips.rows,carrier_delivery:shipments.rows,marketplace:orders.rows,commission_ledger:ledger.rows,pending_partner_applications:applications.rows,pending_stores:stores.rows});
  }
  // Administrative approval: admin accounts must be provisioned manually by an operator.
  const actorReject=path.match(/^\/v1\/admin\/actors\/([0-9a-f-]+)\/reject$/i);
  if(method==='POST'&&actorReject){const a=await needAuth(req,res,['admin']);if(!a)return;const b=await body(req);const reason=clean(b.reason);if(reason.length<3||reason.length>500)return json(res,400,{error:'review_reason_required'});const actor=await withTransaction(async c=>{const q=await c.query(`UPDATE actors SET state='inactive',updated_at=now() WHERE id=$1 AND kind IN ('captain','courier','carrier','merchant') AND state='pending' RETURNING id,kind,display_name,state`,[actorReject[1]]);if(!q.rowCount)throw Object.assign(new Error('application_not_pending'),{status:409});await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('platform',$1,$2,'partner.rejected',$3)`,[q.rows[0].id,a.sub,JSON.stringify({reason})]);return q.rows[0];});return json(res,200,{actor});}
  const storeReject=path.match(/^\/v1\/admin\/marketplace\/stores\/([0-9a-f-]+)\/reject$/i);
  if(method==='POST'&&storeReject){const a=await needAuth(req,res,['admin']);if(!a)return;const b=await body(req);const reason=clean(b.reason);if(reason.length<3||reason.length>500)return json(res,400,{error:'review_reason_required'});const store=await withTransaction(async c=>{const q=await c.query(`UPDATE marketplace_stores SET state='inactive' WHERE id=$1 AND state='pending' RETURNING id,name,state`,[storeReject[1]]);if(!q.rowCount)throw Object.assign(new Error('store_not_pending'),{status:409});await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('marketplace',$1,$2,'store.rejected',$3)`,[q.rows[0].id,a.sub,JSON.stringify({reason})]);return q.rows[0];});return json(res,200,{store});}
  const actorState=path.match(/^\/v1\/admin\/actors\/([0-9a-f-]+)\/state$/i);
  if(method==='POST'&&actorState){
    const a=await needAuth(req,res,['admin']);if(!a)return;
    const b=await body(req),next=clean(b.state);
    if(!['approved','active','suspended','inactive'].includes(next))return json(res,400,{error:'invalid_account_state'});
    const actor=await withTransaction(async c=>{
      const identity=await c.query('SELECT kind FROM actors WHERE id=$1',[actorState[1]]);
      if(!identity.rowCount||identity.rows[0].kind==='admin')throw Object.assign(new Error('account_not_found_or_not_managed'),{status:404});
      if(identity.rows[0].kind==='captain'&&next==='approved')throw Object.assign(new Error('captain_reapproval_requires_document_verification'),{status:409});
      const captainSuspension=identity.rows[0].kind==='captain'&&['suspended','inactive'].includes(next);
      let affectedTrips=[];
      if(captainSuspension){
        const lockedTrips=await c.query(`SELECT t.id,t.state FROM mobility_trips t
          WHERE (t.captain_id=$1 AND t.state IN ('accepted','arriving','in_progress'))
             OR EXISTS(SELECT 1 FROM mobility_trip_offers o WHERE o.trip_id=t.id AND o.captain_id=$1 AND o.status='offered')
          ORDER BY t.id FOR UPDATE OF t`,[actorState[1]]);
        if(lockedTrips.rows.some(t=>['accepted','arriving','in_progress'].includes(t.state)))
          throw Object.assign(new Error('captain_has_active_trip'),{status:409});
      }
      const lockedActor=await c.query(`SELECT id,kind FROM actors WHERE id=$1 AND kind<>'admin' FOR UPDATE`,[actorState[1]]);
      if(!lockedActor.rowCount)throw Object.assign(new Error('account_not_found_or_not_managed'),{status:404});
      if(captainSuspension){
        await c.query('SELECT captain_id FROM mobility_captain_presence WHERE captain_id=$1 FOR UPDATE',[actorState[1]]);
        await c.query('UPDATE mobility_captain_presence SET is_online=false,latitude=NULL,longitude=NULL,updated_at=now() WHERE captain_id=$1',[actorState[1]]);
      }
      const q=await c.query(`UPDATE actors SET state=$2::record_state,token_version=token_version+1,updated_at=now()
        WHERE id=$1 AND kind<>'admin' AND state IN ('approved','active','suspended','inactive')
          AND ((kind='customer' AND $2::text IN ('active','suspended','inactive'))
            OR (kind IN ('courier','carrier','merchant') AND $2::text IN ('approved','suspended','inactive'))
            OR (kind='captain' AND $2::text IN ('suspended','inactive')))
        RETURNING id,kind,display_name,state`,[actorState[1],next]);
      if(!q.rowCount)throw Object.assign(new Error('account_not_found_or_not_managed'),{status:404});
      if(captainSuspension){
        const released=await c.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now()
          WHERE captain_id=$1 AND status='offered' RETURNING trip_id`,[actorState[1]]);
        affectedTrips=[...new Set(released.rows.map(x=>x.trip_id))];
        for(const tripId of affectedTrips)await c.query('SELECT dispatch_mobility_trip($1)',[tripId]);
      }
      await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload)
        VALUES('platform',$1,$2,'account.state_changed',$3)`,[q.rows[0].id,a.sub,JSON.stringify({state:next,released_offer_trips:affectedTrips.length})]);
      return q.rows[0];
    });
    return json(res,200,{actor});
  }
  if(method==='GET'&&path==='/v1/captain/documents/mine'){
    const a=await needPendingCaptainAuth(req,res);if(!a)return;
    if(!await requireCaptainDocuments(res))return;
    const q=await pool.query(`SELECT id,document_type,expected_content_type,byte_size,state,created_at,submitted_at,reviewed_at,rejection_reason FROM partner_documents WHERE applicant_actor_id=$1 ORDER BY created_at DESC LIMIT 20`,[a.sub]);
    return json(res,200,{documents:q.rows});
  }
  if(method==='POST'&&path==='/v1/captain/documents/upload-intent'){
    const a=await needPendingCaptainAuth(req,res);if(!a)return;
    if(!await requireCaptainDocuments(res))return;
    const b=await body(req),type=clean(b.document_type),contentType=clean(b.content_type),size=Number(b.byte_size);
    const {ALLOWED_TYPES,MAX_BYTES}=require('./document-storage');
    if(!['identity_document','vehicle_document','driving_license'].includes(type)||!ALLOWED_TYPES.has(contentType)||!Number.isSafeInteger(size)||size<1||size>MAX_BYTES)return json(res,400,{error:'document_upload_constraints_invalid'});
    const id=crypto.randomUUID(),objectKey=a.sub+'/'+type+'/'+crypto.randomUUID();
    const signed=captainDocumentStorage().presignPost(objectKey,contentType,size);
    const q=await pool.query(`INSERT INTO partner_documents(applicant_actor_id,document_type,object_key,expected_content_type,byte_size) VALUES($1,$2,$3,$4,$5) RETURNING id,document_type,expected_content_type,byte_size,state,created_at`,[a.sub,type,objectKey,contentType,size]);
    return json(res,201,{document:q.rows[0],upload:{url:signed.url,method:signed.method,fields:signed.fields,file_field:'file',content_length_range:signed.contentLengthRange,expires_in_seconds:signed.expiresIn}});
  }
  const captainDocumentComplete=path.match(/^\/v1\/captain\/documents\/([0-9a-f-]+)\/complete$/i);
  if(method==='POST'&&captainDocumentComplete){
    const a=await needPendingCaptainAuth(req,res);if(!a)return;
    if(!await requireCaptainDocuments(res))return;
    const initial=await pool.query(`SELECT id,object_key,expected_content_type,byte_size,state FROM partner_documents WHERE id=$1 AND applicant_actor_id=$2`,[captainDocumentComplete[1],a.sub]);
    if(!initial.rowCount)throw Object.assign(new Error('document_not_found'),{status:404});
    const doc=initial.rows[0];if(doc.state!=='upload_pending')throw Object.assign(new Error('document_not_pending_upload'),{status:409});
    // Perform remote object-store I/O before opening a database transaction; never hold row locks during network waits.
    const storage=captainDocumentStorage(),head=await storage.headObject(doc.object_key);
    if(head.size!==Number(doc.byte_size)||head.contentType.split(';')[0].trim().toLowerCase()!==doc.expected_content_type)throw Object.assign(new Error('document_metadata_mismatch'),{status:400});
    const file=await storage.readObject(doc.object_key);
    const {matchesFileSignature,sha256}=require('./document-storage');
    if(!matchesFileSignature(doc.expected_content_type,file.bytes))throw Object.assign(new Error('document_file_signature_invalid'),{status:400});
    const digest=sha256(file.bytes);
    // Finalize into a fresh server-only key. The captain's short-lived POST policy can
    // still overwrite the temporary key, but it can never mutate the reviewed object.
    const finalizedKey=a.sub+'/'+doc.document_type+'/'+crypto.randomUUID();
    await storage.putObject(finalizedKey,doc.expected_content_type,file.bytes);
    const finalizedHead=await storage.headObject(finalizedKey);
    if(finalizedHead.size!==file.size||finalizedHead.contentType.split(';')[0].trim().toLowerCase()!==doc.expected_content_type){
      try{await storage.deleteObject(finalizedKey);}catch{}
      throw Object.assign(new Error('document_finalization_verification_failed'),{status:503});
    }
    let result;
    try{
      result=await withTransaction(async c=>{
        const locked=await c.query(`SELECT id,object_key,expected_content_type,byte_size,state FROM partner_documents WHERE id=$1 AND applicant_actor_id=$2 FOR UPDATE`,[doc.id,a.sub]);
        if(!locked.rowCount)throw Object.assign(new Error('document_not_found'),{status:404});
        const current=locked.rows[0];
        if(current.state!=='upload_pending')throw Object.assign(new Error('document_not_pending_upload'),{status:409});
        if(current.object_key!==doc.object_key||current.expected_content_type!==doc.expected_content_type||Number(current.byte_size)!==Number(doc.byte_size))throw Object.assign(new Error('document_state_changed'),{status:409});
        const updated=await c.query(`UPDATE partner_documents SET object_key=$4,state='submitted',checksum_sha256=$3,submitted_at=now(),updated_at=now() WHERE id=$1 AND applicant_actor_id=$2 AND state='upload_pending' RETURNING id,document_type,expected_content_type,byte_size,state,submitted_at`,[doc.id,a.sub,digest,finalizedKey]);
        if(!updated.rowCount)throw Object.assign(new Error('document_state_changed'),{status:409});
        await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('platform',$1,$2,'captain.document_submitted',$3)`,[doc.id,a.sub,JSON.stringify({document_type:doc.document_type})]);
        return updated.rows[0];
      });
    }catch(error){
      try{await storage.deleteObject(finalizedKey);}catch{}
      throw error;
    }
    try{await storage.deleteObject(doc.object_key);}catch{/* private temporary object is covered by provider lifecycle cleanup */}

    return json(res,200,{document:result});
  }
  if(method==='GET'&&path==='/v1/admin/captain-documents'){
    const a=await needAuth(req,res,['admin']);if(!a)return;
    if(!await requireCaptainDocuments(res))return;
    const state=clean(url.searchParams.get('state')||'submitted');
    if(!['submitted','verified','rejected'].includes(state))return json(res,400,{error:'invalid_document_state'});
    const q=await pool.query(`SELECT d.id,d.applicant_actor_id,a.display_name,d.document_type,d.expected_content_type,d.byte_size,d.checksum_sha256,d.state,d.created_at,d.submitted_at,d.reviewed_at,d.rejection_reason FROM partner_documents d JOIN actors a ON a.id=d.applicant_actor_id WHERE d.state=$1 ORDER BY d.submitted_at ASC NULLS LAST LIMIT 100`,[state]);
    return json(res,200,{documents:q.rows});
  }
  const captainDocumentPreview=path.match(/^\/v1\/admin\/captain-documents\/([0-9a-f-]+)\/preview$/i);
  if(method==='GET'&&captainDocumentPreview){
    const a=await needAuth(req,res,['admin']);if(!a)return;
    if(!await requireCaptainDocuments(res))return;
    const q=await pool.query(`SELECT object_key,state FROM partner_documents WHERE id=$1 AND state IN ('submitted','verified','rejected')`,[captainDocumentPreview[1]]);
    if(!q.rowCount)return json(res,404,{error:'document_not_available'});
    const signed=captainDocumentStorage().presignGet(q.rows[0].object_key);
    return json(res,200,{preview:{url:signed.url,expires_in_seconds:signed.expiresIn}});
  }
  const captainDocumentReview=path.match(/^\/v1\/admin\/captain-documents\/([0-9a-f-]+)\/review$/i);
  if(method==='POST'&&captainDocumentReview){
    const a=await needAuth(req,res,['admin']);if(!a)return;
    if(!await requireCaptainDocuments(res))return;
    const b=await body(req),decision=clean(b.decision),reason=clean(b.reason);
    if(!['verified','rejected'].includes(decision)||(decision==='rejected'&&(reason.length<3||reason.length>500))||(decision==='verified'&&reason))return json(res,400,{error:'invalid_document_review'});
    const result=await withTransaction(async c=>{
      const q=await c.query(`SELECT d.id,d.applicant_actor_id,d.document_type,d.state,a.kind,a.state AS applicant_state FROM partner_documents d JOIN actors a ON a.id=d.applicant_actor_id WHERE d.id=$1 FOR UPDATE OF d,a`,[captainDocumentReview[1]]);
      if(!q.rowCount||q.rows[0].kind!=='captain')throw Object.assign(new Error('document_not_found'),{status:404});
      const doc=q.rows[0];if(doc.state!=='submitted')throw Object.assign(new Error('document_not_submitted'),{status:409});
      const updated=await c.query(`UPDATE partner_documents SET state=$2,reviewed_at=now(),reviewer_actor_id=$3,rejection_reason=$4,updated_at=now() WHERE id=$1 AND state='submitted' RETURNING id,document_type,state,reviewed_at,rejection_reason`,[doc.id,decision,a.sub,decision==='rejected'?reason:null]);
      await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('platform',$1,$2,$3,$4)`,[doc.applicant_actor_id,a.sub,'captain.document_'+decision,JSON.stringify({document_id:doc.id,document_type:doc.document_type,reason:decision==='rejected'?reason:undefined})]);
      let approved=false;
      if(decision==='verified'&&doc.applicant_state==='pending'){
        const required=await c.query(`SELECT count(DISTINCT document_type)::int AS count FROM partner_documents WHERE applicant_actor_id=$1 AND state='verified' AND document_type IN ('identity_document','vehicle_document')`,[doc.applicant_actor_id]);
        if(required.rows[0].count===2){
          const actor=await c.query(`UPDATE actors SET state='approved',updated_at=now() WHERE id=$1 AND kind='captain' AND state='pending' RETURNING id,kind,state`,[doc.applicant_actor_id]);
          if(actor.rowCount){approved=true;await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('platform',$1,$2,'partner.approved',$3)`,[actor.rows[0].id,a.sub,JSON.stringify({kind:'captain',document_verification:true})]);}
        }
      }
      return {document:updated.rows[0],captain_approved:approved};
    });
    return json(res,200,result);
  }
  const actorApproval=path.match(/^\/v1\/admin\/actors\/([0-9a-f-]+)\/approve$/i);
  if(method==='POST' && actorApproval){const a=await needAuth(req,res,['admin']);if(!a)return;const actor=await withTransaction(async c=>{const pending=await c.query(`SELECT id,kind FROM actors WHERE id=$1 AND state='pending' AND kind IN ('captain','courier','carrier','merchant') FOR UPDATE`,[actorApproval[1]]);if(!pending.rowCount)throw Object.assign(new Error('application_not_pending'),{status:409});if(pending.rows[0].kind==='captain')throw Object.assign(new Error('captain_document_verification_not_available'),{status:409});const q=await c.query(`UPDATE actors SET state='approved',updated_at=now() WHERE id=$1 AND state='pending' RETURNING id,kind,display_name,state`,[actorApproval[1]]);if(!q.rowCount)throw Object.assign(new Error('application_not_pending'),{status:409});await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('platform',$1,$2,'partner.approved',$3)`,[q.rows[0].id,a.sub,JSON.stringify({kind:q.rows[0].kind})]);return q.rows[0];});return json(res,200,{actor});}
  const storeApproval=path.match(/^\/v1\/admin\/marketplace\/stores\/([0-9a-f-]+)\/approve$/i);
  if(method==='POST' && storeApproval){const a=await needAuth(req,res,['admin']);if(!a)return;const store=await withTransaction(async c=>{const q=await c.query(`UPDATE marketplace_stores SET state='approved' WHERE id=$1 AND state='pending' RETURNING id,name,state`,[storeApproval[1]]);if(!q.rowCount)throw Object.assign(new Error('store_not_pending'),{status:409});await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type) VALUES('marketplace',$1,$2,'store.approved')`,[q.rows[0].id,a.sub]);return q.rows[0];});return json(res,200,{store});}
  // Merchant controls preparation; assigned courier controls fulfilment. Every change is recorded.
  const orderStatus=path.match(/^\/v1\/marketplace\/orders\/([0-9a-f-]+)\/status$/i);
  if(method==='POST' && orderStatus){const a=await needAuth(req,res,['merchant','courier']);if(!a)return;const b=await body(req);const next=clean(b.state);if(!((a.kind==='merchant'&&['confirmed','preparing','ready','cancelled'].includes(next))||(a.kind==='courier'&&['picked_up','in_transit','delivered'].includes(next))))return json(res,400,{error:'invalid_state_for_role'});const result=await withTransaction(async c=>{let q;if(a.kind==='merchant')q=await c.query(`UPDATE marketplace_orders o SET state=$3,updated_at=now() FROM marketplace_stores s WHERE o.id=$1 AND o.store_id=s.id AND s.merchant_id=$2 AND ((o.state='placed' AND $3 IN ('confirmed','cancelled')) OR (o.state='confirmed' AND $3 IN ('preparing','cancelled')) OR (o.state='preparing' AND $3='ready')) RETURNING o.id,o.order_number,o.state,o.updated_at,o.items`,[orderStatus[1],a.sub,next]);else q=await c.query(`UPDATE marketplace_orders SET state=$3,delivered_at=CASE WHEN $3='delivered' THEN now() ELSE delivered_at END,updated_at=now() WHERE id=$1 AND courier_id=$2 AND ((state='assigned' AND $3='picked_up') OR (state='picked_up' AND $3='in_transit') OR (state='in_transit' AND $3='delivered')) RETURNING id,order_number,state,updated_at`,[orderStatus[1],a.sub,next]);if(!q.rowCount)throw Object.assign(new Error('order_transition_not_allowed'),{status:409});let inventoryRestored=false;if(a.kind==='merchant'&&next==='cancelled'){const items=Array.isArray(q.rows[0].items)?q.rows[0].items:[];for(const item of items){const quantity=Number(item.quantity);if(!item.product_id||!Number.isSafeInteger(quantity)||quantity<1)throw Object.assign(new Error('order_inventory_snapshot_invalid'),{status:409});const restored=await c.query(`UPDATE marketplace_products SET stock=stock+$2,updated_at=now() WHERE id=$1`,[item.product_id,quantity]);if(restored.rowCount!==1)throw Object.assign(new Error('order_inventory_product_missing'),{status:409});}if(!items.length)throw Object.assign(new Error('order_inventory_snapshot_missing'),{status:409});inventoryRestored=true;}await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('marketplace',$1,$2,$3,$4)`,[q.rows[0].id,a.sub,`order.${next}`,JSON.stringify({state:next,inventory_restored:inventoryRestored})]);const commission=next==='delivered'?await accrueCommissionSafely(c,'marketplace',q.rows[0].id):null;const {items,...order}=q.rows[0];return {order,commission};});return json(res,200,result);}
  const shipmentStatus=path.match(/^\/v1\/carrier\/shipments\/([0-9a-f-]+)\/status$/i);
  if(method==='POST' && shipmentStatus){const a=await needAuth(req,res,['carrier','courier']);if(!a)return;const b=await body(req);const next=clean(b.state);if(!((a.kind==='carrier'&&['failed','returned'].includes(next))||(a.kind==='courier'&&['picked_up','in_transit','delivered','failed','returned'].includes(next))))return json(res,400,{error:'invalid_state_for_role'});const result=await withTransaction(async c=>{let q;if(a.kind==='carrier')q=await c.query(`UPDATE carrier_shipments SET state=$3,updated_at=now() WHERE id=$1 AND carrier_id=$2 AND state IN ('created','assigned','picked_up','in_transit') RETURNING id,tracking_code,state,updated_at`,[shipmentStatus[1],a.sub,next]);else q=await c.query(`UPDATE carrier_shipments SET state=$3,delivered_at=CASE WHEN $3='delivered' THEN now() ELSE delivered_at END,updated_at=now() WHERE id=$1 AND courier_id=$2 AND ((state='assigned' AND $3='picked_up') OR (state='picked_up' AND $3='in_transit') OR (state='in_transit' AND $3 IN ('delivered','failed')) OR (state='delivered' AND $3='returned')) RETURNING id,tracking_code,state,updated_at`,[shipmentStatus[1],a.sub,next]);if(!q.rowCount)throw Object.assign(new Error('shipment_transition_not_allowed'),{status:409});await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('carrier_delivery',$1,$2,$3,$4)`,[q.rows[0].id,a.sub,`shipment.${next}`,JSON.stringify({state:next})]);const commission=next==='delivered'?await accrueCommissionSafely(c,'carrier_delivery',q.rows[0].id):null;return {shipment:q.rows[0],commission};});return json(res,200,result);}
  const events=path.match(/^\/v1\/(mobility\/trips|carrier\/shipments|marketplace\/orders)\/([0-9a-f-]+)\/events$/i);
  if(method==='GET' && events){const a=await needAuth(req,res);if(!a)return;const svc=events[1].startsWith('mobility')?'mobility':events[1].startsWith('carrier')?'carrier_delivery':'marketplace';const id=events[2];
    const own=svc==='mobility'?`EXISTS(SELECT 1 FROM mobility_trips t WHERE t.id=$1 AND (t.customer_id=$2 OR t.captain_id=$2))`:svc==='carrier_delivery'?`EXISTS(SELECT 1 FROM carrier_shipments s WHERE s.id=$1 AND (s.carrier_id=$2 OR s.courier_id=$2))`:`EXISTS(SELECT 1 FROM marketplace_orders o JOIN marketplace_stores st ON st.id=o.store_id WHERE o.id=$1 AND (o.customer_id=$2 OR o.courier_id=$2 OR st.merchant_id=$2))`;
    const q=await pool.query(`SELECT id,event_type,payload,created_at FROM service_events WHERE service_code=$3 AND record_id=$1 AND ${own} ORDER BY created_at ASC LIMIT 200`,[id,a.sub,svc]);return json(res,200,{events:q.rows});}
  if(method==='GET' && path==='/v1/marketplace/orders/mine'){
    const a=await needAuth(req,res,['customer']); if(!a)return; const q=await pool.query(`SELECT id,order_number,store_id,items,total_amount,state,created_at,updated_at FROM marketplace_orders WHERE customer_id=$1 ORDER BY created_at DESC LIMIT 100`,[a.sub]); return json(res,200,{orders:q.rows});
  }
  if(method==='GET' && path==='/v1/carrier/shipments/mine'){
    const a=await needAuth(req,res,['carrier']); if(!a)return; const q=await pool.query(`SELECT id,tracking_code,courier_id,state,created_at,updated_at,delivered_at FROM carrier_shipments WHERE carrier_id=$1 ORDER BY created_at DESC LIMIT 100`,[a.sub]); return json(res,200,{shipments:q.rows});
  }
  const track=path.match(/^\/v1\/track\/([A-Za-z0-9-]{8,80})$/);
  if(method==='GET' && track){const q=await pool.query(`SELECT tracking_code,state,created_at,updated_at,delivered_at FROM carrier_shipments WHERE tracking_code=$1`,[track[1]]); if(!q.rowCount)return json(res,404,{error:'tracking_not_found'});return json(res,200,{tracking:q.rows[0]});}
  return json(res,404,{error:'not_found'});
}
const server=http.createServer(async(req,res)=>{const requestId=crypto.randomUUID();res.setHeader('x-request-id',requestId);try{await route(req,res);}catch(e){if(res.headersSent)return res.destroy();const codeMap={'23505':[409,'conflict'],'40001':[409,'conflict'],'42501':[403,'forbidden'],'23514':[400,'invalid_data'],'23502':[400,'invalid_data'],'23503':[400,'related_record_missing'],'22P02':[400,'invalid_data'],'22001':[400,'invalid_data']};const mapped=codeMap[e.code];const status=e.status||(mapped?mapped[0]:500);const error=e.status?e.message:(mapped?mapped[1]:'internal_error');console.error(JSON.stringify({request_id:requestId,status,code:e.code||'application_error'}));json(res,status,{error,request_id:requestId});}});
server.requestTimeout=15000;server.headersTimeout=10000;server.keepAliveTimeout=5000;server.timeout=30000;server.maxRequestsPerSocket=1000;
server.listen(PORT,()=>console.log(`Elmagd API listening on ${PORT}`));
// Offers expire after 30 seconds. Sweep independently of customer/captain page polling,
// so an abandoned or offline captain's expired offer is promptly reassigned.
let offerSweepInFlight=false;
let offerSweepPromise=Promise.resolve();
const offerSweepTimer=setInterval(()=>{
  if(offerSweepInFlight)return;
  offerSweepInFlight=true;
  offerSweepPromise=pool.query('SELECT dispatch_expired_mobility_offers()')
    .catch(e=>console.error(JSON.stringify({event:'mobility_offer_sweep_failed',code:e.code||'application_error'})))
    .finally(()=>{offerSweepInFlight=false;});
},5000);
offerSweepTimer.unref();
const shutdown=()=>{clearInterval(offerSweepTimer);server.close(async()=>{await offerSweepPromise;await pool.end();process.exit(0);});};process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
