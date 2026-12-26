import test from 'node:test'
import assert from 'node:assert/strict'
import { buildEvidenceTimeline, findPotentialConflicts } from './evidence-analysis.js'

test('timeline extracts ISO and day/month/year dates with source line references', () => {
  const rows = buildEvidenceTimeline([{ id:'e1', name:'server.log', caseId:'c1', file:{ extractedText:'boot complete\n2026-04-13 user session started\n14/04/2026 backup completed' } }])
  assert.deepEqual(rows.map(row => row.date), ['2026-04-13','2026-04-14'])
  assert.deepEqual(rows.map(row => row.line), [2,3])
})

test('timeline ignores impossible and out-of-range dates', () => {
  const rows = buildEvidenceTimeline([{ id:'e1', name:'bad.log', file:{ extractedText:'2099-02-31 event\n1999-01-01 old event' } }])
  assert.equal(rows.length, 0)
})

test('flags opposing authentication statements across evidence in same investigation', () => {
  const rows = findPotentialConflicts([
    { id:'a', name:'auth-a.log', caseId:'case-1', file:{ extractedText:'2026-04-13 user-42 authentication succeeded from workstation alpha' } },
    { id:'b', name:'auth-b.log', caseId:'case-1', file:{ extractedText:'2026-04-13 user-42 authentication failed from workstation alpha' } },
  ])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].category, 'Authentication outcome')
  assert.ok(rows[0].sharedTerms.includes('workstation'))
})

test('does not compare records from different investigations', () => {
  const rows = findPotentialConflicts([
    { id:'a', name:'a.log', caseId:'case-1', file:{ extractedText:'authentication succeeded for user-42 workstation alpha' } },
    { id:'b', name:'b.log', caseId:'case-2', file:{ extractedText:'authentication failed for user-42 workstation alpha' } },
  ])
  assert.equal(rows.length, 0)
})
