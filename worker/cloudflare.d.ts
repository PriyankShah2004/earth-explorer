// The few Cloudflare Workers runtime types this Worker uses, declared here instead of adding the
// @cloudflare/workers-types dependency.

/** A binding that serves the site's static files (assets.binding in wrangler.jsonc). */
interface Fetcher {
  fetch(input: Request | URL | string, init?: RequestInit): Promise<Response>
}

/** A Workers KV namespace (kv_namespaces in wrangler.jsonc). */
interface KVNamespace {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
}

interface ExecutionContext {
  /** Keeps the Worker alive after the response is sent until the promise settles. */
  waitUntil(promise: Promise<unknown>): void
}
