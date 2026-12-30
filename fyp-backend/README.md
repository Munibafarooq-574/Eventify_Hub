
### Booking down-payment deadlines

Existing `BOOKING_HOLD_HOURS` defaults to 24. On acceptance, an advance-payment booking snapshots the earlier of that hold limit and its canonical service start minus preparation time. Delivery bookings use their saved delivery/service window, not the parent event clock.

- `BOOKING_PAYMENT_PREPARATION_MINUTES`: platform preparation floor (default 60 minutes). The applicable vendor/day advance-notice minimum is reused when larger. Existing zero notice does not remove the platform payment-preparation floor.
- `BOOKING_MIN_PAYMENT_WINDOW_MINUTES`: minimum time the client must have to submit payment after acceptance (default 15). Acceptance is rejected when less time remains.

These environment settings are backend configuration; saved booking payment windows do not extend when settings change or acceptance is repeated. Zero-advance bookings have no down-payment hold. Remaining payment after completion is unchanged. Legacy unpaid bookings are capped by their canonical service cutoff when read, paid or expired; no direct data migration is required.

Payment submit, resolution and expiry serialize on the same booking in a MongoDB transaction. Pending or successful payments prevent automatic unpaid expiry. Pending advance verification after the preparation cutoff remains pending for Admin review and cannot be confirmed as a secured service; the current test-payment flow can reject it. Real gateway capture/refund reconciliation remains a separate integration phase.

### Organizer invitation browser connection

The authenticated Planner owner can issue a one-time connection ticket for an owned invitation at `POST /event-planner/invitation/browser-session`. The native app displays a separate six-digit PIN and opens `/p/connect#<ticket>` directly; the fragment is removed from browser history and the page redeems the ticket and PIN with a same-origin JSON POST. Guest invitations continue to use their existing URL and never contain either credential.

The MongoDB PlannerBrowserConnection collection stores only hashed tickets/proofs/session IDs, limits incorrect codes to five attempts, and expires tickets after five minutes (or the source session expiry, whichever comes first). Successful redemption atomically replaces the ticket with a distinct opaque, Secure, HttpOnly, SameSite=Lax cookie scoped to the invitation API. The expiry is no later than the issuing JWT (max 24 hours); the current owner's role, access status and client session version are checked each time. The existing RSVP ownership checks prevent an organizer responding for their own guest. A connected browser cannot authenticate other protected API routes with this cookie. Disconnect revokes the opaque session and clears the cookies.

Uses the existing database and JWT configuration. The production connection origin is explicitly restricted to https://eventify-hub.onrender.com; no new environment variables or Apple Developer membership are required for this browser mode. Deploy backend, then test with the same iOS browser profile, a browser without a connection (guest), and a different account. Verify MongoDB creates the expiry index; explicit expiration checks also apply independently of TTL cleanup.
