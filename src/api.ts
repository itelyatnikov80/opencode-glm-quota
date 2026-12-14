/**
 * The Z.ai usage monitoring API.
 *
 * Same three requests as the official usage query plugin of Z.ai: a GET with
 * the key in the `Authorization` header as it is, without a `Bearer` prefix.
 * The endpoints are not part of the public API reference and may change.
 */
import { sanitizeToken, UsageError } from './errors.js'
import { isRecord } from './values.js'

export type Platform = 'ZAI' | 'ZHIPU'

/** Where the usage API of each platform lives. */
export const ORIGINS: Record<Platform, string> = {
  ZAI: 'https://api.z.ai',
  ZHIPU: 'https://open.bigmodel.cn'
}

/** The provider ids OpenCode stores Z.ai and Zhipu keys under. */
export const PLATFORM_BY_PROVIDER: Record<string, Platform> = {
  'zai-coding-plan': 'ZAI',
  zai: 'ZAI',
  'z-ai': 'ZAI',
  'z.ai': 'ZAI',
  zhipu: 'ZHIPU',
  zhipuai: 'ZHIPU'
}

const REQUEST_TIMEOUT_MS = 10_000
const MAX_DETAIL_LENGTH = 200
const AUTH_STEPS = ['Run `/connect` to re-authenticate.', 'Check if your subscription has expired.']
const RETRY_STEPS = ['Try again later.']

interface HttpError {
  title: string
  message: string
  steps: string[]
}

const HTTP_ERRORS: Record<number, HttpError> = {
  401: { title: 'Authentication Failed', message: 'Authentication failed. Please check your credentials.', steps: AUTH_STEPS },
  403: {
    title: 'Access Denied',
    message: "Access denied. You don't have permission.",
    steps: ['Check your account permissions.', 'Try again after access is restored.']
  },
  429: { title: 'Rate Limited', message: 'Too many requests. Please try again later.', steps: ['Wait a moment and retry.'] }
}
const SERVER_ERROR: HttpError = { title: 'Server Error', message: 'Server error. Please try again later.', steps: RETRY_STEPS }

export function platformName(platform: Platform): string {
  return platform === 'ZAI' ? 'Z.AI' : 'ZHIPU'
}

/** What a response body says, in one short line without the key and without markup. */
function detailOf(body: string, token: string): string | undefined {
  const clip = (text: string): string | undefined => {
    const clean = sanitizeToken(text, token).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
    return !clean ? undefined : clean.length > MAX_DETAIL_LENGTH ? `${clean.slice(0, MAX_DETAIL_LENGTH)}…` : clean
  }
  try {
    const json: unknown = JSON.parse(body)
    if (isRecord(json)) {
      // The message of a JSON body, wherever it is: { msg }, { message }, { error } or { error: { message } }.
      const message = json.msg ?? json.message ?? (typeof json.error === 'string' ? json.error : isRecord(json.error) ? json.error.message : undefined)
      return typeof message === 'string' ? clip(message) : undefined
    }
  } catch {
    return clip(body)
  }
  return undefined
}

function networkError(error: unknown, token: string, timedOut: boolean): UsageError {
  const steps = ['Check your network connection.', 'Try again.']
  if (timedOut) return new UsageError('Request Failed', `Connection timeout after ${REQUEST_TIMEOUT_MS / 1000} seconds.`, { Code: 'ETIMEDOUT' }, steps)
  // Node reports the system error in `cause`, Bun in the message itself.
  const code = (error as { code?: unknown; cause?: { code?: unknown } })?.cause?.code ?? (error as { code?: unknown })?.code
  if (code === 'ECONNREFUSED') return new UsageError('Request Failed', 'Unable to connect to server.', { Code: code }, steps)
  const message = sanitizeToken(error instanceof Error ? error.message : String(error), token)
  return new UsageError('Request Failed', message, typeof code === 'string' ? { Code: code } : {})
}

/**
 * One GET of the usage API.
 * @param url - Full URL, query included
 * @param token - The API key, sent as it is
 * @param timeoutMs - Gives up after this long
 * @returns `data` of the response envelope, or the whole body when it has no `data`
 * @throws UsageError for every failure: HTTP status, `success: false` in a 200 response, bad JSON, network
 */
export async function getJson(url: string, token: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<unknown> {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  let status: number
  let body: string
  try {
    const response = await fetch(url, {
      headers: { Authorization: token, 'Accept-Language': 'en-US,en', 'Content-Type': 'application/json' },
      signal: controller.signal
    })
    status = response.status
    body = await response.text()
  } catch (error) {
    throw networkError(error, token, timedOut)
  } finally {
    clearTimeout(timer)
  }

  const detail = detailOf(body, token)
  if (status !== 200) {
    const { title, message, steps } = HTTP_ERRORS[status] ?? (status >= 500 ? SERVER_ERROR : { title: 'Request Failed', message: `The server answered with HTTP ${status}.`, steps: ['Try again.'] })
    throw new UsageError(title, message, { Status: String(status), ...(detail && { Details: detail }) }, steps)
  }

  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    throw new UsageError('Unexpected Response', 'Invalid JSON response. The server returned malformed data.', detail ? { Details: detail } : {}, RETRY_STEPS)
  }

  // A rejection can arrive with HTTP 200: the envelope says so instead.
  if (isRecord(json) && json.success === false) {
    const details: Record<string, string> = { Code: String(json.code ?? '—') }
    if (typeof json.msg === 'string' && json.msg) details.Msg = sanitizeToken(json.msg, token)
    throw new UsageError('API Returned Error', 'The Z.ai monitoring API rejected the request.', details, AUTH_STEPS)
  }
  return isRecord(json) && json.data !== undefined ? json.data : json
}
