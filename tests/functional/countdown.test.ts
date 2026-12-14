import { describe, it } from 'node:test'
import * as assert from 'node:assert'
import { formatCountdown, formatResetClock, minutesUntilReset } from '../../src/utils/countdown.js'

const MINUTE = 60 * 1000

describe('minutesUntilReset', () => {
  it('is null when the reset time is missing or not a number', () => {
    assert.strictEqual(minutesUntilReset(undefined, 1000), null)
    assert.strictEqual(minutesUntilReset(Number.NaN, 1000), null)
  })

  it('is null when the reset time has passed', () => {
    assert.strictEqual(minutesUntilReset(999, 1000), null)
    assert.strictEqual(minutesUntilReset(1000, 1000), null)
  })

  it('counts whole minutes left', () => {
    assert.strictEqual(minutesUntilReset(1000 + 3 * 60 * MINUTE + 42 * MINUTE + 59 * 1000, 1000), 222)
    assert.strictEqual(minutesUntilReset(1000 + 59 * 1000, 1000), 0)
  })
})

describe('formatCountdown', () => {
  it('uses hours and minutes below a day', () => {
    assert.strictEqual(formatCountdown(222), '3h 42m')
    assert.strictEqual(formatCountdown(0), '0h 0m')
    assert.strictEqual(formatCountdown(1439), '23h 59m')
  })

  it('uses days and hours from a day on', () => {
    assert.strictEqual(formatCountdown(1440), '1d 0h')
    assert.strictEqual(formatCountdown(4 * 1440 + 12 * 60), '4d 12h')
  })
})

describe('formatResetClock', () => {
  it('gives the local clock time and the weekday', () => {
    // A local time, so the test does not depend on the time zone of the machine.
    const saturdayEvening = new Date(2026, 0, 17, 18, 15).getTime()

    assert.deepStrictEqual(formatResetClock(saturdayEvening), { clock: '18:15', day: 'Sat' })
    assert.deepStrictEqual(formatResetClock(new Date(2026, 0, 19, 9, 5).getTime()), { clock: '09:05', day: 'Mon' })
  })
})
