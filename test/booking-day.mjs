/* ============================================================================
   THE BOOKING DAY (22 Dec 2026 · HS-061) — the Guest House complimentary could be booked until 30 November 2026
   (src/stay-plan.js · COMPLIMENTARY.deadline). The tests of HOW it is booked ran on the machine's own date and stopped passing
   when that day went by; the product is right, the date was missing. Imported FIRST by those tests, this puts their clock on
   20 November 2026 and lets it run on from there. What happens AFTER the deadline is tested with explicit days in
   test/stay-plan.test.mjs. Test code only: nothing of the website reads this.
   ========================================================================== */
const Real = globalThis.Date;
const back = Real.now() - Real.UTC(2026, 10, 20, 9, 0, 0);
class BookingDay extends Real {
  constructor(...a) { if (a.length) super(...a); else super(Real.now() - back); }
  static now() { return Real.now() - back; }
}
globalThis.Date = BookingDay;
globalThis.__BOOKING_DAY__ = BookingDay;   /* the page sandbox (test/sandbox.mjs) hands it to the browser modules */
