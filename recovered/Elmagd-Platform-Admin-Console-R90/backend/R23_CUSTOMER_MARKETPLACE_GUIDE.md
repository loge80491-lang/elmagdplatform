# R23 — Customer marketplace access

Adds public listing of approved stores at `GET /v1/marketplace/stores`. The customer portal now loads approved store count, lists the customer's orders alongside their trips, and provides a product-order form using store ID, product ID, and quantity. Order totals and stock continue to be calculated on the server using R12 catalog rules; the client does not submit prices or delivery fees.

Products are listed through `GET /v1/marketplace/stores/{store_id}/products`. The portal currently accepts IDs for selecting a store/product; a richer visual catalog, cart with multiple items, product imagery, search/filtering, and checkout/payment are future work.
