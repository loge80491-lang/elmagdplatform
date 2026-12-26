# R61 — Trip location retention and cleanup

Adds migration 011 with a database trigger that clears captain latitude, longitude, and location timestamp as soon as a trip becomes `completed` or `cancelled`. This prevents precise location snapshots from remaining in trip records after the active service period. The captain portal also stops its browser location watch when the captain completes/cancels the trip.

The PostgreSQL integration suite now tests a captain accepting a trip, sharing location, customer-only retrieval, completion, and database cleanup.
