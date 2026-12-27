'use strict';
const {hashPassword}=require('../src/security');
const {databaseSslConfig}=require('../src/database-config');
const required=['DATABASE_URL','ADMIN_DISPLAY_NAME','ADMIN_EMAIL','ADMIN_PASSWORD'];
for(const k of required)if(!process.env[k]){console.error(`Missing ${k}`);process.exit(1);}
if(process.env.ADMIN_PASSWORD.length<16){console.error('ADMIN_PASSWORD must be at least 16 characters');process.exit(1);}
let ssl;
try{ssl=databaseSslConfig(process.env.DATABASE_URL,process.env.PGSSLMODE);}catch(error){console.error(`Database connection blocked: ${error.message}`);process.exit(1);}
const {Pool}=require('pg');
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl,max:1,connectionTimeoutMillis:5000});
const displayName=String(process.env.ADMIN_DISPLAY_NAME).trim();
const email=String(process.env.ADMIN_EMAIL).trim().toLowerCase();
if(displayName.length<2||displayName.length>120){console.error('ADMIN_DISPLAY_NAME must be 2 to 120 characters');process.exit(1);}
if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)){console.error('ADMIN_EMAIL must be a valid email address');process.exit(1);}
(async()=>{try{
  const password_hash=await hashPassword(process.env.ADMIN_PASSWORD);
  const q=await pool.query(`INSERT INTO actors(kind,display_name,email,state,password_hash) VALUES('admin',$1,$2,'approved',$3) ON CONFLICT(kind,email) DO NOTHING RETURNING id,kind,display_name,email,state`,[displayName,email,password_hash]);
  if(!q.rowCount)throw new Error('admin_already_exists_no_overwrite');
  console.log(JSON.stringify(q.rows[0]));
}finally{await pool.end();}})().catch(e=>{console.error(`Admin provisioning failed: ${e.message}`);process.exit(1);});
