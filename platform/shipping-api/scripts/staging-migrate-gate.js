'use strict';

// Railway pre-deploy gate for the isolated Shipping staging database.
// Production remains a no-op unless someone explicitly opts it in; never set
// SHIPPING_STAGING_MIGRATIONS_ENABLED outside the isolated staging service.
if (process.env.SHIPPING_STAGING_MIGRATIONS_ENABLED !== 'true') {
  process.stdout.write('Shipping staging migrations disabled; skipping.\\n');
  process.exit(0);
}

const required = [
  'DATABASE_URL',
  'MIGRATION_CONFIRM_HOST',
  'MIGRATION_CONFIRM_PORT',
  'MIGRATION_CONFIRM_DATABASE'
];
for (const name of required) {
  if (!process.env[name]) {
    process.stderr.write(`Refusing staging migration: missing ${name}.\\n`);
    process.exit(1);
  }
}
if (!/shipping/i.test(process.env.MIGRATION_CONFIRM_DATABASE)) {
  process.stderr.write('Refusing staging migration: target database is not identified as Shipping.\\n');
  process.exit(1);
}
require('./migrate.js');
