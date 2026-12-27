# Release gates
- Enable Firebase Authentication Email/Password and provision verified captain records through a trusted admin workflow.
- CI must pass the TypeScript build, trip-state unit tests, Firestore rules emulator tests, and RTDB participant-read / client-write-denial tests.
- Before production: add callable-function integration tests for registration, atomic concurrent acceptance, every lifecycle transition, duplicate request IDs, GPS ownership, cleanup, and fare persistence.
- Concurrency test: many captains accept one trip; exactly one succeeds.
- Replace straight-line distance with a trusted road-route provider and approve the fare tariff.
- Add RTDB captain location writes with verified-captain claims, stale-location policy and customer/trip scoped reads.
- Add FCM notifications, privacy/retention controls, rate limiting and monitoring.
- Review Firebase billing; do not enable paid services without owner approval.
- Do not launch live rides until all gates pass.
