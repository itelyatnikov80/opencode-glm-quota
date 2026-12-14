import { describe, it } from 'node:test'
import * as assert from 'node:assert'
import { UsageError, sanitizeToken, toUsageError } from '../src/errors.js'

const AUTH_FAILED = new UsageError(
  'Authentication Failed',
  'Authentication failed. Please check your credentials.',
  { Status: '401', Details: 'Token expired' },
  ['Run `/connect` to re-authenticate.', 'Check if your subscription has expired.']
)

describe('UsageError', () => {
  it('renders the Markdown block of the tool report', () => {
    assert.strictEqual(
      AUTH_FAILED.toMarkdown(),
      [
        '### ⚠️ Authentication Failed',
        '',
        '- **Status**: 401',
        '- **Details**: Token expired',
        '',
        'Authentication failed. Please check your credentials.',
        '',
        '**How to fix:**',
        '1. Run `/connect` to re-authenticate.',
        '2. Check if your subscription has expired.'
      ].join('\n')
    )
  })

  it('leaves out the parts it does not have', () => {
    assert.strictEqual(
      new UsageError('Server Error', 'Server error. Please try again later.', { Status: '503' }).toMarkdown(),
      '### ⚠️ Server Error\n\n- **Status**: 503\n\nServer error. Please try again later.'
    )
    assert.strictEqual(
      new UsageError('Request Failed', 'Connection timeout after 10 seconds.', {}, ['Try again.']).toMarkdown(),
      '### ⚠️ Request Failed\n\nConnection timeout after 10 seconds.\n\n**How to fix:**\n1. Try again.'
    )
  })

  it('renders plain lines for the terminal dialog', () => {
    assert.deepStrictEqual(AUTH_FAILED.toTextLines(), [
      '⚠️ Authentication Failed',
      '  Status: 401',
      '  Details: Token expired',
      '  Authentication failed. Please check your credentials.',
      '  How to fix:',
      '   1. Run `/connect` to re-authenticate.',
      '   2. Check if your subscription has expired.'
    ])
    assert.deepStrictEqual(new UsageError('Error', 'boom').toTextLines(), ['⚠️ Error', '  boom'])
  })
})

describe('toUsageError', () => {
  it('keeps a UsageError as it is', () => {
    assert.strictEqual(toUsageError(AUTH_FAILED), AUTH_FAILED)
  })

  it('wraps any other failure with its message', () => {
    assert.deepStrictEqual(toUsageError(new Error('Date failure')).toTextLines(), ['⚠️ Error', '  Date failure'])
    assert.deepStrictEqual(toUsageError('String error message').toTextLines(), ['⚠️ Error', '  String error message'])
    assert.deepStrictEqual(toUsageError(undefined).toTextLines(), ['⚠️ Error', '  Unknown error'])
  })
})

describe('sanitizeToken', () => {
  it('replaces token with *** when token appears in message', () => {
    const token = 'abc123def456' // gitleaks:allow (dummy value of a sanitization test)
    assert.strictEqual(sanitizeToken(`Authentication failed with token ${token}`, token), 'Authentication failed with token ***')
  })

  it('returns original message when token is undefined or empty', () => {
    assert.strictEqual(sanitizeToken('Authentication failed', undefined), 'Authentication failed')
    assert.strictEqual(sanitizeToken('Authentication failed', ''), 'Authentication failed')
  })

  it('returns original message when token is not in message', () => {
    assert.strictEqual(sanitizeToken('Authentication failed', 'abc123def456'), 'Authentication failed') // gitleaks:allow (dummy value of a sanitization test)
  })

  it('replaces all occurrences and is case-sensitive', () => {
    assert.strictEqual(sanitizeToken('Token abc123 used. Token abc123 expired.', 'abc123'), 'Token *** used. Token *** expired.')
    assert.strictEqual(sanitizeToken('Token ABC123 is valid', 'abc123'), 'Token ABC123 is valid')
  })
})
