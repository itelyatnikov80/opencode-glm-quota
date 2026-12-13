/**
 * Countdown to a quota reset and the local clock time of the reset.
 * Used by the report and by the status line; pure functions, no I/O.
 */

const DAY_IN_MINUTES = 24 * 60
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/**
 * Whole minutes until a reset time.
 * @param resetTime - Reset time in Unix milliseconds, as the API reports it
 * @param now - Current time in Unix milliseconds
 * @returns The minutes left, or null when the time is missing or has passed
 */
export function minutesUntilReset(resetTime: number | undefined, now: number = Date.now()): number | null {
  if (typeof resetTime !== 'number' || !Number.isFinite(resetTime)) {
    return null
  }
  const remaining = resetTime - now
  return remaining > 0 ? Math.floor(remaining / (1000 * 60)) : null
}

/**
 * `3h 42m` below a day, `4d 12h` from a day on.
 * @param totalMinutes - Minutes left
 * @returns The countdown
 */
export function formatCountdown(totalMinutes: number): string {
  if (totalMinutes >= DAY_IN_MINUTES) {
    const totalHours = Math.floor(totalMinutes / 60)
    return `${Math.floor(totalHours / 24)}d ${totalHours % 24}h`
  }
  return `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`
}

/**
 * Local clock time of a reset.
 * @param resetTime - Reset time in Unix milliseconds
 * @returns The clock time (`18:15`) and the weekday (`Sat`)
 */
export function formatResetClock(resetTime: number): { clock: string; day: string } {
  const date = new Date(resetTime)
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return { clock: `${hh}:${mm}`, day: DAY_NAMES[date.getDay()] }
}
