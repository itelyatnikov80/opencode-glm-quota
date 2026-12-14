export type Answer = {
  /** HTTP status; 200 when omitted */
  status?: number
  /** Sent as JSON, or as it is when it is a string */
  body: unknown
}

/** One request as the stub saw it. */
export type SentRequest = {
  /** Full URL of the request */
  url: string
  /** The `Authorization` header: the key as it was sent */
  authorization: string
  headers: Record<string, string>
  signal?: AbortSignal
}

type FetchStub = {
  /** Every request, in the order they started */
  requests: SentRequest[]
  restore: () => void
}

const realFetch = globalThis.fetch

/**
 * Replaces `fetch` for one test. `answer` maps the request path and the key it
 * was sent with to a response; an async `answer` may take its time.
 * @param answer - What the API answers
 * @returns The recorded requests and the function that restores `fetch`
 */
export function stubFetch(answer: (path: string, token: string, query: string) => Answer | Promise<Answer>): FetchStub {
  const requests: SentRequest[] = []
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    const headers = (init?.headers ?? {}) as Record<string, string>
    const request = { url: url.href, authorization: headers.Authorization, headers, signal: init?.signal ?? undefined }
    requests.push(request)
    const reply = await answer(url.pathname, request.authorization, url.search.slice(1))
    const body = typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body)
    return new Response(body, { status: reply.status ?? 200 })
  }
  return { requests, restore: () => void (globalThis.fetch = realFetch) }
}

/** `fetch` that never answers unless its signal aborts. */
export function stubHangingFetch(): FetchStub {
  const requests: SentRequest[] = []
  globalThis.fetch = (input, init) => {
    const headers = (init?.headers ?? {}) as Record<string, string>
    requests.push({ url: String(input), authorization: headers.Authorization, headers, signal: init?.signal ?? undefined })
    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
    })
  }
  return { requests, restore: () => void (globalThis.fetch = realFetch) }
}
