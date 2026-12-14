import { describe, test } from 'node:test';
import assert from 'node:assert';

import { getTokenLimitLabel } from '../../src/utils/token-limits.js';

describe('window label by unit and number', () => {
  test('maps the 5-hour window', () => {
    assert.strictEqual(getTokenLimitLabel({ type: 'TOKENS_LIMIT', unit: 3, number: 5 }), 'Token usage(5 Hour)');
    assert.strictEqual(getTokenLimitLabel({ type: 'CREDIT_LIMIT', unit: 3, number: 5 }), 'Token usage(5 Hour)');
  });

  test('maps the weekly window', () => {
    assert.strictEqual(getTokenLimitLabel({ type: 'TOKENS_LIMIT', unit: 6, number: 1 }), 'Token usage(Weekly)');
    assert.strictEqual(getTokenLimitLabel({ type: 'CREDIT_LIMIT', unit: 6, number: 1 }), 'Token usage(Weekly)');
  });

  test('falls back to an explicit label for unknown windows', () => {
    assert.strictEqual(getTokenLimitLabel({ type: 'CREDIT_LIMIT', unit: 8, number: 2 }), 'Token usage(unit=8, number=2)');
  });

  test('falls back to the bare label without a known window length', () => {
    assert.strictEqual(getTokenLimitLabel({ type: 'CREDIT_LIMIT' }), 'Token usage');
    assert.strictEqual(getTokenLimitLabel({ type: 'CREDIT_LIMIT', unit: 'soon', number: 2 }), 'Token usage');
  });

  test('passes other limit types through', () => {
    assert.strictEqual(getTokenLimitLabel({ type: 'TIME_LIMIT', unit: 5, number: 1 }), 'TIME_LIMIT');
    assert.strictEqual(getTokenLimitLabel({}), 'Unknown');
  });
});
