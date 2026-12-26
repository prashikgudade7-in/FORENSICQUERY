export function buildEvidenceGraph(cases = [], evidence = []) {
  const caseNodes = cases.map(item => ({
    id: item.id,
    kind: 'investigation',
    label: item.title || 'Untitled investigation',
    status: item.status || 'Unknown',
  }))
  const evidenceNodes = evidence.map(item => ({
    id: item.id,
    kind: 'evidence',
    label: item.name || 'Untitled evidence',
    type: item.type || 'Other',
    caseId: item.caseId || '',
    source: item.source || '',
  }))
  const validCaseIds = new Set(caseNodes.map(node => node.id))
  const links = evidenceNodes.map(item => ({
    id: `case-evidence:${item.caseId || 'unlinked'}:${item.id}`,
    from: validCaseIds.has(item.caseId) ? item.caseId : 'unlinked',
    to: item.id,
    kind: validCaseIds.has(item.caseId) ? 'recorded-under' : 'unlinked-record',
    label: validCaseIds.has(item.caseId) ? 'Filed under' : 'No investigation link',
  }))
  return {
    nodes: [...caseNodes, ...evidenceNodes],
    links,
    summary: {
      investigations: caseNodes.length,
      evidence: evidenceNodes.length,
      linked: evidenceNodes.filter(item => validCaseIds.has(item.caseId)).length,
      unlinked: evidenceNodes.filter(item => !validCaseIds.has(item.caseId)).length,
    },
  }
}
