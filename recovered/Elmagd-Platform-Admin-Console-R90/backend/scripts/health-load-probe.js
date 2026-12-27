'use strict';
// Bounded, dependency-free health endpoint probe. Defaults to localhost.
const {performance} = require('node:perf_hooks');
function fail(message) { console.error(message); process.exit(2); }
const rawBase = process.env.LOAD_TEST_BASE_URL || 'http://127.0.0.1:8080';
let base; try { base = new URL(rawBase); } catch { fail('LOAD_TEST_BASE_URL must be a valid URL'); }
if (!['http:', 'https:'].includes(base.protocol)) fail('Only HTTP(S) URLs are supported.');
if (base.username || base.password || base.search || base.hash) fail('URL credentials, query strings, and fragments are not allowed.');
const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
const isLocal = localHosts.has(base.hostname);
if (!isLocal) {
  if (base.hostname === 'elmagdeg.com' || base.hostname.endsWith('.elmagdeg.com')) fail('Production elmagdeg.com hosts are blocked.');
  if (process.env.ALLOW_STAGING_LOAD_TEST !== '1' || process.env.CONFIRM_DISPOSABLE_STAGING !== 'YES') fail('Remote target blocked. For disposable staging only, set ALLOW_STAGING_LOAD_TEST=1 and CONFIRM_DISPOSABLE_STAGING=YES.');
}
const workers = Number(process.env.LOAD_TEST_WORKERS || 5);
const durationSeconds = Number(process.env.LOAD_TEST_SECONDS || 15);
if (!Number.isInteger(workers) || workers < 1 || workers > (isLocal ? 25 : 10)) fail('Worker limit exceeded.');
if (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > (isLocal ? 120 : 60)) fail('Duration limit exceeded.');
const endpoints = ['/health/live', '/health/ready'];
const results = [];
const deadline = performance.now() + durationSeconds * 1000;
function percentile(sorted, p) { return sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] : 0; }
async function worker(id) {
  let index = id % endpoints.length;
  while (performance.now() < deadline) {
    const endpoint = endpoints[index++ % endpoints.length];
    const started = performance.now();
    try {
      const response = await fetch(new URL(endpoint, base), {method:'GET', headers:{accept:'application/json'}, redirect:'error', signal:AbortSignal.timeout(5000)});
      let body = ''; try { body = await response.text(); } catch {}
      results.push({endpoint, status:response.status, ms:performance.now()-started, ok:response.ok, body:body.slice(0,160)});
    } catch (error) { results.push({endpoint, status:0, ms:performance.now()-started, ok:false, body:error.name || 'request_error'}); }
  }
}
(async () => {
  console.log('Target: ' + base.origin);
  console.log('Workers: ' + workers + '; duration: ' + durationSeconds + 's; endpoints: ' + endpoints.join(', '));
  if (!isLocal) console.log('Explicitly enabled disposable staging target; production hosts are blocked.');
  const started = performance.now();
  await Promise.all(Array.from({length:workers}, (_, i) => worker(i)));
  const elapsed = (performance.now()-started)/1000;
  const latencies = results.map(x=>x.ms).sort((a,b)=>a-b);
  const failures = results.filter(x=>!x.ok);
  const statuses = {}; for (const item of results) statuses[item.status]=(statuses[item.status]||0)+1;
  console.log('\n--- Health load probe summary ---');
  console.log('Requests: ' + results.length + '; failures: ' + failures.length);
  console.log('Elapsed: ' + elapsed.toFixed(2) + 's; throughput: ' + (results.length/Math.max(elapsed,.001)).toFixed(2) + ' req/s');
  console.log('Latency ms p50=' + percentile(latencies,.50).toFixed(1) + ' p95=' + percentile(latencies,.95).toFixed(1) + ' p99=' + percentile(latencies,.99).toFixed(1));
  console.log('HTTP statuses: ' + JSON.stringify(statuses));
  for (const endpoint of endpoints) { const subset=results.filter(x=>x.endpoint===endpoint); console.log(endpoint + ': ' + subset.length + ' requests, ' + subset.filter(x=>!x.ok).length + ' failures'); }
  if (failures.length) { console.error('\nSample failures:'); for (const item of failures.slice(0,5)) console.error(item.endpoint + ' status=' + item.status + ' ' + item.body); process.exitCode=1; }
  console.log('\nHealth endpoint probe only; not a capacity/SLO certification or full trip-workflow load test.');
})().catch(error => fail(error.message || 'load_probe_failed'));