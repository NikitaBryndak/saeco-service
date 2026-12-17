/**
 * Adds working days (Mon–Fri) to an instant, keeping the time of day. Weekends are skipped; public holidays are NOT
 * (no holiday calendar yet — SLA timers are therefore slightly optimistic around Ukrainian holidays).
 * Day-of-week is evaluated in UTC; the SLA is a soft alert, so a few hours of offset around midnight Kyiv time is acceptable.
 */
export function addWorkingDays(from: Date, days: number): Date {
    const d = new Date(from.getTime());
    let remaining = days;
    while (remaining > 0) {
        d.setUTCDate(d.getUTCDate() + 1);
        const dow = d.getUTCDay();
        if (dow !== 0 && dow !== 6) remaining--;
    }
    return d;
}
