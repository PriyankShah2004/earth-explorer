/**
 * Checks the Firebase ID token a signed-in browser sends as `Authorization: Bearer <token>`.
 * Follows Firebase's rules for verifying tokens without its Admin SDK (which needs Node):
 * https://firebase.google.com/docs/auth/admin/verify-id-tokens
 */
const KEYS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
/** Allowed difference between our clock and Google's. */
const CLOCK_SKEW_SECONDS = 60

type SigningKey = JsonWebKey & { kid: string }
interface Claims {
  aud?: unknown
  iss?: unknown
  sub?: unknown
  exp?: unknown
  iat?: unknown
  auth_time?: unknown
}

/** The Firebase user ID behind the request, or undefined if it has no valid sign-in. */
export async function signedInUser(request: Request, projectId: string | undefined): Promise<string | undefined> {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/)?.[1]
  if (!token || !projectId) return undefined
  return verifyToken(token, projectId, googleKeys)
}

export async function verifyToken(
  token: string,
  projectId: string,
  getKeys: () => Promise<SigningKey[]>,
): Promise<string | undefined> {
  const [header, payload, signature] = token.split('.')
  const { alg, kid } = decodeJson<{ alg?: string; kid?: string }>(header) ?? {}
  const claims = decodeJson<Claims>(payload)
  const signatureBytes = decodeBytes(signature)
  // Only RS256: the token must not get to choose a weaker check.
  if (alg !== 'RS256' || !kid || !claims || !signatureBytes) return undefined

  const key = (await getKeys()).find((candidate) => candidate.kid === kid)
  if (!key) return undefined
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
  const publicKey = await crypto.subtle.importKey('jwk', key, algorithm, false, ['verify'])
  const signed = new TextEncoder().encode(`${header}.${payload}`)
  if (!(await crypto.subtle.verify(algorithm, publicKey, signatureBytes, signed))) return undefined

  const now = Date.now() / 1000
  const inPast = (time: unknown) => typeof time === 'number' && time <= now + CLOCK_SKEW_SECONDS
  const valid =
    claims.aud === projectId &&
    claims.iss === `https://securetoken.google.com/${projectId}` &&
    typeof claims.exp === 'number' &&
    claims.exp > now - CLOCK_SKEW_SECONDS &&
    inPast(claims.iat) &&
    inPast(claims.auth_time)
  return valid && typeof claims.sub === 'string' && claims.sub ? claims.sub : undefined
}

let cachedKeys: { keys: SigningKey[]; expires: number } | undefined

/** Google's current public keys, kept for as long as Google says (they rotate every few hours). */
async function googleKeys(): Promise<SigningKey[]> {
  if (cachedKeys && cachedKeys.expires > Date.now()) return cachedKeys.keys
  const response = await fetch(KEYS_URL, { signal: AbortSignal.timeout(5000) })
  if (!response.ok) throw new Error(`Could not fetch Google's signing keys (${response.status})`)
  const { keys } = (await response.json()) as { keys: SigningKey[] }
  const maxAge = Number(response.headers.get('Cache-Control')?.match(/max-age=(\d+)/)?.[1] ?? 300)
  cachedKeys = { keys, expires: Date.now() + maxAge * 1000 }
  return keys
}

function decodeBytes(base64url: string): Uint8Array<ArrayBuffer> | undefined {
  try {
    return Uint8Array.from(atob(base64url.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0))
  } catch {
    return undefined
  }
}

function decodeJson<T>(base64url: string): T | undefined {
  try {
    return JSON.parse(new TextDecoder().decode(decodeBytes(base64url))) as T
  } catch {
    return undefined
  }
}
