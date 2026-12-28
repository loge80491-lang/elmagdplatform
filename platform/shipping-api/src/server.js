'use strict';

const http = require('node:http');
const {Pool} = require('pg');

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

const databaseUrl = required('DATABASE_URL');
const jwtSecret = required('JWT_SECRET');
if (jwtSecret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');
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

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');

  if (req.method === 'GET' && req.url === '/healthz') {
    try {
      const result = await pool.query(
        "SELECT current_database() AS database_name, EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name='shipping') AS shipping_schema_ready"
      );
      if (!result.rows[0].shipping_schema_ready) {
        res.writeHead(503, {'Content-Type':'application/json; charset=utf-8'});
        return res.end(JSON.stringify({ok:false, service:'shipping-api', reason:'schema_not_ready'}));
      }
      res.writeHead(200, {'Content-Type':'application/json; charset=utf-8'});
      return res.end(JSON.stringify({ok:true, service:'shipping-api', database:result.rows[0].database_name}));
    } catch (_) {
      res.writeHead(503, {'Content-Type':'application/json; charset=utf-8'});
      return res.end(JSON.stringify({ok:false, service:'shipping-api', reason:'database_unavailable'}));
    }
  }

  if (req.url.startsWith('/v1/mobility/') ||
      req.url.startsWith('/v1/marketplace/') ||
      req.url.startsWith('/v1/merchant/') ||
      req.url.startsWith('/v1/engineering/') ||
      req.url.startsWith('/v1/admin/actors') ||
      req.url.startsWith('/v1/admin/commission-')) {
    res.writeHead(404, {'Content-Type':'application/json; charset=utf-8'});
    return res.end(JSON.stringify({error:'not_found'}));
  }

  res.writeHead(404, {'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify({error:'not_found'}));
});

server.listen(port, '0.0.0.0', () => {
  process.stdout.write(`Shipping API listening on port ${port}\\n`);
});

async function shutdown() {
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
