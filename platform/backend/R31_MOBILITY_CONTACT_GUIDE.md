# R31 — Participant contact details for accepted trips

The authenticated mobility `mine` endpoint now returns the other trip participant's display name and phone number: customer sees the assigned captain; captain sees the customer. The query is scoped to the authenticated participant's own trips, and captain details remain null until a captain has accepted the trip. The portal displays the counterpart details when available.

This is not a live location feature. Contact details are only exposed to the two participants in the trip; the open available-trip list continues to omit phone numbers.
