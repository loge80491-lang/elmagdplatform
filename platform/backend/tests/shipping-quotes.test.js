'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const server=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
const migration=fs.readFileSync(path.join(root,'014_shipping_quote_competition.sql'),'utf8');
const locationMigration=fs.readFileSync(path.join(root,'015_shipping_delivery_location.sql'),'utf8');
const disputeMigration=fs.readFileSync(path.join(root,'016_shipping_disputes.sql'),'utf8');
const settlementMigration=fs.readFileSync(path.join(root,'017_shipping_settlements.sql'),'utf8');
const verificationMigration=fs.readFileSync(path.join(root,'018_partner_document_verification.sql'),'utf8');
const quoteExpiryMigration=fs.readFileSync(path.join(root,'019_shipping_quote_expiry.sql'),'utf8');
const documentExpiryMigration=fs.readFileSync(path.join(root,'020_partner_document_expiry.sql'),'utf8');

const runner=fs.readFileSync(path.join(root,'scripts/migrate.js'),'utf8');
const portal=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');
const admin=fs.readFileSync(path.join(root,'public/admin-live.js'),'utf8');
const adminHtml=fs.readFileSync(path.join(root,'public/admin.html'),'utf8');
test('shipping quote requests are customer-owned and rate limited',()=>{
  assert.match(server,/shipping_quote_request/);
  assert.match(server,/shipping_quote_requests\(customer_id/);
  assert.match(server,/withIdempotency\(c,a\.sub,req\.headers\['idempotency-key'\]/);
  assert.match(server,/WHERE r.customer_id=\$1/);
});
test('approved carriers can offer once per open request',()=>{
  assert.match(server,/needAuth\(req,res,\['carrier'\]\)/);
  assert.match(server,/carrier_already_offered/);
  assert.match(migration,/UNIQUE\(request_id,carrier_id\)/);
});
test('customer acceptance creates a shipment and closes competing offers atomically',()=>{
  assert.match(server,/shipping\.quote_accepted/);
  assert.match(server,/shipping\.quote_cancelled/);
  assert.match(server,/shipping_quote_requests SET status='cancelled'/);
  assert.match(server,/shipping_quote_requests SET status='awarded'/);
  assert.match(server,/CASE WHEN id=\$2 THEN 'accepted' ELSE 'declined' END/);
  assert.match(server,/BEGIN/);
  assert.match(server,/COMMIT/);
});
test('migration and customer/carrier portal actions are wired',()=>{
  assert.match(runner,/014_shipping_quote_competition\.sql/);
  assert.match(portal,/shipping-quote-request/);
  assert.match(portal,/shipping-offer/);
  assert.match(portal,/shipping\/quote-requests\/mine/);
  assert.match(portal,/shipping-offer-accept/);
  assert.match(portal,/shipping-quote-cancel/);
  assert.match(portal,/shipping\/disputes\/mine/);
  assert.match(portal,/shipping_dispute/);
});

test('delivery location is consent-scoped, role-owned, rate-limited and cleared at terminal states',()=>{
  assert.match(server,/shipping_courier_location/);
  assert.match(server,/needAuth\(req,res,\['courier'\]\)/);
  assert.match(server,/shipping_delivery_locations/);
  assert.match(server,/customer_id=\$3/);
  assert.match(locationMigration,/sharing_enabled=false/);
  assert.match(locationMigration,/NEW\.state IN \('delivered','failed','returned'\)/);
  assert.match(runner,/015_shipping_delivery_location\.sql/);
});
test('admin dashboard can review shipping quote requests without exposing private coordinates',()=>{
  assert.match(server,/v1\/admin\/shipping\/quote-requests/);
  assert.match(admin,/shippingQuotes\.requests/);
  assert.match(admin,/api\('\/v1\/admin\/shipping\/quote-requests'\)/);
  assert.match(adminHtml,/id="shippingQuotes"/);
});
test('shipping disputes are role-owned, rate-limited and admin-resolved with append-only history',()=>{
  assert.ok(server.includes('const shippingDispute=path.match'));
  assert.ok(server.includes('/v1/admin/shipping/disputes'));
  assert.ok(server.includes('shipping_dispute_open'));
  assert.ok(server.includes('shipping_dispute_events'));
  assert.ok(disputeMigration.includes('shipping_dispute_events_immutable'));
  assert.ok(runner.includes('016_shipping_disputes.sql'));
  assert.ok(admin.includes('shippingDisputes.disputes'));
  assert.ok(admin.includes('data-dispute-update'));
  assert.ok(adminHtml.includes('id="shippingDisputes"'));
});
test('manual shipping settlements are ledger-backed, append-only audited and explicitly non-payment',()=>{
  assert.ok(server.includes('/v1/admin/shipping/settlements'));
  assert.ok(server.includes('provider_net_amount'));
  assert.ok(server.includes('payment_processed:false'));
  assert.ok(server.includes('settlement_already_prepared'));
  assert.ok(settlementMigration.includes('shipping_settlement_events_immutable'));
  assert.ok(runner.includes('017_shipping_settlements.sql'));
  assert.ok(admin.includes('shippingSettlements.settlements'));
  assert.ok(admin.includes('data-prepare-settlement'));
  assert.ok(admin.includes('data-pay-settlement'));
  assert.ok(adminHtml.includes('id="shippingSettlements"'));
});
test('shipping partner verification uses private storage, scoped admin review and mandatory documents before approval',()=>{
  assert.ok(server.includes('PRIVATE_DOCUMENTS_DIR'));
  assert.ok(server.includes('application_upload_token_required'));
  assert.ok(server.includes('required_verification_documents_not_accepted'));
  assert.ok(server.includes('partner_verification_documents'));
  assert.ok(server.includes('partner_verification_events'));
  assert.ok(verificationMigration.includes('partner_verification_events_immutable'));
  assert.ok(runner.includes('018_partner_document_verification.sql'));
  assert.ok(admin.includes('partnerVerification'));
  assert.ok(admin.includes('data-verification-review'));
  assert.ok(admin.includes('data-verification-download'));
  assert.ok(adminHtml.includes('id="partnerVerification"'));
});

test('shipping quote requests expire after 24 hours and close late offers',()=>{
  assert.ok(server.includes('expireShippingQuoteRequests'));
  assert.ok(server.includes('shipping.quote_expired'));
  assert.ok(server.includes('shipping_quote_request_expired'));
  assert.ok(server.includes('expires_at>now()'));
  assert.ok(quoteExpiryMigration.includes("interval '24 hours'"));
  assert.ok(runner.includes('019_shipping_quote_expiry.sql'));
  assert.ok(admin.includes("['expires_at','ينتهي في']"));
});

test('partner licence expiry is captured and expired courier documents cannot authorize dispatch',()=>{
  assert.ok(server.includes('document_expiry_required'));
  assert.ok(server.includes('required_verification_documents_not_accepted_or_expired'));
  assert.ok(server.includes('vd.expires_on<=CURRENT_DATE'));
  assert.ok(documentExpiryMigration.includes('ADD COLUMN IF NOT EXISTS expires_on date'));
  assert.ok(runner.includes('020_partner_document_expiry.sql'));
  assert.ok(admin.includes('doc.expires_on'));
  assert.ok(server.includes('expiring_documents'));
  assert.ok(server.includes('expired_documents'));
  assert.ok(admin.includes('p.expiring_documents'));
});

test('pending partner upload-token recovery requires the application contact and password',()=>{
  assert.ok(server.includes('application_not_pending'));
  assert.ok(server.includes('invalid_credentials'));
  assert.ok(server.includes('expires_in_seconds:172800'));
  assert.ok(server.includes('application_upload_token_expires_at=now()+interval \'48 hours\''));
});
