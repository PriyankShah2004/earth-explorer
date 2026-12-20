// The sign-in check is the site's only security boundary, so every way to fake a token is tested.
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { signedInUser, verifyToken } from '../worker/auth.ts'

const PROJECT = 'demo-project'
const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }
let google
let stranger
let getKeys

before(async () => {
  google = await crypto.subtle.generateKey(RS256, true, ['sign', 'verify'])
  stranger = await crypto.subtle.generateKey(RS256, true, ['sign', 'verify'])
  const jwk = await crypto.subtle.exportKey('jwk', google.publicKey)
  getKeys = async () => [{ ...jwk, kid: 'key-1' }]
})

const now = () => Math.floor(Date.now() / 1000)
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const goodClaims = () => ({
  aud: PROJECT,
  iss: `https://securetoken.google.com/${PROJECT}`,
  sub: 'user-1',
  iat: now() - 10,
  auth_time: now() - 10,
  exp: now() + 3600,
})

async function token({ claims = {}, header = {}, key = google.privateKey } = {}) {
  const signed = `${encode({ alg: 'RS256', kid: 'key-1', ...header })}.${encode({ ...goodClaims(), ...claims })}`
  const signature = await crypto.subtle.sign(RS256, key, Buffer.from(signed))
  return `${signed}.${Buffer.from(signature).toString('base64url')}`
}

test('accepts a genuine token', async () => {
  assert.equal(await verifyToken(await token(), PROJECT, getKeys), 'user-1')
})

const rejected = {
  'signed by someone else': () => token({ key: stranger.privateKey }),
  'with an unknown key ID': () => token({ header: { kid: 'key-2' } }),
  'claiming no signature is needed': () => token({ header: { alg: 'none' } }),
  'claiming a shared-secret signature': () => token({ header: { alg: 'HS256' } }),
  'that has expired': () => token({ claims: { exp: now() - 3600 } }),
  'issued in the future': () => token({ claims: { iat: now() + 3600 } }),
  'for another project': () => token({ claims: { aud: 'other' } }),
  'from another issuer': () => token({ claims: { iss: 'https://example.com' } }),
  'without a user': () => token({ claims: { sub: '' } }),
  'edited after signing': async () => {
    const [header, , signature] = (await token()).split('.')
    return `${header}.${encode({ ...goodClaims(), sub: 'someone-else' })}.${signature}`
  },
  'that is not a token': () => 'a.b.c',
}
for (const [name, make] of Object.entries(rejected)) {
  test(`rejects a token ${name}`, async () => {
    assert.equal(await verifyToken(await make(), PROJECT, getKeys), undefined)
  })
}

test('nobody is signed in without a token, or when no project is set up', async () => {
  assert.equal(await signedInUser(new Request('https://example.com'), PROJECT), undefined)
  const request = new Request('https://example.com', { headers: { Authorization: `Bearer ${await token()}` } })
  assert.equal(await signedInUser(request, undefined), undefined)
})
