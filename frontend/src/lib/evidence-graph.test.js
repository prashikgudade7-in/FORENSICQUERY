import test from 'node:test'
import assert from 'node:assert/strict'
import { buildEvidenceGraph } from './evidence-graph.js'

test('creates explicit investigation-to-evidence relationships', () => {
  const graph = buildEvidenceGraph([{ id: 'case-1', title: 'Case One' }], [
    { id: 'ev-1', name: 'Log A', caseId: 'case-1', type: 'Log' },
  ])
  assert.equal(graph.summary.linked, 1)
  assert.equal(graph.links[0].from, 'case-1')
  assert.equal(graph.links[0].to, 'ev-1')
  assert.equal(graph.links[0].kind, 'recorded-under')
})

test('keeps missing or stale investigation links explicitly unlinked', () => {
  const graph = buildEvidenceGraph([], [
    { id: 'ev-2', name: 'Orphan', caseId: 'deleted-case' },
    { id: 'ev-3', name: 'No case' },
  ])
  assert.equal(graph.summary.unlinked, 2)
  assert.ok(graph.links.every(link => link.from === 'unlinked' && link.kind === 'unlinked-record'))
})

test('does not invent evidence-to-evidence or semantic relationships', () => {
  const graph = buildEvidenceGraph(
    [{ id: 'case-1', title: 'Case One' }],
    [
      { id: 'ev-1', name: 'Same source', source: 'Shared', caseId: 'case-1' },
      { id: 'ev-2', name: 'Same source too', source: 'Shared', caseId: 'case-1' },
    ],
  )
  assert.equal(graph.links.length, 2)
  assert.ok(graph.links.every(link => link.to.startsWith('ev-')))
})
