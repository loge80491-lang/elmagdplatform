'use strict';

const crypto=require('node:crypto');
const {promisify}=require('node:util');
const {Client}=require('pg');
const scrypt=promisify(crypto.scrypt);

function required(name) {
  const value=process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function main() {
  const databaseUrl=required('DATABASE_URL');
  const name=required('SHIPPING_ADMIN_NAME').trim();
  const phone=required('SHIPPING_ADMIN_PHONE_E164').trim();
  const email=required('SHIPPING_ADMIN_EMAIL').trim().toLowerCase();
  const password=required('SHIPPING_ADMIN_PASSWORD');
  if (name.length<2 || name.length>160) throw new Error('Invalid admin name');
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error('Admin phone must use E.164 format');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Invalid admin email');
  if (password.length<16 || password.length>128) throw new Error('Admin password must be 16-128 characters');
  const parsed=new URL(databaseUrl);
  if (!/shipping/i.test(decodeURIComponent(parsed.pathname.slice(1)))) {
    throw new Error('Refusing bootstrap: database name must identify Shipping');
  }
  const salt=crypto.randomBytes(16);
  const hash=Buffer.from(await scrypt(password,salt,64));
  const encoded=`scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
  const client=new Client({connectionString:databaseUrl,ssl:process.env.PGSSLMODE==='disable'?false:{rejectUnauthorized:true}});
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('elmagd-shipping-admin-bootstrap'))");
    const identity=await client.query('SELECT current_database() AS name');
    if (!/shipping/i.test(identity.rows[0].name)) throw new Error('Connected database is not a Shipping database');
    const existing=await client.query("SELECT count(*)::int AS count FROM shipping.operators WHERE role='shipping_admin'");
    if (existing.rows[0].count>0) throw new Error('Shipping admin already exists; bootstrap is one-time only');
    const created=await client.query(`
      INSERT INTO shipping.operators(role,display_name,phone_e164,email,password_hash,status)
      VALUES('shipping_admin',$1,$2,$3,$4,'approved')
      RETURNING id,role,display_name,status
    `,[name,phone,email,encoded]);
    await client.query('COMMIT');
    process.stdout.write(`Bootstrapped Shipping administrator ${created.rows[0].id}\\n`);
  } catch(error) {
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally { await client.end(); }
}

main().catch(error=>{process.stderr.write(`Shipping admin bootstrap failed: ${error.message}\\n`);process.exitCode=1;});
