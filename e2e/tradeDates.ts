const DAY = 86_400_000;

export function twoDaysBefore(now: Date): Date {
  return new Date(now.getTime() - 2 * DAY);
}

/** A past date of the current year, whatever day the tests run on: two days back, or the start
 *  of the year on January 1 and 2. The analytics open on the local year to date, and the app
 *  archives the trades of a past UTC year at startup, so it has to be in both years. */
export function recentTradeDate(now: Date): Date {
  const localYear = new Date(now.getFullYear(), 0, 1).getTime();
  const utcYear = Date.UTC(now.getUTCFullYear(), 0, 1);
  return new Date(Math.max(twoDaysBefore(now).getTime(), localYear, utcYear));
}
