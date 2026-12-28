'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Pool } = require('pg');
const { hashPassword } = require('../src/security');

const databaseUrl = process.env.TEST_DATABASE_URL;

test('carrier assignment and status changes roll back when audit-event insertion fails', {
  skip: !databaseUrl ? 'TEST_DATABASE_URL is not configured' : false
}, async t => {
  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  t.after(async () => pool.end());

  const probe = net.createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));

  const secret = 'shipping-atomic-test-secret-0123456789';
  const child = spawn(process.execPath, [path.join(__dirname, '../src/server.js')], {
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      JWT_SECRET: secret,
      PGSSLMODE: 'disable',
      PORT: String(port)
    },
    stdio: 'ignore'
  });
  const base = `http://127.0.0.1:${port}`;
  t.after(async () => {
    child.kill('SIGTERM');
    await new Promise(resolve => {
      if (child.exitCode !== null) return resolve();
      child.once('exit', resolve);
      setTimeout(resolve, 3000);
    });
  });

  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error('API process exited before ready');
    try {
      const response = await fetch(base + '/health');
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.ok(ready, 'API did not become ready');

  const request = async (url, method = 'GET', token = null, data = null, extra = {}) =>
    fetch(base + url, {
      method,
      headers: {
        ...(data ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...extra
      },
      ...(data ? { body: JSON.stringify(data) } : {})
    });

  const adminEmail = `shipping-admin-${crypto.randomUUID()}@example.test`;
  const adminPassword = 'Shipping-Atomic-Admin-2026!';
  const adminHash = await hashPassword(adminPassword);
  await pool.query(
    `INSERT INTO actors(kind,display_name,email,state,password_hash)
     VALUES('admin','Shipping Atomic Integration Admin',$1,'approved',$2)`,
    [adminEmail, adminHash]
  );
  const adminLogin = await request('/v1/auth/login', 'POST', null, {
    identity: adminEmail, password: adminPassword
  });
  assert.equal(adminLogin.status, 200);
  const admin = await adminLogin.json();

  const applyPartner = async (kind, label) => {
    const email = `shipping-${kind}-${crypto.randomUUID()}@example.test`;
    const password = 'Shipping-Partner-Password-2026!';
    const applicationResponse = await request('/v1/partners/applications', 'POST', null, {
      kind, display_name: `Shipping ${label}`, email, password
    });
    assert.equal(applicationResponse.status, 201);
    const application = await applicationResponse.json();
    const pendingLogin = await request('/v1/auth/login', 'POST', null, {
      identity: email, password
    });
    assert.equal(pendingLogin.status, 403);
    assert.equal((await pendingLogin.json()).error, 'account_not_approved');
    const approval = await request(
      `/v1/admin/actors/${application.application.id}/approve`,
      'POST', admin.token, {}
    );
    assert.equal(approval.status, 200);
    const login = await request('/v1/auth/login', 'POST', null, {
      identity: email, password
    });
    assert.equal(login.status, 200);
    return { actor: application.application, session: await login.json() };
  };

  const carrier = await applyPartner('carrier', 'Carrier');
  const courier = await applyPartner('courier', 'Courier');
  const setDispatch = async (available, zones, max = 2) => request(
    '/v1/courier/dispatch-profile', 'PATCH', courier.session.token,
    { available, service_zones: zones, max_active_shipments: max }
  );
  assert.equal((await setDispatch(true, ['test'], 2)).status, 200);
  const dispatchRead = await request('/v1/courier/dispatch-profile', 'GET', courier.session.token);
  assert.equal(dispatchRead.status, 200);
  assert.deepEqual((await dispatchRead.json()).dispatch.service_zones, ['test']);


  const commissionRate = await request('/v1/admin/commission-settings', 'POST', admin.token, {
    service_code: 'carrier_delivery', rate_percent: 10
  });
  assert.equal(commissionRate.status, 201);

  const shipmentPayload = {
    sender: { name: 'Test Sender' },
    recipient: { name: 'Test Recipient' },
    pickup: { label: 'Test Pickup' },
    destination: { label: 'Test Destination' },
    delivery_fee: 20,
    cod_amount: 0
  };
  const create = await request('/v1/carrier/shipments', 'POST', carrier.session.token,
    shipmentPayload, { 'Idempotency-Key': `shipping-atomic-${crypto.randomUUID()}` });
  assert.equal(create.status, 201);
  const shipment = (await create.json()).shipment;
  const companyList = await request('/v1/carrier/shipments/mine', 'GET', carrier.session.token);
  assert.equal(companyList.status, 200);
  const companyShipment = (await companyList.json()).shipments.find(x => x.id === shipment.id);
  assert.equal(companyShipment.pickup.label, 'Test Pickup');
  assert.equal(companyShipment.destination.label, 'Test Destination');
  assert.equal(Number(companyShipment.delivery_fee), 20);

  const installEventFailure = async () => {
    await pool.query(`CREATE OR REPLACE FUNCTION shipping_atomic_reject_event()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.service_code='carrier_delivery'
          AND NEW.event_type IN ('shipment.courier_assigned','shipment.returned') THEN
          RAISE EXCEPTION 'shipping_atomic_forced_event_failure';
        END IF;
        RETURN NEW;
      END $$`);
    await pool.query(`CREATE TRIGGER shipping_atomic_reject_event
      BEFORE INSERT ON service_events
      FOR EACH ROW EXECUTE FUNCTION shipping_atomic_reject_event()`);
  };
  const removeEventFailure = async () => {
    await pool.query('DROP TRIGGER IF EXISTS shipping_atomic_reject_event ON service_events');
    await pool.query('DROP FUNCTION IF EXISTS shipping_atomic_reject_event()');
  };

  await installEventFailure();
  try {
    const failedAssignment = await request('/v1/carrier/shipments/assign', 'POST',
      carrier.session.token, { shipment_id: shipment.id, courier_id: courier.actor.id });
    assert.equal(failedAssignment.status, 500);
    const unchanged = await pool.query(
      'SELECT state,courier_id FROM carrier_shipments WHERE id=$1', [shipment.id]
    );
    assert.equal(unchanged.rows[0].state, 'created');
    assert.equal(unchanged.rows[0].courier_id, null);
  } finally {
    await removeEventFailure();
  }

  const carrierCannotAdvanceCourierWork = await request(
    `/v1/carrier/shipments/${shipment.id}/status`, 'POST', carrier.session.token,
    { state: 'picked_up' }
  );
  assert.equal(carrierCannotAdvanceCourierWork.status, 400);
  assert.equal((await carrierCannotAdvanceCourierWork.json()).error, 'invalid_state_for_role');

  assert.equal((await setDispatch(false, ['test'], 2)).status, 200);
  const unavailableAssign = await request('/v1/carrier/shipments/assign', 'POST',
    carrier.session.token, { shipment_id: shipment.id, courier_id: courier.actor.id });
  assert.equal(unavailableAssign.status, 409);
  assert.equal((await unavailableAssign.json()).error, 'courier_not_eligible');
  assert.equal((await setDispatch(true, ['test pickup'])).status, 200);
  const outOfZoneAssign = await request('/v1/carrier/shipments/assign', 'POST',
    carrier.session.token, { shipment_id: shipment.id, courier_id: courier.actor.id });
  assert.equal(outOfZoneAssign.status, 409);
  assert.equal((await setDispatch(true, ['test'], 2)).status, 200);
  const eligible = await request('/v1/carrier/couriers/eligible?pickup_zone=Test%20Pickup&destination_zone=Test%20Destination',
    'GET', carrier.session.token);
  assert.equal(eligible.status, 200);
  assert.equal((await eligible.json()).couriers.some(x => x.id === courier.actor.id), true);
  const assigned = await request('/v1/carrier/shipments/assign', 'POST',
    carrier.session.token, { shipment_id: shipment.id, courier_id: courier.actor.id });
  assert.equal(assigned.status, 200);
  const companyAfterAssign = await request('/v1/carrier/shipments/mine', 'GET', carrier.session.token);
  const assignedRecord = (await companyAfterAssign.json()).shipments.find(x => x.id === shipment.id);
  assert.equal(assignedRecord.courier_name, courier.actor.display_name);
  const courierList = await request('/v1/courier/shipments/mine', 'GET', courier.session.token);
  assert.equal(courierList.status, 200);
  assert.equal((await courierList.json()).shipments.some(x => x.id === shipment.id), true);

  for (const state of ['picked_up', 'in_transit', 'delivered']) {
    const update = await request(`/v1/carrier/shipments/${shipment.id}/status`,
      'POST', courier.session.token, { state });
    assert.equal(update.status, 200, `shipment ${state}`);
    if (state === 'delivered') {
      const result = await update.json();
      assert.ok(result.commission);
      assert.equal(Number(result.commission.commission_amount), 2);
    }
  }

  await installEventFailure();
  try {
    const failedReturn = await request(`/v1/carrier/shipments/${shipment.id}/status`,
      'POST', courier.session.token, { state: 'returned' });
    assert.equal(failedReturn.status, 500);
    const unchanged = await pool.query(
      'SELECT state FROM carrier_shipments WHERE id=$1', [shipment.id]
    );
    assert.equal(unchanged.rows[0].state, 'delivered');
  } finally {
    await removeEventFailure();
  }

  const tracking = await request(`/v1/track/${shipment.tracking_code}`);
  assert.equal(tracking.status, 200);
  assert.equal((await tracking.json()).tracking.state, 'delivered');

  await pool.query(`DELETE FROM service_commission_settings WHERE service_code='carrier_delivery'`);
  const noCommissionCreate = await request('/v1/carrier/shipments', 'POST', carrier.session.token,
    shipmentPayload, { 'Idempotency-Key': `shipping-no-commission-${crypto.randomUUID()}` });
  assert.equal(noCommissionCreate.status, 201);
  const noCommissionShipment = (await noCommissionCreate.json()).shipment;
  assert.equal(noCommissionShipment.tracking_code.length, 34);
  const noCommissionAssign = await request('/v1/carrier/shipments/assign', 'POST',
    carrier.session.token, { shipment_id: noCommissionShipment.id, courier_id: courier.actor.id });
  assert.equal(noCommissionAssign.status, 200);
  for (const state of ['picked_up', 'in_transit', 'delivered']) {
    const update = await request(`/v1/carrier/shipments/${noCommissionShipment.id}/status`,
      'POST', courier.session.token, { state });
    assert.equal(update.status, 200, `shipment without commission rate ${state}`);
    if (state === 'delivered') assert.equal((await update.json()).commission, null);
  }
  const persistedWithoutCommission = await pool.query(
    'SELECT state FROM carrier_shipments WHERE id=$1', [noCommissionShipment.id]
  );
  assert.equal(persistedWithoutCommission.rows[0].state, 'delivered');
});
