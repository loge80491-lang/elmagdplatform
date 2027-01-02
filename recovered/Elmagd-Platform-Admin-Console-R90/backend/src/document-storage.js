'use strict';
const crypto = require('node:crypto');
const ALLOWED_TYPES = new Set(['application/pdf','image/jpeg','image/png']);
const MAX_BYTES = 10 * 1024 * 1024;
const encode = value => encodeURIComponent(value).replace(/[!'()*]/g,c=>'%' + c.charCodeAt(0).toString(16).toUpperCase());
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const hmac = (key,value,encoding) => crypto.createHmac('sha256',key).update(value).digest(encoding);
const utc = date => date.toISOString().replace(/[:-]|\.\d{3}/g,'');
const signingKey = (secret,date,region) => hmac(hmac(hmac(hmac('AWS4'+secret,date),region),'s3'),'aws4_request');
function loadConfig(env=process.env){
 const names=['DOCUMENT_STORAGE_ENDPOINT','DOCUMENT_STORAGE_REGION','DOCUMENT_STORAGE_BUCKET','DOCUMENT_STORAGE_ACCESS_KEY_ID','DOCUMENT_STORAGE_SECRET_ACCESS_KEY'];
 if(names.some(n=>!String(env[n]||'').trim()))throw Object.assign(new Error('document_storage_not_configured'),{status:503});
 let endpoint;try{endpoint=new URL(env.DOCUMENT_STORAGE_ENDPOINT);}catch{throw Object.assign(new Error('document_storage_configuration_invalid'),{status:503});}
 if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash)throw Object.assign(new Error('document_storage_configuration_invalid'),{status:503});
 const ttl=Number(env.DOCUMENT_UPLOAD_URL_TTL_SECONDS||120),encryption=String(env.DOCUMENT_ENCRYPTION||'AES256');
 if(!Number.isInteger(ttl)||ttl<60||ttl>300||!['AES256','aws:kms'].includes(encryption)||(encryption==='aws:kms'&&!String(env.DOCUMENT_KMS_KEY_ID||'').trim()))throw Object.assign(new Error('document_storage_configuration_invalid'),{status:503});
 return {endpoint,region:env.DOCUMENT_STORAGE_REGION,bucket:env.DOCUMENT_STORAGE_BUCKET,accessKey:env.DOCUMENT_STORAGE_ACCESS_KEY_ID,secretKey:env.DOCUMENT_STORAGE_SECRET_ACCESS_KEY,ttl,encryption,kmsKeyId:env.DOCUMENT_KMS_KEY_ID||''};
}
function createDocumentStorage(env=process.env,fetchImpl=globalThis.fetch){
 const cfg=loadConfig(env);if(typeof fetchImpl!=='function')throw Object.assign(new Error('document_storage_unavailable'),{status:503});
 function objectUrl(key){
  if(typeof key!=='string'||!/^[a-f0-9-]{36}\/(identity_document|vehicle_document|driving_license)\/[a-f0-9-]{36}$/.test(key))throw Object.assign(new Error('document_object_key_invalid'),{status:400});
  const url=new URL(cfg.endpoint),prefix=url.pathname.replace(/\/$/,'');url.pathname=prefix+'/'+encode(cfg.bucket)+'/'+key.split('/').map(encode).join('/');return url;
 }
 function presign(method,key,options={}){
  const url=objectUrl(key),now=new Date(),amzDate=utc(now),date=amzDate.slice(0,8),scope=date+'/'+cfg.region+'/s3/aws4_request';
  const headers={host:url.host};
  if(method==='PUT'){headers['content-type']=options.contentType;headers['x-amz-server-side-encryption']=cfg.encryption;if(cfg.kmsKeyId)headers['x-amz-server-side-encryption-aws-kms-key-id']=cfg.kmsKeyId;}
  const signedHeaders=Object.keys(headers).sort().join(';'),canonicalHeaders=Object.keys(headers).sort().map(k=>k+':'+String(headers[k]).trim().replace(/\s+/g,' ')+'\n').join('');
  const query=new URLSearchParams({'X-Amz-Algorithm':'AWS4-HMAC-SHA256','X-Amz-Credential':cfg.accessKey+'/'+scope,'X-Amz-Date':amzDate,'X-Amz-Expires':String(options.expires||cfg.ttl),'X-Amz-SignedHeaders':signedHeaders});
  const canonicalQuery=[...query.entries()].sort(([a,av],[b,bv])=>a.localeCompare(b)||av.localeCompare(bv)).map(([k,v])=>encode(k)+'='+encode(v)).join('&');
  const canonicalRequest=[method,url.pathname,canonicalQuery,canonicalHeaders,signedHeaders,'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign=['AWS4-HMAC-SHA256',amzDate,scope,sha256(canonicalRequest)].join('\n');
  const signature=hmac(signingKey(cfg.secretKey,date,cfg.region),stringToSign,'hex');url.search=canonicalQuery+'&X-Amz-Signature='+signature;
  return {url:url.toString(),headers:Object.fromEntries(Object.entries(headers).filter(([k])=>k!=='host')),expiresIn:Number(options.expires||cfg.ttl)};
 }
 async function signedRead(method,key,range){
  const url=objectUrl(key),now=new Date(),amzDate=utc(now),date=amzDate.slice(0,8),payloadHash='UNSIGNED-PAYLOAD';
  const headers={host:url.host,'x-amz-content-sha256':payloadHash,'x-amz-date':amzDate};if(range)headers.range=range;
  const signedHeaders=Object.keys(headers).sort().join(';'),canonicalHeaders=Object.keys(headers).sort().map(k=>k+':'+String(headers[k]).trim()+'\n').join('');
  const canonicalRequest=[method,url.pathname,'',canonicalHeaders,signedHeaders,payloadHash].join('\n'),scope=date+'/'+cfg.region+'/s3/aws4_request';
  const stringToSign=['AWS4-HMAC-SHA256',amzDate,scope,sha256(canonicalRequest)].join('\n');
  headers.authorization='AWS4-HMAC-SHA256 Credential='+cfg.accessKey+'/'+scope+', SignedHeaders='+signedHeaders+', Signature='+hmac(signingKey(cfg.secretKey,date,cfg.region),stringToSign,'hex');
  try{return await fetchImpl(url,{method,headers,signal:AbortSignal.timeout(8000),redirect:'error'});}catch{throw Object.assign(new Error('document_storage_unavailable'),{status:503});}
 }
 async function putObject(key,contentType,bytes){
  if(!ALLOWED_TYPES.has(contentType)||!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>MAX_BYTES)throw Object.assign(new Error('document_upload_constraints_invalid'),{status:400});
  const url=objectUrl(key),now=new Date(),amzDate=utc(now),date=amzDate.slice(0,8),payloadHash=sha256(bytes);
  const headers={host:url.host,'content-type':contentType,'x-amz-content-sha256':payloadHash,'x-amz-date':amzDate,'x-amz-server-side-encryption':cfg.encryption};
  if(cfg.kmsKeyId)headers['x-amz-server-side-encryption-aws-kms-key-id']=cfg.kmsKeyId;
  const signedHeaders=Object.keys(headers).sort().join(';'),canonicalHeaders=Object.keys(headers).sort().map(k=>k+':'+String(headers[k]).trim().replace(/\s+/g,' ')+'\n').join('');
  const canonicalRequest=['PUT',url.pathname,'',canonicalHeaders,signedHeaders,payloadHash].join('\n'),scope=date+'/'+cfg.region+'/s3/aws4_request';
  const stringToSign=['AWS4-HMAC-SHA256',amzDate,scope,sha256(canonicalRequest)].join('\n');
  headers.authorization='AWS4-HMAC-SHA256 Credential='+cfg.accessKey+'/'+scope+', SignedHeaders='+signedHeaders+', Signature='+hmac(signingKey(cfg.secretKey,date,cfg.region),stringToSign,'hex');
  try{
    const response=await fetchImpl(url,{method:'PUT',headers,body:bytes,signal:AbortSignal.timeout(15000),redirect:'error'});
    if(!response.ok)throw Object.assign(new Error('document_storage_unavailable'),{status:503});
  }catch(error){if(error.status)throw error;throw Object.assign(new Error('document_storage_unavailable'),{status:503});}
 }

 return Object.freeze({
  presignPut(key,contentType,byteSize){if(!ALLOWED_TYPES.has(contentType)||!Number.isInteger(byteSize)||byteSize<1||byteSize>MAX_BYTES)throw Object.assign(new Error('document_upload_constraints_invalid'),{status:400});return presign('PUT',key,{contentType});},
  presignPost(key,contentType,byteSize){
    if(!ALLOWED_TYPES.has(contentType)||!Number.isInteger(byteSize)||byteSize<1||byteSize>MAX_BYTES)throw Object.assign(new Error('document_upload_constraints_invalid'),{status:400});
    const target=objectUrl(key),now=new Date(),amzDate=utc(now),date=amzDate.slice(0,8),scope=date+'/'+cfg.region+'/s3/aws4_request';
    const credential=cfg.accessKey+'/'+scope,expires=new Date(now.getTime()+cfg.ttl*1000).toISOString();
    const fields={
      key,
      'Content-Type':contentType,
      'x-amz-algorithm':'AWS4-HMAC-SHA256',
      'x-amz-credential':credential,
      'x-amz-date':amzDate,
      'x-amz-server-side-encryption':cfg.encryption
    };
    const conditions=[
      {'bucket':cfg.bucket},
      {'key':key},
      {'Content-Type':contentType},
      {'x-amz-algorithm':'AWS4-HMAC-SHA256'},
      {'x-amz-credential':credential},
      {'x-amz-date':amzDate},
      {'x-amz-server-side-encryption':cfg.encryption},
      ['content-length-range',1,MAX_BYTES+64*1024]
    ];
    if(cfg.kmsKeyId){fields['x-amz-server-side-encryption-aws-kms-key-id']=cfg.kmsKeyId;conditions.push({'x-amz-server-side-encryption-aws-kms-key-id':cfg.kmsKeyId});}
    const policy=Buffer.from(JSON.stringify({expiration:expires,conditions})).toString('base64');
    fields.policy=policy;
    fields['x-amz-signature']=hmac(signingKey(cfg.secretKey,date,cfg.region),policy,'hex');
    return {url:target.origin+target.pathname,method:'POST',fields,expiresIn:cfg.ttl,contentLengthRange:{min:1,max:MAX_BYTES+64*1024}};
  },
  presignGet(key){return presign('GET',key,{expires:60});},
  async putObject(key,contentType,bytes){return putObject(key,contentType,bytes);},
  async deleteObject(key){const r=await signedRead('DELETE',key);if(!r.ok&&r.status!==404)throw Object.assign(new Error('document_storage_unavailable'),{status:503});return true;},
  async headObject(key){const r=await signedRead('HEAD',key);if(!r.ok)throw Object.assign(new Error(r.status===404?'document_object_missing':'document_storage_unavailable'),{status:r.status===404?409:503});return {size:Number(r.headers.get('content-length')),contentType:r.headers.get('content-type')||''};},
  async readPrefix(key){const r=await signedRead('GET',key,'bytes=0-15');if(!r.ok&&r.status!==206)throw Object.assign(new Error('document_storage_unavailable'),{status:503});return Buffer.from(await r.arrayBuffer()).subarray(0,16);},
  async readObject(key, maxBytes=MAX_BYTES) {
    const head=await this.headObject(key);
    if(!Number.isInteger(head.size)||head.size<1||head.size>maxBytes)throw Object.assign(new Error('document_size_mismatch'),{status:400});
    const response=await signedRead('GET',key);
    if(!response.ok)throw Object.assign(new Error('document_storage_unavailable'),{status:503});
    const declaredHeader=response.headers.get('content-length');
    const declared=declaredHeader===null?null:Number(declaredHeader);
    if(declared!==null&&(!Number.isSafeInteger(declared)||declared!==head.size||declared>maxBytes)) {
      try { await response.body?.cancel(); } catch {}
      throw Object.assign(new Error('document_size_mismatch'),{status:400});
    }
    const chunks=[];let total=0;
    if(response.body&&typeof response.body.getReader==='function'){
      const reader=response.body.getReader();
      try {
        while(true){
          const {done,value}=await reader.read();
          if(done)break;
          const chunk=Buffer.from(value);
          total+=chunk.length;
          if(total>maxBytes||total>head.size){
            try { await reader.cancel(); } catch {}
            throw Object.assign(new Error('document_size_mismatch'),{status:400});
          }
          chunks.push(chunk);
        }
      } finally { try { reader.releaseLock(); } catch {} }
    } else {
      const chunk=Buffer.from(await response.arrayBuffer());
      total=chunk.length;
      if(total>maxBytes||total>head.size)throw Object.assign(new Error('document_size_mismatch'),{status:400});
      chunks.push(chunk);
    }
    if(total!==head.size)throw Object.assign(new Error('document_size_mismatch'),{status:400});
    const bytes=Buffer.concat(chunks,total);
    return {bytes,contentType:head.contentType,size:head.size};
  },
 });
}
function matchesFileSignature(type,bytes){
 if(!Buffer.isBuffer(bytes))bytes=Buffer.from(bytes||[]);
 if(type==='application/pdf')return bytes.subarray(0,5).toString('ascii')==='%PDF-';
 if(type==='image/jpeg')return bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
 if(type==='image/png')return bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 return false;
}
module.exports={createDocumentStorage,loadConfig,matchesFileSignature,ALLOWED_TYPES,MAX_BYTES,sha256};
