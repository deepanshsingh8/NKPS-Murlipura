/**
 * Enrolment statuses of a student who belongs on a class's result for the
 * year: still studying, or already marked passed or failed at year end.
 * Promotion requires every student to have left 'active', so a result that
 * looked only for 'active' came out empty exactly when the school needed it.
 * Students who left ('terminated', 'exited') stay off the sheet and the ranks.
 */
export const YEAR_ROSTER_STATUSES = ["active", "passed", "failed"];
