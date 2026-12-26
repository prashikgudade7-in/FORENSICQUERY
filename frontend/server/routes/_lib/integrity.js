import { createHash, timingSafeEqual } from 'node:crypto'

export function verifySha256(bytes, expected) {
  const actual = createHash('sha256').update(bytes).digest('hex')
  if (typeof expected !== 'string' || !/^[a-f0-9]{64}$/i.test(expected)) {
    return { actual, verified: false }
  }
  const expectedBuffer = Buffer.from(expected, 'hex')
  const actualBuffer = Buffer.from(actual, 'hex')
  return { actual, verified: expectedBuffer.length === actualBuffer.length && timingSafeEqual(expectedBuffer, actualBuffer) }
}
