# R29 — Multi-item marketplace cart

The customer portal now supports adding multiple products from one store to an in-session cart, increasing quantities for duplicate product selections, removing items, and submitting all cart lines in one idempotent order request. The API still revalidates product ownership, availability, stock, and server-side prices under row locks. The cart is held in page memory and clears on refresh/logout; no payment capture is performed.
