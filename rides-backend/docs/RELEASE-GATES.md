# Release gates
- Enable Firebase Authentication Email/Password and provision verified captain records through a trusted admin workflow.
- Test emulator: unauthenticated calls, invalid coordinates, duplicate request IDs, illegal transitions, customer/captain authorization.
- Concurrency test: many captains accept one trip; exactly one succeeds.
- Replace straight-line distance with a trusted road-route provider and approve the fare tariff.
- Add RTDB captain location writes with verified-captain claims, stale-location policy and customer/trip scoped reads.
- Add FCM notifications, privacy/retention controls, rate limiting and monitoring.
- Review Firebase billing; do not enable paid services without owner approval.
- Do not launch live rides until all gates pass.
