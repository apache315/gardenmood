/**
 * "Latest wins" guard for async work started by user input: take a ticket
 * before awaiting, and only apply the result if the ticket is still current.
 */
export function latestOnly() {
  let current = 0;
  return {
    next: (): number => ++current,
    isCurrent: (ticket: number): boolean => ticket === current,
    /** Makes every pending ticket stale (e.g. after the form is reset). */
    invalidate: (): void => {
      current++;
    },
  };
}
