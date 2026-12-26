import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveApiRoute } from '../api/[...path].js'

test('single Vercel catch-all dispatcher resolves every supported API route', () => {
  const paths = [
    'health', 'investigations', 'evidence', 'evidence/download', 'evidence/preview-text',
    'evidence/finalize', 'evidence/process', 'evidence/search', 'evidence/ocr', 'evidence/verify', 'evidence/chain-verify',
    'evidence/upload-intent', 'ask', 'audit', 'analysis/timeline',
    'analysis/contradictions', 'auth/signin', 'auth/signup',
    'auth/session', 'auth/signout', 'auth/mfa', 'reports/audit',
  ]
  for (const path of paths) assert.equal(typeof resolveApiRoute(path), 'function', path)
  assert.equal(resolveApiRoute('unknown'), null)
  assert.equal(resolveApiRoute('/evidence/process/'), resolveApiRoute('evidence/process'))
})
