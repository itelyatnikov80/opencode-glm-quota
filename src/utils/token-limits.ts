const TOKEN_LIMIT_TYPE = 'TOKENS_LIMIT';
const CREDIT_LIMIT_TYPE = 'CREDIT_LIMIT';

/** Internal label of the short window and of the weekly one; the report names windows through quota.ts. */
const FIVE_HOUR_LABEL = 'Token usage(5 Hour)';
const WEEKLY_LABEL = 'Token usage(Weekly)';

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return null;
}

/**
 * Stable label for a usage window, from its `unit` and `number` codes.
 * Token-based (TOKENS_LIMIT) and credits-based (CREDIT_LIMIT) windows are
 * labelled alike: the unit of the allowance is the plan's business.
 * @param limit - A raw limit of the quota response
 * @returns `Token usage(5 Hour)`, `Token usage(Weekly)` or `Token usage(unit=…, number=…)`
 */
export function getTokenLimitLabel(limit: { type?: unknown; unit?: unknown; number?: unknown }): string {
  if (limit.type !== TOKEN_LIMIT_TYPE && limit.type !== CREDIT_LIMIT_TYPE) {
    return String(limit.type || 'Unknown');
  }

  const unit = asFiniteNumber(limit.unit);
  const number = asFiniteNumber(limit.number);

  if (unit === 3 && number === 5) {
    return FIVE_HOUR_LABEL;
  }

  if (unit === 6 && number === 1) {
    return WEEKLY_LABEL;
  }

  if (unit !== null && number !== null) {
    return `Token usage(unit=${unit}, number=${number})`;
  }

  return 'Token usage';
}
