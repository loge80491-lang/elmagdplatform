'use strict';
// One-shot, two-captain acceptance race against a pre-seeded disposable trip.
// This consumes the fixture trip if successful. Never point it at production.
function fail(message) { console.error(message); process.exit(2); }
const rawBase = process.env.MOBILITY_TEST_BASE_URL || 'http://127.0.0.1:8080';
let base; try { base = new URL(rawBase); } catch { fail('MOBILITY_TEST_BASE_URL must be a valid URL'); }
if (!['http:', 'https:'].includes(base.protocol)) fail('Only HTTP(S) URLs are supported.');
if (base.username || base.password || base.search || base.hash) fail('URL credentials, query strings, and fragments are not allowed.');
const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
const local = localHosts.has(base.hostname);
if (base.hostname === 'elmagdeg.com' || base.hostname.endsWith('.elmagdeg.com')) fail('Production elmagdeg.com hosts are blocked.');
if (!local && (process.env.ALLOW_STAGING_RACE_TEST !== '1' || process.env.CONFIRM_DISPOSABLE_STAGING === undefined || process.env.CONFIRM_DISPOSABLE_STAGING !== 'YES')) fail('Remote target blocked. Disposable staging requires ALLOW_STAGING_RACE_TEST=1 and CONFIRM_DISPOSABLE_STAGING=YES.');
if (process.env.CONFIRM_FIXTURE_WILL_BE_CONSUMED !== 'YES') fail('This test consumes its pre-seeded trip fixture. Set CONFIRM_FIXTURE_WILL_BE_CONSUMED=YES only after preparing a disposable fixture.');
const tripId = process.env.RACE_TRIP_ID || '';
const captainA = process.env.CAPTAIN_A_TOKEN || '';
const captainB = process.env.CAPTAIN_B_TOKEN || '';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
if (!uuid.test(tripId)) fail('RACE_TRIP_ID must be a valid UUID for a pre-seeded disposable trip.');
if (!captainA || !captainB || captainA === captainB) fail('Two distinct captain tokens are required via CAPTAIN_A_TOKEN and CAPTAIN_B_TOKEN.');
async function attempt(token, label) {
  const response = await fetch(new URL('/v1/mobility/trips/' + tripId + '/accept', base), {
    method: 'POST',
    headers: {authorization: 'Bearer ' + token, accept: 'application/json', 'content-type': 'application/json'},
    body: '{}',
    redirect: 'error',
    signal: AbortSignal.timeout(10000)
  });
  let payload = {}; try { payload = await response.json(); } catch {}
  return {label, status: response.status, error: typeof payload.error === 'string' ? payload.error : null};
}
(async () => {
  console.log('Running exactly two simultaneous accept attempts against one disposable trip fixture. Tokens are never printed.');
  const outcomes = await Promise.all([attempt(captainA, 'captain-A'), attempt(captainB, 'captain-B')]);
  const winners = outcomes.filter(x => x.status === 200);
  const conflicts = outcomes.filter(x => x.status === 409);
  for (const outcome of outcomes) console.log(outcome.label + ': HTTP ' + outcome.status + (outcome.error ? ' (' + outcome.error + ')' : ''));
  if (winners.length !== 1 || conflicts.length !== 1) {
    console.error('FAIL: expected exactly one HTTP 200 winner and one HTTP 409 conflict. Inspect the disposable fixture and API logs; do not reuse this trip.');
    process.exitCode = 1;
    return;
  }
  console.log('PASS: exactly one captain accepted the trip; the competing request conflicted.');
})().catch(error => fail(error.name || 'acceptance_race_request_failed'));