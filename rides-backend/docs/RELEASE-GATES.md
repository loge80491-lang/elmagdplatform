# Release gates
- Enable Firebase Authentication Email/Password in the official project `elmagd-dddd4`.
- CI must pass the TypeScript build, state-machine unit tests, Firestore security-rules tests, and callable integration tests.
- Verify atomic concurrent acceptance: exactly one captain wins a trip.
- Verify every lifecycle transition, idempotency, cancellation restrictions, customer/captain GPS ownership, location cleanup, and server-side fare persistence in the Firebase emulators.
- Replace straight-line distance with a trusted road-route provider and approve the commercial fare tariff; current fare is `DEV_ONLY`.
- Establish a trusted administrator approval process for captain profiles; no self-verification.
- Add FCM notifications, location staleness policy, privacy/retention controls, rate limiting, monitoring, and abuse protection.
- Review Firebase billing and quotas; do not enable paid services or deploy production resources without explicit owner approval.
- Do not launch live rides until all gates pass.
