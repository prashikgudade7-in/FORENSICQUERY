import test from 'node:test'
import assert from 'node:assert/strict'
import { extractTimeline, findPotentialContradictions } from '../server/routes/_lib/analysis.js'

const records = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Authentication log A',
    file_name: 'auth-a.log',
    sha256: 'a'.repeat(64),
    extracted_text: '2026-12-26T10:00:00Z login successful for alice\nnoise without a timestamp',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Authentication log B',
    file_name: 'auth-b.log',
    sha256: 'b'.repeat(64),
    extracted_text: '2026-12-26T10:05:00Z login failed for alice',
  },
]

test('timeline extracts timestamped lines with source and line references', () => {
  const events = extractTimeline(records)
  assert.equal(events.length, 2)
  assert.equal(events[0].evidenceId, records[0].id)
  assert.equal(events[0].line, 1)
  assert.equal(events[0].timestamp, '2026-12-26T10:00:00.000Z')
  assert.equal(events[1].evidenceId, records[1].id)
})

test('contradiction analysis reports opposite signals as candidates with both sources', () => {
  const candidates = findPotentialContradictions(records)
  assert.equal(candidates.length, 1)
  assert.match(candidates[0].reviewStatus, /manual review required/)
  assert.equal(candidates[0].first.evidenceId, records[0].id)
  assert.equal(candidates[0].second.evidenceId, records[1].id)
})

test('analysis returns no unsupported findings for unprocessed or unrelated text', () => {
  assert.deepEqual(extractTimeline([{ id: 'x', extracted_text: 'no timestamps here' }]), [])
  assert.deepEqual(findPotentialContradictions([{ id: 'x', extracted_text: 'a random unrelated line' }]), [])
})


test('analysis applies bounded work and result limits to dense documents', () => {
  const denseTimeline = '2026-12-26T10:00:00Z login successful for alice\n'.repeat(2000)
  const denseSignals = 'login successful for alice\nlogin failed for alice\n'.repeat(2000)
  const timeline = extractTimeline([{ id: 'dense', name: 'Dense log', file_name: 'dense.log', extracted_text: denseTimeline }])
  const contradictions = findPotentialContradictions([{ id: 'dense', name: 'Dense log', file_name: 'dense.log', extracted_text: denseSignals }])
  assert.ok(timeline.length <= 500)
  assert.ok(contradictions.length <= 100)
})


test('timeline and contradiction analysis can use OCR-only extracted text', () => {
  const ocrRecords = [
    { id: 'ocr-a', name: 'OCR auth log A', file_name: 'scan-a.pdf', ocr_text: '2026-12-26T10:00:00Z access granted for alice' },
    { id: 'ocr-b', name: 'OCR auth log B', file_name: 'scan-b.pdf', ocr_text: '2026-12-26T10:05:00Z access denied for alice' },
  ]
  const events = extractTimeline(ocrRecords)
  assert.equal(events.length, 2)
  assert.equal(events[0].evidenceId, 'ocr-a')
  const candidates = findPotentialContradictions(ocrRecords)
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].first.evidenceId, 'ocr-a')
  assert.equal(candidates[0].second.evidenceId, 'ocr-b')
})
