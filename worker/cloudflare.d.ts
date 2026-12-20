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

/** A D1 database (d1_databases in wrangler.jsonc): SQLite at Cloudflare. */
interface D1Database {
  prepare(query: string): D1PreparedStatement
  /** Runs the statements as one transaction. */
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T>(): Promise<T | null>
  all<T>(): Promise<{ results: T[] }>
  run(): Promise<{ meta: { changes: number } }>
}

/** SQL files, imported as text (see "rules" in wrangler.jsonc). */
declare module '*.sql' {
  const sql: string
  export default sql
}
