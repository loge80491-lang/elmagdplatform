'use strict';
const { performance } = require('node:perf_hooks');

const raw = process.env.READINESS_BASE_URL || 'http://127.0.0.1:8080';
const base = new URL(raw);
if (base.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) || base.username || base.password) {
  throw new Error('This bounded smoke test may target localhost only.');
}
const concurrency = Math.min(20, Math.max(1, Number(process.env.LOAD_CONCURRENCY || 12)));
const durationSeconds = Math.min(60, Math.max(5, Number(process.env.LOAD_DURATION_SECONDS || 20)));
const target = new URL('/health/ready', base);
const deadline = performance.now() + durationSeconds * 1000;
const samples = [];
let failures = 0;
let requests = 0;
let firstError = '';

async function worker() {
  while (performance.now() < deadline) {
    const started = performance.now();
    try {
      const response = await fetch(target, { signal: AbortSignal.timeout(4000), headers: { accept: 'application/json' } });
      const elapsed = performance.now() - started;
      requests++;
      samples.push(elapsed);
      if (!response.ok) {
        failures++;
        if (!firstError) firstError = `HTTP ${response.status}`;
      } else {
        const body = await response.json();
        if (body.status !== 'ready' || body.database !== 'connected') {
          failures++;
          if (!firstError) firstError = 'readiness payload mismatch';
        }
      }
    } catch (error) {
      requests++;
      failures++;
      samples.push(performance.now() - started);
      if (!firstError) firstError = error.message;
    }
  }
}
async function main() {
const started = performance.now();
await Promise.all(Array.from({ length: concurrency }, worker));
samples.sort((a, b) => a - b);
const percentile = p => samples.length ? samples[Math.min(samples.length - 1, Math.ceil(samples.length * p) - 1)] : 0;
const elapsedSeconds = (performance.now() - started) / 1000;
const summary = {
  target: target.pathname,
  concurrency,
  duration_seconds: Number(elapsedSeconds.toFixed(2)),
  requests,
  requests_per_second: Number((requests / elapsedSeconds).toFixed(2)),
  failures,
  p50_ms: Number(percentile(0.50).toFixed(2)),
  p95_ms: Number(percentile(0.95).toFixed(2)),
  max_ms: Number((samples.at(-1) || 0).toFixed(2)),
  first_error: firstError || null
};
console.log(JSON.stringify(summary, null, 2));
if (!requests || failures || percentile(0.95) > 1000) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
